import { customerEmailEnabled } from "@/core/customer-email-readiness";
import { recoveryRequest } from "@/core/auth-recovery";
import { authClient } from "@/server/auth";
import { requestSiteUrl } from "@/server/config";
import { rateLimit } from "@/server/db";
import { hash } from "@/core/canonical-hash";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: Request) {
  const enabled = customerEmailEnabled(process.env);
  return recoveryRequest(request, {
    enabled,
    siteUrl: enabled ? requestSiteUrl(request) : "https://docked.com.au",
    verify: async (token) => {
      if (!(await rateLimit(`auth-recovery:${hash(token)}`, 6, 300)))
        return "limited";
      const client = await authClient();
      if (!client) return "unavailable";
      // The ordinary member Auth client verifies the email credential and writes
      // the recovery session into this browser. Supabase still enforces MFA.
      const { data, error } = await client.auth.verifyOtp({
        type: "recovery",
        token_hash: token,
      });
      if (error)
        return error.code === "otp_expired" ? "invalid" : "unavailable";
      return data.session &&
        data.user?.id === data.session.user.id &&
        data.user.email_confirmed_at &&
        !data.user.is_anonymous
        ? "confirmed"
        : "unavailable";
    },
  });
}
export const GET = handle;
export const HEAD = handle;
export const POST = handle;
