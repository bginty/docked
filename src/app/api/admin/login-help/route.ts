import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { customerEmailEnabled } from "@/core/customer-email-readiness";
import { hash } from "@/core/canonical-hash";
import { boundedCommunityBody } from "@/core/community-social";
import {
  commercialToolOwner,
  commercialToolOrigin,
} from "@/server/commercial-tool-owner";
import { db, rateLimit } from "@/server/db";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
const input = z
  .object({ member: z.uuid(), kind: z.enum(["verification", "recovery"]) })
  .strict();
const fail = (status: number) =>
  Response.json({ ok: false }, { status, headers });

// Only the dedicated staff proxy can request a customer email. No arbitrary
// addresses, redirect targets, password changes or recovery tokens cross it.
export async function POST(request: Request) {
  try {
    if (
      process.env.DOCKED_HOSTED_PRODUCTION !== "true" ||
      process.env.SITE_URL !== "https://docked.com.au" ||
      !process.env.DOCKED_STAFF_TOOLS_OWNER_IDS ||
      request.headers.get("origin") !== "https://staff.docked.com.au" ||
      !request.headers.get("authorization")?.startsWith("Bearer ") ||
      request.headers.has("cookie") ||
      !commercialToolOrigin(request) ||
      !customerEmailEnabled(process.env)
    )
      return fail(403);
    const actor = await commercialToolOwner();
    const owner = actor.user.id;
    if (actor.aal !== "aal2" || request.headers.get("x-docked-owner") !== owner)
      return fail(403);
    const { member, kind } = input.parse(
      JSON.parse(
        new TextDecoder().decode(await boundedCommunityBody(request, 1024)),
      ),
    );
    if (owner === member) return fail(403);
    if (!(await rateLimit("login-help:owner:" + owner, 6, 300)))
      return fail(429);

    const sql = db();
    const address = await sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claim.sub',${owner},true),
        set_config('request.jwt.claims',${JSON.stringify({ sub: owner, session_id: actor.sessionId, aal: actor.aal })},true),
        set_config('statement_timeout','3500ms',true)`;
      await tx`select private.crm_owner()`;
      const [row] = await tx`select private.crm_reveal_email(id) as address
        from private.crm_live_accounts a where id=${member}::uuid
        and status in ('Active','Setup incomplete')
        and (email_verified is not null) = ${kind === "recovery"}
        and not exists (select from private.roles r where r.user_id=a.id)`;
      return row?.address as string | undefined;
    });
    if (!address) return fail(409);
    if (
      !(await rateLimit("login-help:member:" + member, 1, 300)) ||
      !(await rateLimit("auth:" + hash(address), 6, 300))
    )
      return fail(429);
    await sql`insert into private.audit_events(actor,action,subject)
      values(${owner},${"crm." + kind + "_requested"},${member})`;
    // Same public Supabase operations and Docked mail templates as self-service.
    // Never use the owner's session or an admin key to send a member's email.
    const { auth } = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      },
    );
    const callback = "https://docked.com.au/auth/callback?next=/app/";
    const { error } =
      kind === "verification"
        ? await auth.resend({
            type: "signup",
            email: address,
            options: { emailRedirectTo: callback + "verified" },
          })
        : await auth.resetPasswordForEmail(address, {
            redirectTo: callback + "reset-password",
          });
    if (error) return fail(error.status === 429 ? 429 : 503);
    return Response.json({ ok: true }, { headers });
  } catch (e) {
    return fail(
      e instanceof z.ZodError || e instanceof SyntaxError ? 400 : 503,
    );
  }
}
