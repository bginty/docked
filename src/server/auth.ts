import { authSessionsRelation } from "@/core/auth-relations";
import {
  assertPackHostedAcceptance,
  packAcceptanceIdentity,
} from "@/core/pack-hosted-acceptance.mjs";
import {
  activeOwnerCustomerView,
  ownerViewBinding,
  ownerViewCookie,
} from "@/core/owner-view";
import { publicCustomersEnabled } from "@/core/public-customer";
import { verifiedPhone, verifiedPhoneRequired } from "@/core/public-phone";
import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { db } from "./db";
import {
  verifiedSessionClaims,
  conclusiveAuthFailure,
} from "@/core/auth-policy";
import { authCookieOptions } from "@/core/auth-cookies";
import { assertDeploymentEnvironment } from "@/core/deployment-environment";
import { sameApplicationOrigin } from "./config";
export async function authClient(mode?: "metadata-only") {
  assertDeploymentEnvironment(process.env);
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )
    return null;
  const jar = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll: () => jar.getAll(),
        setAll: (items) => {
          // A background metadata update emits USER_UPDATED. Never replay its
          // session cookies over a concurrent sign-out or a different login.
          // requireIdentity() handles normal session refresh before this write.
          if (mode === "metadata-only") return;
          try {
            items.forEach(({ name, value, options }) =>
              jar.set(name, value, authCookieOptions(options)),
            );
          } catch {
            /* Server component cannot refresh cookies; route handlers can. */
          }
        },
      },
    },
  );
}
// React's server-render cache lasts one request only. Layout/loading/page may
// ask concurrently; all still use the same verified session and MFA checks.
export const identity = cache(async function identity() {
  const c = await authClient();
  if (!c) return null;
  const { data: session, error: sessionError } = await c.auth.getSession();
  if (sessionError) {
    if (conclusiveAuthFailure(sessionError)) return null;
    throw new Error("Authentication service temporarily unavailable");
  }
  const token = session.session?.access_token;
  if (!token) return null;
  return verifiedIdentity(c, token);
});
async function verifiedIdentity(c: NonNullable<Awaited<ReturnType<typeof authClient>>>, token: string) {
  const {
    data: { user },
    error,
  } = await c.auth.getUser(token);
  if (error) {
    if (conclusiveAuthFailure(error)) return null;
    throw new Error("Authentication service temporarily unavailable");
  }
  if (!user || !user.email_confirmed_at || user.is_anonymous) return null;
  const packAcceptance = assertPackHostedAcceptance(process.env);
  if (packAcceptance && !packAcceptanceIdentity(process.env, user)) return null;
  const sql = db();
  if (process.env.DOCKED_BETA_STAGING === "true") {
    if (process.env.BETA_ACCESS_ENABLED !== "true") return null;
    const admission =
      await sql`select private.admitted(${user.id}::uuid) allowed`;
    if (!admission[0]?.allowed) return null;
    if (process.env.DOCKED_OWNER_GAMEPLAY === "true") {
      const owner =
        await sql`select private.beta_gameplay_identity(${user.id}::uuid) allowed`;
      if (!owner[0]?.allowed) return null;
    }
  }
  const p =
    await sql`select p.*,private.commercial_transition_status(p.id) launch_transition from public.profiles p where id=${user.id} and disabled_at is null`;
  if (!p.length) return null;
  if (p[0].launch_transition?.allowed !== true) return null;
  const claims = verifiedSessionClaims(token, user.id);
  if (!claims) return null;
  const active =
    await sql`select id from ${sql.unsafe(authSessionsRelation())} where id=${claims.sessionId} and user_id=${user.id} and (not_after is null or not_after>now())`;
  if (!active.length) return null;
  // The retained Owner role comes from the live database, never client metadata.
  // Completed beta onboarding must not send these identities back to beta play.
  const postBetaOwner =
    p[0].launch_transition?.betaEnded === true &&
    (
      await sql`select 1 from private.roles where user_id=${user.id} and role='owner'`
    ).length > 0;
  const protection =
    process.env.DOCKED_OWNER_GAMEPLAY === "true"
      ? await sql`select private.gameplay_mfa_required(${user.id}::uuid) required`
      : [];
  return {
    mfaRequired:
      postBetaOwner ||
      packAcceptance ||
      (process.env.DOCKED_OWNER_GAMEPLAY === "true" &&
        protection[0]?.required !== false) ||
      (publicCustomersEnabled() &&
        (await sql`select 1 from private.roles where user_id=${user.id}`)
          .length > 0),
    user,
    postBetaOwner,
    customerView: activeOwnerCustomerView(
      publicCustomersEnabled(),
      postBetaOwner,
      claims.aal,
      ownerViewBinding(user.id, claims.sessionId),
      postBetaOwner && publicCustomersEnabled()
        ? (await cookies()).get(ownerViewCookie)?.value
        : undefined,
    ),
    profile: p[0],
    aal: claims.aal as string,
    sessionId: claims.sessionId,
    authenticatedAt: claims.authenticatedAt,
  };
}
// Account export and erasure remain available even when onboarding is incomplete.
export async function requireAccountIdentity() {
  const who = await identity();
  if (!who) throw new Error("Authentication required");
  if (who.mfaRequired && who.aal !== "aal2")
    throw new Error("Privileged MFA required");
  return who;
}
export async function requireIdentity() {
  const who = await requireAccountIdentity();
  if (
    publicCustomersEnabled() &&
    who.profile.launch_transition?.commercialReady !== true
  )
    throw new Error("Public participation is not open yet.");
  if (
    process.env.DOCKED_BETA_STAGING === "true" &&
    who.profile.launch_transition?.betaEnded === true
  )
    throw new Error(
      "Beta participation has ended. Historical records remain available to authorised support.",
    );
  if (publicCustomersEnabled() && !verifiedPhone(who.user))
    throw new Error(verifiedPhoneRequired);
  return who;
}
export async function requireRole(roles: string[]) {
  // Staff emergency controls retain their existing strong MFA/role requirement;
  // customer phone onboarding must not lock the founder out of incident response.
  return checkRole(await requireAccountIdentity(), roles);
}

// Used only by the commercial owner-tool handlers after their first-party request check.
export async function verifiedStaffToolOwner(token: string) {
  const c = await authClient();
  const who = c ? await verifiedIdentity(c, token) : null;
  if (!who) throw Error("Authentication required");
  return checkRole(who, ["owner"]);
}
async function checkRole(who: NonNullable<Awaited<ReturnType<typeof identity>>>, roles: string[]) {
  if (who.aal !== "aal2") throw new Error("Privileged MFA required");
  const sql = db();
  const rows =
    await sql`select role from private.roles where user_id=${who.user.id}`;
  if (!rows[0] || !roles.includes(rows[0].role)) throw new Error("Role denied");
  return { ...who, role: rows[0].role as string };
}
export function sameOrigin(request: Request) {
  return sameApplicationOrigin(request.headers.get("origin"), process.env, request.headers.get("host"));
}
