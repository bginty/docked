/** Phone control is independent of launch switches and never replaces staff MFA. */
export const verifiedPhoneRequired = "Verified phone required";
export function normalizedPhone(value: string) {
  const digits = value.trim().replace(/[ ()\u00a0\u202f-]/g, "");
  // People sometimes keep the local 0 when typing or pasting after +61.
  const mobile = /^(?:0|\+?610?)(4[0-9]{8})$/.exec(digits);
  if (!mobile)
    throw Error("Enter an Australian mobile number, starting with 04 or +614.");
  return "+61" + mobile[1];
}
export function verifiedPhone(
  user: { phone?: string; phone_confirmed_at?: string },
  now = Date.now(),
) {
  const timestamp = Date.parse(user.phone_confirmed_at ?? "");
  return (
    /^\+?614[0-9]{8}$/.test(user.phone ?? "") &&
    Number.isFinite(timestamp) &&
    timestamp <= now
  );
}
export function phoneDeliveryReady(
  env: Record<string, string | undefined> = process.env,
) {
  return (
    env.DOCKED_PUBLIC_CUSTOMERS === "true" &&
    env.DOCKED_BETA_STAGING !== "true" &&
    env.DOCKED_PUBLIC_PHONE_OTP === "true" &&
    (env.DOCKED_PUBLIC_PHONE_POLICY_REFERENCE?.trim().length ?? 0) >= 16
  );
}
