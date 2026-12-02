import { randomUUID } from "node:crypto";
import { after, NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { boundedCommunityBody } from "@/core/community-social";
import { normalizedPhone } from "@/core/public-phone";
import { challengeSeconds, issueChallenge, matchesChallenge, smsRecoveryAvailable, verifiedRecoveryUser } from "@/core/sms-recovery";
import { hash } from "@/core/canonical-hash";
import { authClient, sameOrigin } from "@/server/auth";
import { db, rateLimit } from "@/server/db";

const cookie = "__Host-docked-sms-recovery";
const headers = { "Cache-Control": "private, no-store" };
const pair = { email: z.string().trim().toLowerCase().email().max(254), phone: z.string().max(40) };
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("send"), ...pair }).strict(),
  z.object({ action: z.literal("verify"), ...pair, code: z.string().regex(/^\d{6}$/) }).strict(),
]);
const fail = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers });
const invalid = () => fail("Check the code and account details, or request a new code.", 400);
async function lookup(email: string, phone: string) {
  const [row] = await db()`select private.sms_recovery_member(${email}, ${phone.slice(1)}) as id`;
  return row?.id as string | null;
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return fail("Origin denied.", 403);
  if (!smsRecoveryAvailable()) return fail("Text recovery is unavailable. Use the email reset option.", 503);
  try {
    const parsed = schema.safeParse(await boundedCommunityBody(request, 1500)
      .then(b => JSON.parse(new TextDecoder().decode(b))).catch(() => null));
    if (!parsed.success) return fail("Check your email, Australian mobile number and code.", 400);
    const input = parsed.data, email = input.email;
    let phone: string;
    try { phone = normalizedPhone(input.phone); } catch { return fail("Enter an Australian mobile starting with 04 or +614.", 400); }
    const source = request.headers.get("x-vercel-forwarded-for") ?? request.headers.get("x-forwarded-for") ?? "unknown";
    const prefix = "sms-recovery:" + input.action + ":";
    if (!(await rateLimit(prefix + "source:" + hash(source), input.action === "send" ? 12 : 30, 300)))
      return fail("Too many attempts. Please wait five minutes.", 429);
    const limits = await Promise.all([
      rateLimit(prefix + "email:" + hash(email), input.action === "send" ? 3 : 6, 300),
      rateLimit(prefix + "mobile:" + hash(phone), input.action === "send" ? 3 : 6, 300),
    ]);
    const member = limits.every(Boolean) ? await lookup(email, phone) : null;
    const key = process.env.DOCKED_SMS_HOOK_SECRET!;
    // Keep provider tokens in memory until the verified account matches the challenge.
    const provider = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    if (input.action === "send") {
      const result = NextResponse.json({ ok: true }, { headers });
      // A throttled resend must leave the previous unexpired challenge usable.
      if (!limits.every(Boolean)) return result;
      result.cookies.set(cookie, issueChallenge(key, member ?? randomUUID(), email, phone), {
        path: "/", sameSite: "strict", secure: true, httpOnly: true, maxAge: challengeSeconds,
      });
      if (member) after(async () => {
        try {
          const { error } = await provider.auth.signInWithOtp({ phone, options: { shouldCreateUser: false, channel: "sms" } });
          if (error) console.warn("SMS recovery delivery unconfirmed", error.status);
        } catch { console.warn("SMS recovery provider unavailable"); }
      });
      return result;
    }
    if (!member || !matchesChallenge(request.cookies.get(cookie)?.value ?? "", key, member, email, phone)) return invalid();
    const { data, error } = await provider.auth.verifyOtp({ phone, token: input.code, type: "sms" });
    if (error || !data.session) return invalid();
    if (!verifiedRecoveryUser(data.user, member, email, phone) || await lookup(email, phone) !== member) {
      await provider.auth.signOut({ scope: "local" });
      return invalid();
    }
    const client = await authClient();
    if (!client) throw Error("Auth is unavailable");
    const saved = await client.auth.setSession({ access_token: data.session.access_token, refresh_token: data.session.refresh_token });
    if (saved.error) throw Error("Session could not be saved");
    const result = NextResponse.json({ ok: true, redirect: "/app/reset-password" }, { headers });
    result.cookies.set(cookie, "", { path: "/", httpOnly: true, secure: true, sameSite: "strict", maxAge: 0 });
    return result;
  } catch {
    return fail("Text recovery is temporarily unavailable. Try again or use the email reset option.", 503);
  }
}
