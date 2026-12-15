import { productName, supportAddress, supportMailto } from "../../brand/customer-brand";
import { competitionNames } from "@/core/competition-display";
import { legacyAccountLink } from "@/core/legacy-account-link";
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
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { section } = await params;
  const query = await searchParams;
  if (section === "login" || section === "join") {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (typeof value === "string") params.append(key, value);
      else if (Array.isArray(value)) for (const part of value) params.append(key, part);
    }
    const destination = legacyAccountLink(section, params);
    if (destination) redirect(destination);
  }
  const redirects: Record<string, string> = {
    recover: "/app/forgot-password",
    "reset-password": "/app/reset-password",
    terms: publicCustomersEnabled()
      ? "/commercial-policy"
      : "/beta-policies#terms",
    privacy: "/beta-policies#privacy",
    "safer-gambling": "/beta-policies#responsible-gambling",
  };
  if (Object.hasOwn(redirects, section)) redirect(redirects[section]);
  if (section === "mfa")
    return (
      <AppAuthShell customer>
        <h1>Protect your account</h1>
        <p>
          Sign in first. Privileged operations require a verified MFA session.
        </p>
        <MfaForm next={typeof query.next === "string" ? query.next : undefined} />
        <Link href="/app">Continue to {productName}</Link>
      </AppAuthShell>
    );
  if (section === "unsubscribe")
    return (
      <AppAuthShell customer>
        <h1>Pause optional messages</h1>
        <ApiForm
          endpoint={
            "/api/unsubscribe?token=" + encodeURIComponent(typeof query.token === "string" ? query.token : "")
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
        Collect player cards and build fantasy teams on {productName}. Choose
        from {competitionNames.CORE_ONLY}, {competitionNames.SALARY_CAP} and{" "}
        {competitionNames.OPEN} where available.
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
