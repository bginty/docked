import { redirect } from "next/navigation";
import { onboardingIdentity } from "@/server/onboarding-identity";
import { publicCustomersEnabled } from "@/core/public-customer";
import { verifiedPhone } from "@/core/public-phone";

export default async function AppVerified() {
  const who = await onboardingIdentity();
  if (!who) redirect("/app/login");
  if (who.mfaRequired && who.aal !== "aal2") redirect("/mfa?next=/app/verified");
  if (publicCustomersEnabled()) {
    if (!verifiedPhone(who.user)) redirect("/app/verify-phone");
    if (!who.profile) redirect("/app/onboarding");
  }
  redirect("/app");
}
