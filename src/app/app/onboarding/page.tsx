import { supportAddress, supportMailto } from "../../../brand/customer-brand";
import Link from "next/link";
import { identity } from "@/server/auth";
import { redirect } from "next/navigation";
import { onboardingIdentity } from "@/server/onboarding-identity";
import { appOnboardingState } from "@/server/app-onboarding";
import { AppOnboardingForm } from "@/components/app-auth-forms";
import { betaOwnerAuthenticationOnly } from "@/core/hosted-beta.mjs";
import { publicCustomersEnabled } from "@/core/public-customer";
import { verifiedPhone } from "@/core/public-phone";
export default async function AppOnboarding(props: {
  searchParams?: Promise<{ edit?: string | string[] }>;
}) {
  const who = await onboardingIdentity();
  if (!who) redirect("/app/login");
  if (who.mfaRequired && who.aal !== "aal2")
    redirect("/mfa?next=/app/onboarding");
  if (betaOwnerAuthenticationOnly(process.env)) redirect("/app/owner-setup");
  const publicCustomer = publicCustomersEnabled();
  if (publicCustomer && !verifiedPhone(who.user))
    redirect("/app/verify-phone");
  const state = await appOnboardingState(who.user.id);
  const editingPreferences =
    state.completed && (await props?.searchParams)?.edit === "preferences";
  if (!state.configurationPending && state.completed && !editingPreferences)
    redirect("/fantasy/play");
  const navigation = (await identity())?.customerView && (
    <Link href="/fantasy/profile">Back to Profile</Link>
  );
  if (state.configurationPending)
    return (
      <>
        {navigation}
        <h1>Account setup pending</h1>
        <p>
          Australian account setup is awaiting its regional configuration. Your
          existing account has not been changed.
        </p>
        <p>
          For help, contact{" "}
          <a href={supportMailto}>{supportAddress}</a>.
        </p>
      </>
    );
  return (
    <>
      {navigation && (
        <nav className="actions" aria-label="Customer navigation">
          {navigation}
          <Link className="button secondary" href="/fantasy/play">Continue browsing</Link>
        </nav>
      )}
      <AppOnboardingForm
        essentialsOnly={publicCustomer && !editingPreferences}
        legalRequired={state.legalRequired}
        usernameRequired={state.usernameRequired}
        minimumAge={state.minimumAge}
        preferences={state.preferences}
      />
    </>
  );
}
