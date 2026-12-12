import { customerOnboardingEnabled } from "@/core/customer-onboarding.mjs";
import { WelcomeSignupPanel } from "@/components/signup-panel";
import { AppAuthForm } from "@/components/app-auth-forms";
import { environmentPresentation } from "@/server/presentation";
import { CustomerSignup } from "@/components/customer-signup";
import { friendPackVersion } from "@/core/referral-rewards";
import { isPublicSport } from "@/core/public-customer";
import { friendPacksOpen, publicReferralCampaign } from "@/server/public-referral-status";
export default async function AppSignup({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string | string[]; campaign?: string | string[]; sport?: string }>;
}) {
  const environment = await environmentPresentation();
  if (customerOnboardingEnabled())
    return (
      <WelcomeSignupPanel><CustomerSignup /></WelcomeSignupPanel>
    );
  const [campaign, friendsOpen, query] = await Promise.all([publicReferralCampaign(), friendPacksOpen(), searchParams]);
  const friends = friendsOpen && (!query.campaign || query.campaign === friendPackVersion);
  const invite = typeof query.ref === "string" ? query.ref : "";
  return (
    <WelcomeSignupPanel>
      {environment.production || environment.publicCustomer ? (
        !environment.registrationAvailable && <p className="app-auth-hint">Registration is unavailable. {environment.reason ?? "Please check back later."}</p>
      ) : <p className="app-auth-hint">Closed Preview · an invitation or approved test email setup is required.</p>}
      {query.campaign === friendPackVersion && !friendsOpen && (
        <p role="status" className="app-auth-hint">This referral offer is currently unavailable. If you sign up now, you won’t earn a referral pack.</p>
      )}
      <AppAuthForm
        mode="signup"
        friendPacks={friends}
        referralSport={isPublicSport(query.sport) ? query.sport : "afl"}
        referralCampaign={campaign?.open && !friends ? campaign : undefined}
        referralCode={
          friends ? invite.slice(0, 64) : campaign?.open
            ? String(query.campaign && query.campaign !== campaign.version ? "" : invite)
                .toUpperCase()
                .slice(0, 16)
            : undefined
        }
      />
    </WelcomeSignupPanel>
  );
}
