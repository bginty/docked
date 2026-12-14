import { productName } from "../../../brand/customer-brand";
import Link from "next/link";
import { onboardingIdentity } from "@/server/onboarding-identity";

export default async function EmailConfirmed() {
  const verified = Boolean(await onboardingIdentity());
  return (
    <div className="app-auth-state">
      <h1>{verified ? "Email verified" : `Continue to ${productName}`}</h1>
      <p>Open {productName} to continue with your account. You can also continue on this website.</p>
      <a className="button" href="intent://app/verified#Intent;scheme=docked;package=docked.fantasy;S.browser_fallback_url=https%3A%2F%2Fdocked.com.au%2Fapp%2Fverified;end">Open {productName} app</a>
      <Link href="/app/verified">Continue on the website</Link>
    </div>
  );
}
