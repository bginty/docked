import { productName } from "../brand/customer-brand";
export const passwordMinimum = 6;
export const passwordHint = "Use at least 6 characters, including a letter and a number.";
export const passwordPattern = "(?=.*[A-Za-z])(?=.*[0-9]).*";

export function validNewPassword(value: string) {
  return [...value].length >= passwordMinimum && value.length <= 128 &&
    /[A-Za-z]/.test(value) && /[0-9]/.test(value);
}

type PasswordError = { code?: string; reasons?: string[]; message?: string; status?: number };
export function weakPasswordMessage(error: PasswordError) {
  if (error.reasons?.includes("pwned") || /easy to guess|breached|compromised|pwned/i.test(error.message ?? ""))
    return "Choose a different password. This one is known to be easy to guess or has appeared in a data breach.";
  return "Choose a stronger password. " + passwordHint;
}
export function signupFailure(error: PasswordError | null) {
  if (error?.code === "weak_password" || /password is known to be weak/i.test(error?.message ?? ""))
    return { status: 422, error: weakPasswordMessage(error!) };
  if (error?.status === 429)
    return { status: 429, error: "Too many attempts. Wait a few minutes before trying again." };
  if (error?.code === "email_address_invalid")
    return { status: 400, error: "Check your email address and try again." };
  return { status: 503, error: `${productName} couldn’t confirm signup. Try again shortly or contact ${productName} support.` };
}
