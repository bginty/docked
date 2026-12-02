import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { normalizedPhone, phoneDeliveryReady, verifiedPhone } from "./public-phone";
import { isEmailOwnershipVerified } from "./auth-policy";
import type { User } from "@supabase/supabase-js";

export const challengeSeconds = 300;

export function smsRecoveryAvailable(env = process.env) {
  return env.APP_ENV === "production" && env.DOCKED_ISOLATED_PUBLIC !== "true" &&
    phoneDeliveryReady(env) && env.DOCKED_SMS_BUDGET_HOOK_ENABLED === "true" &&
    Boolean(env.DOCKED_SMS_HOOK_SECRET);
}

function signature(key: string, nonce: string, expires: number, member: string, email: string, phone: string) {
  return createHmac("sha256", key).update(JSON.stringify(["docked-sms-recovery-v1", nonce, expires, member, email, phone])).digest();
}

export function issueChallenge(key: string, member: string, email: string, phone: string, now = Date.now()) {
  const expires = Math.floor(now / 1000) + challengeSeconds;
  const nonce = randomBytes(16).toString("hex");
  return [nonce, expires, signature(key, nonce, expires, member, email, phone).toString("hex")].join(".");
}

export function matchesChallenge(value: string, key: string, member: string, email: string, phone: string, now = Date.now()) {
  const match = /^([a-f0-9]{32})\.(\d{10})\.([a-f0-9]{64})$/.exec(value);
  if (!match) return false;
  const expires = Number(match[2]), seconds = Math.floor(now / 1000);
  return expires > seconds && expires <= seconds + challengeSeconds &&
    timingSafeEqual(Buffer.from(match[3], "hex"), signature(key, match[1], expires, member, email, phone));
}

export function verifiedRecoveryUser(user: User | null, member: string, email: string, phone: string) {
  return user?.id === member && !user.is_anonymous && isEmailOwnershipVerified(user) &&
    user.email?.toLowerCase() === email && verifiedPhone(user) && normalizedPhone(user.phone!) === phone;
}
