import { productName, supportMailto } from "@/brand/customer-brand";
import Link from "next/link";
import { AppAuthForm } from "@/components/app-auth-forms";
import { environmentPresentation } from "@/server/presentation";
export default async function AppCheckEmail({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; referral?: string; resend?: string }>;
}) {
  const query = await searchParams;
  const recovery = query.type === "recovery";
  const { production, emailAvailable, publicCustomer } = await environmentPresentation();
  return (
    <div className="app-auth-state account-entry entry-block">
      <h1>
        {production && !emailAvailable
          ? "Account email is unavailable"
          : "Check your email"}
      </h1>
      <p>
        {production && !emailAvailable
          ? "Verification and recovery email are not enabled. This page does not confirm that a message was sent."
          : recovery
            ? `Check your inbox and junk folder for your ${productName} password reset email. Open the newest email and choose your new password.`
            : production
              ? "If your request was accepted, open the newest link in your email. Check your junk folder too."
              : "Open your verification link to continue. In this Preview, authentication messages are held in the approved test mailbox."}
      </p>
      {!recovery && publicCustomer && emailAvailable && (
        <p className="entry-note">Next, verify your Australian mobile if you haven’t already. You can log back in to continue.</p>
      )}
      {recovery && emailAvailable && (
        <Link href="/app/forgot-password">Request another reset email</Link>
      )}
      {!recovery && query.referral === "unavailable" && (
        <p>
          Your referral code became unavailable during signup. You can still
          verify your account.
        </p>
      )}
      {!recovery && (
        <details open={query.resend === "1"}>
          <summary>Need another verification link?</summary>
          <AppAuthForm mode="resend" />
        </details>
      )}
      <Link className="button" href="/app/login">
        Back to login
      </Link>
      <a className="entry-help" href={supportMailto}>Contact support</a>
    </div>
  );
}
