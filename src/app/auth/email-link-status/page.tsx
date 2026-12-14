import { productName } from "../../../brand/customer-brand";
import Link from "next/link";
import { AppAuthShell } from "@/components/app-auth-shell";
import { SignupPanel } from "@/components/signup-panel";

export const metadata = {
  title: `Email verification | ${productName}`,
  robots: { index: false, follow: false },
};

export default async function EmailLinkStatus({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string | string[] }>;
}) {
  const { reason } = await searchParams;
  const message = reason === "unavailable"
    ? `${productName} could not confirm your email right now. Open your original verification email and try again later.`
    : reason === "expired"
      ? "This link has expired or has already been used. If you already verified your email, sign in to continue."
      : `This link is incomplete or invalid. Open the verification link in your most recent ${productName} signup email.`;
  return (
    <AppAuthShell customer>
      <SignupPanel>
        <div className="app-auth-state">
          <h1>Check your verification email</h1>
          <p>{message}</p>
          <Link href="/app/login" className="button">Continue to sign in</Link>
        </div>
      </SignupPanel>
    </AppAuthShell>
  );
}
