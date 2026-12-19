import { productName, dynastyDeckBrand, supportMailto } from "../../../brand/customer-brand";
import Link from "next/link";
import { AppAuthForm } from "@/components/app-auth-forms";
import { memberReturnPath } from "@/core/member-access-recovery";
import { isCustomerSport } from "@/core/customer-sports";
export default async function AppLogin({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reason?: string }>;
}) {
  const params = await searchParams;
  const next = memberReturnPath(params.next) ?? undefined;
  const sport = next?.startsWith("/fantasy/play?") ? new URLSearchParams(next.split("?")[1]).get("sport") : null;
  return (
    <div className="account-entry">
      <header className="entry-intro">
        <div><span>Member access</span><Link href={isCustomerSport(sport) ? "/app/signup?sport=" + sport : "/app/signup"}>Create account</Link></div>
        <h1>Welcome back</h1>
        <p>Log in to your {productName} team and collection.</p>
      </header>
      <div className="entry-block">
        {params.reason === "session-expired" && (
          <p role="status">
            Your session has expired. Sign in again with your existing account.
          </p>
        )}
        <AppAuthForm mode="login" next={next} />
      </div>
      {dynastyDeckBrand && <p className="entry-note">Joined before the name change? Use your existing email and password.</p>}
      <a className="entry-help" href={supportMailto}>Contact support</a>
    </div>
  );
}
