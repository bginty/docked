import { observeAction } from "@/server/founder-signal";
import { publicCustomersEnabled } from "@/core/public-customer";
import { friendCodePattern, friendPackVersion, referralProgramEnabled } from "@/core/referral-rewards";
import { customerOnboardingEnabled } from "@/core/customer-onboarding.mjs";
import { memberReturnPath } from "@/core/member-access-recovery";
import { ownerViewCookie } from "@/core/owner-view";
import { authUsersRelation } from "@/core/auth-relations";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authClient, identity, sameOrigin } from "@/server/auth";
import { postBetaOwnerDestination } from "@/core/post-beta-owner";
import { config } from "@/server/config";
import { db, rateLimit, rateLimitStatus } from "@/server/db";
import { hash } from "@/core/canonical-hash";
import { recordAnalytics } from "@/server/analytics";
import { previewAuthEmailAllowed } from "@/server/preview-auth";
import { boundedCommunityBody } from "@/core/community-social";
import { signupUsername } from "@/core/preview-testers";
import { redeemPreviewInvitation } from "@/server/preview-invitations";
import {
  currentConsentVersions,
  explicitSignupConsent,
  productionAuthRequestDenial,
} from "@/core/auth-readiness";
import {
  persistSignupProfile,
  type SignupTransaction,
} from "@/server/signup-profile";
import type { TransactionSql } from "postgres";
import { productionInvitationsEnabled } from "@/core/auth-invitation";
import { verifiedInvitedUser } from "@/core/invitation-setup";
import { passwordResetFailure } from "@/core/auth-policy";
import { passwordHint, signupFailure, validNewPassword } from "@/core/member-password";
import { mfaFlow } from "@/server/mfa-flow";
import { consentRenewalDestination } from "@/core/mfa-flow";
import { verifiedSessionClaims } from "@/core/auth-policy";
import { assertPrivatePreview } from "@/core/private-preview.mjs";
import { previewOwnerAuth } from "@/core/preview-owner-auth";
function signupTransaction(tx: TransactionSql): SignupTransaction {
  return {
    query: async (text, parameters) => [...(await tx.unsafe(text, parameters))],
    savepoint: async (run) =>
      tx.savepoint(async (nested) => run(signupTransaction(nested))),
  };
}
const schema = z.object({
  action: z.enum([
    "signup",
    "login",
    "recover",
    "resend",
    "reset",
    "logout",
    "mfa_status",
    "mfa_enroll",
    "mfa_verify",
  ]),
  email: z.string().email().max(254).optional(),
  app: z.boolean().optional(),
  scope: z.enum(["local", "global"]).optional(),
  username: signupUsername.optional(),
  invitationCode: z.string().max(100).optional(),
  referralCode: z
    .string()
    .trim()
    .toUpperCase()
    .max(64)
    .refine(code => /^[0-9A-F]{16}$/.test(code) || friendCodePattern.test(code))
    .optional(),
  referralSport: z.enum(["afl", "nrl", "nfl"]).optional(),
  referralToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  referralMethod: z.enum(["code","link"]).optional(),
  referralCampaign: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/).optional(),
  privacy: z.boolean().optional(),
  marketing: z.boolean().optional(),
  password: z.string().min(1).max(128).optional(),
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  state: z.string().min(1).max(50).optional(),
  age: z.boolean().optional(),
  terms: z.boolean().optional(),
  digest: z.boolean().optional(),
  education: z.boolean().optional(),
  analytics: z.boolean().optional(),
  signupSource: z.enum(["Google Ads","Meta Ads","TikTok Ads","Influencer","Sporting partner","Organic","Direct","Other","Unknown"]).optional(),
  signupPlatform: z.enum(["Web","iOS","Android"]).optional(),
  edgeAlerts: z.literal(false).optional(),
  next: z.string().max(1500).optional(),
  code: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});
