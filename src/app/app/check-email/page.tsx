import { productName } from "@/brand/customer-brand";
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
  const { production, emailAvailable } = await environmentPresentation();
  return (
    <div className="app-auth-state">
      <h1>
        {production && !emailAvailable
          ? "Account email is unavailable"
          : "Check your email"}
      </h1>
      <p>
        {production && !emailAvailable
          ? "Verification and recovery email are not enabled. This page does not confirm that a message was sent."
          : recovery
            ? productName === "Docked"
              ? "Check your inbox and junk folder for “Reset your Docked password”. Open the newest email on any device and choose your new password in the browser it opens."
              : "Check your inbox and junk folder for a password reset email from Dynasty Deck or Docked. Open the newest email and choose your new password."
            : production
              ? "If your signup request was accepted, open your verification link to continue. Check your spam folder if needed."
              : "Open your verification link to continue. In this Preview, authentication messages are held in the approved test mailbox."}
      </p>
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
    </div>
  );
}
