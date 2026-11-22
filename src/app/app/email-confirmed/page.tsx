import Link from "next/link";
import { redirect } from "next/navigation";
import { onboardingIdentity } from "@/server/onboarding-identity";

export default async function EmailConfirmed() {
  if (!(await onboardingIdentity())) redirect("/app/login");
  return (
    <div className="app-auth-state">
      <h1>Email verified</h1>
      <p>Continue in Docked or use this browser. If the app asks you to sign in, use the account you just verified.</p>
      <a className="button" href="intent://app/verified#Intent;scheme=docked;package=docked.fantasy;S.browser_fallback_url=https%3A%2F%2Fdocked.com.au%2Fapp%2Fverified;end">Open Docked app</a>
      <Link href="/app/verified">Continue on the website</Link>
    </div>
  );
}
