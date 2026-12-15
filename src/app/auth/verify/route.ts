import { customerVerification } from "@/core/customer-verification";
import { customerEmailEnabled } from "@/core/customer-email-readiness";
import { authClient } from "@/server/auth";
import { requestSiteUrl } from "@/server/config";
import { rateLimit } from "@/server/db";
import { hash } from "@/core/canonical-hash";
async function handle(request: Request) {
  const enabled = customerEmailEnabled(process.env);
  return customerVerification(request, {
    enabled,
    origin: enabled ? requestSiteUrl(request) : "https://docked.com.au",
    verify: async (token) => {
      if (!(await rateLimit(`verify:${hash(token)}`, 6, 300)))
        return "unavailable";
      const client = await authClient();
      if (!client) return "unavailable";
      const r = await client.auth.verifyOtp({
        type: "signup",
        token_hash: token,
      });
      if (r.error)
        return r.error.code === "otp_expired" ? "invalid" : "unavailable";
      return r.data.session &&
        r.data.user?.email_confirmed_at &&
        !r.data.user.is_anonymous
        ? "confirmed"
        : "unavailable";
    },
  });
}
export const GET = handle;
export const POST = handle;