export async function POST(request: Request) {
  if (!sameOrigin(request))
    return NextResponse.json({ error: "Origin denied" }, { status: 403 });
  const ownerSetup = assertPrivatePreview(process.env);
  if (
    process.env.DOCKED_BETA_STAGING === "true" &&
    process.env.BETA_ACCESS_ENABLED !== "true" &&
    !ownerSetup
  )
    return NextResponse.json(
      { error: "Controlled beta acceptance is not enabled." },
      { status: 503 },
    );

  if (!config().auth || !config().database)
    return NextResponse.json(
      {
        error:
          "Account service is pending configuration. No account has been created.",
      },
      { status: 503 },
    );
  const payload = await boundedCommunityBody(request, 16000)
    .then((bytes) => JSON.parse(new TextDecoder().decode(bytes)))
    .catch(() => null);
  const parsed = schema.safeParse(payload);
  if (!parsed.success)
    return NextResponse.json(
      {
        error:
          "Check the required fields and try again.",
      },
      { status: 400 },
    );
  const v = parsed.data;
  if ((v.action === "signup" || v.action === "reset") && !validNewPassword(v.password ?? ""))
    return NextResponse.json({ error: passwordHint }, { status: 400 });
  // Public signup cannot evade all limits simply by rotating email addresses.
  // Global quota also bounds requests when an upstream IP header is unavailable.
  if (publicCustomersEnabled() && v.action === "signup") {
    const source =
      request.headers.get("x-vercel-forwarded-for") ??
      request.headers.get("x-forwarded-for") ??
      "unknown";
    const sourceLimit = await rateLimitStatus(
      `public-signup-source:${hash(source)}`,
      20,
      3600,
    );
    const limit = sourceLimit.allowed
      ? await rateLimitStatus("public-signup:global", 100, 3600)
      : sourceLimit;
    if (!limit.allowed) {
      const seconds = Math.max(1, limit.retryAfterSeconds);
      const minutes = Math.ceil(seconds / 60);
      return NextResponse.json(
        {
          error: `Registration is busy. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(seconds),
          },
        },
      );
    }
  }
  if (ownerSetup) {
    if (
      !(await rateLimit(
        `preview-owner:${hash(request.headers.get("x-forwarded-for") ?? "unknown")}`,
        6,
        300,
      ))
    )
      return NextResponse.json(
        { error: "Please wait before trying again." },
        { status: 429 },
      );
    const client = (await authClient())!;
    const result = await previewOwnerAuth(client.auth, v, process.env);
    return NextResponse.json(result, {
      status: "error" in result ? 403 : 200,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  const invited = v.action === "signup" && !!v.invitationCode;
  const productionDenial = productionAuthRequestDenial(
    v.action,
    v.invitationCode,
  );
  if (productionDenial)
    return NextResponse.json(
      { error: productionDenial },
      { status: invited ? 403 : 503 },
    );
  if (
    !config().production &&
    ["signup", "recover", "resend"].includes(v.action) &&
    !invited &&
    !(await previewAuthEmailAllowed(v.email, v.app))
  )
    return NextResponse.json(
      {
        error:
          "Preview email requires a local authentication mail sink or verified, unexpired Docked Preview capture approval for this exact test recipient.",
      },
      { status: 503 },
    );
  if (
    !(await rateLimit(
      `auth:${hash(v.email ?? request.headers.get("x-forwarded-for") ?? "unknown")}`,
      6,
      300,
    ))
  )
    return NextResponse.json(
      { error: "Please wait before trying again." },
      { status: 429 },
    );
  if (invited) {
    try {
      return NextResponse.json(await redeemPreviewInvitation(v), {
        headers: { "Cache-Control": "private, no-store" },
      });
    } catch {
      return NextResponse.json(
        {
          error:
            "Preview invitation unavailable. Check the approved email, unused invitation code, username and required legal acceptances.",
        },
        { status: 403, headers: { "Cache-Control": "private, no-store" } },
      );
    }
  }
  const client = (await authClient())!;
  const sql = db();
  const destinationAfterAuth = async (
    user: {
      id: string;
      invited_at?: string;
      email_confirmed_at?: string;
      is_anonymous?: boolean;
      app_metadata?: Record<string, unknown>;
    } | null,
    fallback: string,
  ) => {
    if (user?.email_confirmed_at) {
      const ownerDestination = postBetaOwnerDestination(
        await identity(),
        fallback,
      );
      if (ownerDestination) return ownerDestination;
    }
    if (publicCustomersEnabled() && user?.email_confirmed_at) {
      const profiles =
        await sql`select id from public.profiles where id=${user.id}`;
      if (!profiles.length) return "/app/onboarding";
    }
    if (customerOnboardingEnabled() && user?.email_confirmed_at) {
      const [customer] =
        await sql`select private.customer_signup_identity(${user.id}::uuid) allowed, private.pending_beta_consent(${user.id}::uuid) renewal`;
      if (customer?.renewal) {
        const [protection] =
          await sql`select private.gameplay_mfa_required(${user.id}::uuid) required`;
        const { data, error } = await client.auth.getSession();
        if (error) throw Error("Session could not be checked");
        const claims = data.session?.access_token
          ? verifiedSessionClaims(data.session.access_token, user.id)
          : null;
        return consentRenewalDestination(
          protection?.required !== false,
          claims?.aal,
        );
      }
      if (
        customer?.allowed &&
        !(await sql`select id from public.profiles where id=${user.id}`).length
      )
        return "/app/invitation-setup";
    }
    if (
      productionInvitationsEnabled(process.env) &&
      verifiedInvitedUser(user) &&
      user
    ) {
      const profiles =
        await sql`select id from public.profiles where id=${user.id}`;
      if (!profiles.length) return "/app/invitation-setup";
    }
    return fallback;
  };
  if (v.action === "logout") {
    const scope = v.scope ?? "local";
    if (scope === "global") {
      const { data, error } = await client.auth.getUser();
      if (error || !data.user)
        return NextResponse.json(
          { error: "Log in again to log out all devices." },
          { status: 401 },
        );
    }
    const { error } = await client.auth.signOut({ scope });
    if (error)
      return NextResponse.json(
        { error: "Sign-out could not be confirmed. Please retry." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    const response = NextResponse.json(
      { ok: true, redirect: v.app ? "/app/login" : "/" },
      { headers: { "Cache-Control": "private, no-store" } },
    );
    response.cookies.delete(ownerViewCookie);
    return response;
  }
  if (["mfa_status", "mfa_enroll", "mfa_verify"].includes(v.action)) {
    const result = await mfaFlow(client.auth, v.action, v.code, v.next);
    if (!("error" in result) && result.mode === "verified") {
      const destination = postBetaOwnerDestination(await identity(), v.next);
      if (destination) result.redirect = destination;
    }
    return NextResponse.json(result, {
      status: "error" in result ? 400 : 200,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  if (v.action === "recover") {
    if (!v.email)
      return NextResponse.json({ error: "Email required" }, { status: 400 });
    const { error } = await client.auth.resetPasswordForEmail(v.email, {
      redirectTo: `${config().siteUrl}/auth/callback?next=${v.app ? "/app/reset-password" : "/reset-password"}`,
    });
    if (error)
      return NextResponse.json(
        {
          error:
            "Recovery service is unavailable. No delivery has been confirmed.",
        },
        { status: 503 },
      );
    return NextResponse.json({
      ok: true,
      message: "If the account exists, recovery instructions will be sent.",
      ...(v.app ? { redirect: "/app/check-email?type=recovery" } : {}),
    });
  }
  if (v.action === "resend") {
    if (!v.email)
      return NextResponse.json({ error: "Email required" }, { status: 400 });
    const { error } = await client.auth.resend({
      type: "signup",
      email: v.email,
      options: {
        emailRedirectTo: `${config().siteUrl}/auth/callback${v.app ? "?next=/app/verified" : ""}`,
      },
    });
    if (error)
      return NextResponse.json(
        {
          error:
            "Verification service is unavailable. No delivery has been confirmed.",
        },
        { status: 503 },
      );
    return NextResponse.json({
      ok: true,
      message: "If eligible, verification instructions will be sent.",
      ...(v.app ? { redirect: "/app/check-email?type=verification" } : {}),
    });
  }
  if (v.action === "reset") {
    if (!v.password)
      return NextResponse.json({ error: "Password required" }, { status: 400 });
    const { data, error } = await client.auth.updateUser({
      password: v.password,
    });
    return NextResponse.json(
      error
        ? { error: passwordResetFailure(error) }
        : {
            ok: true,
            redirect: await destinationAfterAuth(
              data.user,
              v.app ? "/app/password-updated" : "/dashboard",
            ),
          },
    );
  }
  if (!v.email || !v.password)
    return NextResponse.json(
      { error: "Email and password required" },
      { status: 400 },
    );
  if (v.action === "login") {
    const { data, error } = await client.auth.signInWithPassword({
      email: v.email,
      password: v.password,
    });
    if (!error && data.user && data.session) observeAction(request, data.user.id, "Login");
    return NextResponse.json(
      error
        ? { error: "Sign-in failed. Check credentials and email verification." }
        : {
            ok: true,
            redirect: await destinationAfterAuth(
              data.user,
              memberReturnPath(v.next) ?? "/app",
            ),
          },
    );
  }
  const flags =
    await sql`select enabled from private.feature_flags where key='registration'`;
  if (!config().registration || !flags[0]?.enabled)
    return NextResponse.json(
      {
        error:
          "Registration is not open yet. Legal and service setup must be completed first.",
      },
      { status: 503 },
    );
  if (
    !v.country ||
    !v.state ||
    !explicitSignupConsent(v) ||
    (v.app && !v.username)
  )
    return NextResponse.json(
      {
        error:
          "Country/state, applicable legal-age attestation and terms/privacy acceptance are required.",
      },
      { status: 400 },
    );
  let versions;
  try {
    versions = currentConsentVersions();
  } catch {
    return NextResponse.json(
      { error: "Registration awaits approved Terms and Privacy documents." },
      { status: 503 },
    );
  }
  if (publicCustomersEnabled()) {
    const [eligibility] =
      await sql`select public_gameplay.signup_allowed(${v.country},${v.state},${versions.terms},${versions.privacy}) allowed`;
    if (eligibility?.allowed !== true)
      return NextResponse.json(
        {
          error:
            "Registration is available only to eligible Australian adults under the current published policy.",
        },
        { status: 403 },
      );
  }
  if (
    v.username &&
    (
      await sql`select 1 from private.social_handle_history where handle=${v.username}`
    ).length
  )
    return NextResponse.json(
      { error: "Username is unavailable. Choose another name." },
      { status: 409 },
    );
  const fixedReward = v.referralCampaign === friendPackVersion;
  if (v.referralToken && (!v.referralCode || !fixedReward || !referralProgramEnabled() ||
      !(await sql`select private.friend_invite_matches(${v.referralToken},${v.referralCode},${v.email}) valid`)[0]?.valid))
    return NextResponse.json({error:"Use the email address that received this invitation, or remove the invitation to sign up without it."},{status:400});
  if (v.referralCode && (!v.referralCampaign || !referralProgramEnabled() ||
      !(fixedReward
        ? v.referralSport && (await sql`select private.friend_code_available(${v.referralCode},${v.state!}) valid`)[0]?.valid
        : (await sql`select private.referral_code_available(${v.referralCode},${v.state!}) and
          private.referral_campaign_status()->>'version' = ${v.referralCampaign} valid`)[0]?.valid)))
    return NextResponse.json(
      {
        error:
          "This referral code is unavailable. Check the code or clear it to continue.",
      },
      { status: 400 },
    );
  // An existing Auth identity must not gain consent, preferences or a referral through another signup.
  const existingIdentity =
    (
      await sql`select 1 from ${sql.unsafe(authUsersRelation())} where lower(email)=lower(${v.email}) limit 1`
    ).length > 0;
  const { data, error } = await client.auth.signUp({
    email: v.email,
    password: v.password,
    options: {
      emailRedirectTo: `${config().siteUrl}/auth/callback${v.app ? "?next=/app/verified" : ""}`,
    },
  });
  if (error?.code === "user_already_exists" || error?.code === "email_exists")
    return NextResponse.json({
      ok: true, message: "Check your email for account instructions.",
      ...(v.app ? { redirect: "/app/check-email?type=verification" } : {}),
    });
  if (error || !data.user) {
    const failure = signupFailure(error);
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
  // Supabase may deliberately return an obfuscated existing user; never overwrite a profile or consents.
  if (existingIdentity || data.user.identities?.length === 0)
    return NextResponse.json({
      ok: true,
      message: "Check your email for account instructions.",
      ...(v.app ? { redirect: "/app/check-email?type=verification" } : {}),
    });
  let provisioned;
  try {
    provisioned = await sql.begin(async (tx) => {
      const result = await persistSignupProfile(
        signupTransaction(tx),
        data.user!.id,
        {
          country: v.country!,
          state: v.state!,
          username: v.username,
          marketing: v.marketing,
          digest: v.digest,
          education: v.education,
          analytics: v.analytics,
          edgeAlerts: v.edgeAlerts,
        },
        versions,
      );
      const referralExpired =
        result.created && v.referralCode
          ? !(
              fixedReward
                ? await tx`select private.register_friend_invite(${data.user!.id}::uuid,${v.referralCode},${v.referralSport!},${v.referralToken??null},${v.referralMethod??"code"}) bound`
                : await tx`select private.bind_signup_referral(${data.user!.id}::uuid,${v.referralCode},${v.referralCampaign!}) bound`
            )[0]?.bound
          : false;
      return { ...result, referralExpired };
    });
  } catch {
    // Creation can have an uncertain outcome. Never delete an Auth identity to
    // compensate; an operator may reconcile it only after ownership is proven.
    try {
      await sql`insert into private.audit_events(actor,action,subject,details) values('account-service','signup_profile_repair_required',${data.user.id},'{"reason":"Application profile provisioning failed"}'::jsonb)`;
    } catch {
      /* Database failure remains visible in the response. */
    }
    return NextResponse.json(
      {
        error:
          "Account setup could not be completed. Do not resubmit repeatedly; contact support for account recovery.",
      },
      { status: 503 },
    );
  }
  if (provisioned.created)
    await recordAnalytics(data.user.id, "signup_completed",
      v.analytics && request.headers.get("DNT") !== "1" && request.headers.get("Sec-GPC") !== "1"
        ? (v.signupSource ?? "Unknown") + ":" + (v.signupPlatform ?? "Unknown")
        : undefined, true);
  return NextResponse.json({
    ok: true,
    message:
      "Check your email to verify your account. Age self-attestation does not verify identity or regional eligibility.",
    ...(v.app
      ? {
          redirect:
            "/app/check-email?type=verification" +
            (provisioned.referralExpired ? "&referral=unavailable" : ""),
        }
      : {}),
  });
}
