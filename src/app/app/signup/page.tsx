import { customerOnboardingEnabled } from "@/core/customer-onboarding.mjs";
import { WelcomeSignupPanel } from "@/components/signup-panel";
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
      <WelcomeSignupPanel><CustomerSignup /></WelcomeSignupPanel>
    );
  const campaign = await publicReferralCampaign();
  const query = await searchParams;
  return (
    <WelcomeSignupPanel>
      {environment.production || environment.publicCustomer ? (
        !environment.registrationAvailable && <p className="app-auth-hint">Registration is unavailable. {environment.reason ?? "Please check back later."}</p>
      ) : <p className="app-auth-hint">Closed Preview · an invitation or approved test email setup is required.</p>}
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
    </WelcomeSignupPanel>
  );
}
