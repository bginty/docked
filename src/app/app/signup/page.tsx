import { customerOnboardingEnabled } from "@/core/customer-onboarding.mjs";
import Link from "next/link";
import { AppAuthForm } from "@/components/app-auth-forms";
import { environmentPresentation } from "@/server/presentation";
import { CustomerSignup } from "@/components/customer-signup";
import { publicReferralCampaign } from "@/server/public-referral-status";
export default async function AppSignup({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string | string[]; campaign?: string | string[] }>;
}) {
  const environment = await environmentPresentation();
  if (customerOnboardingEnabled())
    return (
      <>
        <h1>Create your Docked account</h1>
        <CustomerSignup />
      </>
    );
  const campaign = await publicReferralCampaign();
  const query = await searchParams;
  return (
    <>
      <h1>Create your Docked account</h1>
      <p className="app-auth-hint">
        {environment.production || environment.publicCustomer
          ? environment.registrationAvailable
            ? "Create a free account. Marketing is optional and separate from account messages."
            : `Registration is unavailable. ${environment.reason ?? "Please check back later."}`
          : "Closed Preview · an invitation or approved test email setup is required."}
      </p>
      <AppAuthForm
        mode="signup"
        referralCampaign={campaign?.open ? campaign : undefined}
        referralCode={
          campaign?.open
            ? String(query.campaign && query.campaign !== campaign.version ? "" : query.ref ?? "")
                .toUpperCase()
                .slice(0, 16)
            : undefined
        }
      />
      <p className="app-auth-switch">
        Already a member? <Link href="/app/login">Log in</Link>
      </p>
    </>
  );
}
