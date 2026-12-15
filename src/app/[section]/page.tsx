import { productName, supportAddress, supportMailto } from "../../brand/customer-brand";
import { competitionNames } from "@/core/competition-display";
import { brand } from "@/brand/brand";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiForm } from "@/components/forms";
import { AppAuthShell } from "@/components/app-auth-shell";
import { MfaForm } from "@/components/mfa-form";
import { publicCustomersEnabled } from "@/core/public-customer";
export const metadata = {
  title: `${productName} account and support`,
  robots: { index: false, follow: false },
};
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { section } = await params;
  const query = await searchParams;
  const redirects: Record<string, string> = {
    login: "/app/login",
    join: "/app/signup",
    recover: "/app/forgot-password",
    "reset-password": "/app/reset-password",
    terms: publicCustomersEnabled()
      ? "/commercial-policy"
      : "/beta-policies#terms",
    privacy: "/beta-policies#privacy",
    "safer-gambling": "/beta-policies#responsible-gambling",
  };
  if (redirects[section]) redirect(redirects[section]);
  if (section === "mfa")
    return (
      <AppAuthShell customer>
        <h1>Protect your account</h1>
        <p>
          Sign in first. Privileged operations require a verified MFA session.
        </p>
        <MfaForm next={query.next} />
        <Link href="/app">Continue to {productName}</Link>
      </AppAuthShell>
    );
  if (section === "unsubscribe")
    return (
      <AppAuthShell customer>
        <h1>Pause optional messages</h1>
        <ApiForm
          endpoint={
            "/api/unsubscribe?token=" + encodeURIComponent(query.token ?? "")
          }
          action="unsubscribe"
          submit="Pause all optional messages"
        >
          <p>
            Necessary account notices are separate from optional communications.
          </p>
        </ApiForm>
      </AppAuthShell>
    );
  if (!["about", "contact", "legacy-support"].includes(section)) notFound();
  return (
    <AppAuthShell customer>
      <h1>{section === "about" ? brand.tagline : `${productName} support`}</h1>
      <p>
        {productName} is a fantasy sports card platform. Collect limited cards, build
        teams and compete in {competitionNames.SALARY_CAP} or{" "}
        {competitionNames.OPEN}. Available sports depend on your approved
        account eligibility and the current release configuration.
      </p>
      <p>
        American Football, Aussie Rules and Rugby League share one {productName} account. Free Core players support
        eligible free competitions. Optional Standard and Premium packs and
        credit sales are available only where enabled. Scoring follows each
        competition’s saved rules. Clearly labelled practice fixtures and test
        inventory are separate from verified results and permanent collectibles.
        {publicCustomersEnabled() ? (
          <>After identity and bank verification, you can <Link href="/profile/withdrawals">request a withdrawal</Link> from eligible completed card sales and funded cash prizes.</>
        ) : "Test credits have no cash value. Cash prizes and withdrawals are disabled."}
      </p>
      {section === "legacy-support" && (
        <p>
          Support for previous physical-product orders and warranties remains
          separate. Please include your order reference; never send payment
          details or passwords.
        </p>
      )}
      <p>
        <a href={supportMailto}>{supportAddress}</a>
      </p>
      <Link href="/">{productName} home</Link>
    </AppAuthShell>
  );
}
