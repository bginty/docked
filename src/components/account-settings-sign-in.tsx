import { productUpper } from "../brand/customer-brand";
import Link from "next/link";

export function AccountSettingsSignIn({ configured }: { configured: boolean }) {
  return (
    <section className="app-panel">
      <h2>
        {configured ? "Sign in to manage your account" : "Account settings are unavailable"}
      </h2>
      {configured ? (
        <>
          <p>After signing in, open Account settings from your profile.</p>
          <Link className="pack-control primary" href="/app/login?next=%2Ffantasy%2Fprofile">
            Sign in
          </Link>
        </>
      ) : (
        <p>Try again later or contact {productUpper} Support for help with your account.</p>
      )}
      <p>
        <Link href="/account-deletion">Account deletion information</Link>
        {" · "}
        <Link href="/help">Help &amp; Support</Link>
      </p>
    </section>
  );
}
