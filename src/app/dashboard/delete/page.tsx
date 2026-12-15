import { productName } from "../../../brand/customer-brand";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { AccountSettingsSignIn } from "@/components/account-settings-sign-in";
import { ApiForm, Field } from "@/components/forms";
import { identity } from "@/server/auth";
import { config } from "@/server/config";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Delete account",
  robots: { index: false, follow: false },
};

export default async function DeleteAccount() {
  const settings = config();
  const configured = Boolean(settings.database && settings.auth);
  const who = configured ? await identity() : null;
  return (
    <AppShell authenticated={!!who}>
      <div className="app-settings">
        <Link href="/dashboard">Back to account settings</Link>
        <h1>Delete account</h1>
        {who ? (
          <section className="app-panel">
            <p>
              You’ll lose access to your profile, cards and credits. Deleting
              your account signs you out on every device.
            </p>
            <p>
              {productName} retains the ownership, competition, consent and audit
              records described in the{" "}
              <Link href="/retention">data retention notice</Link>.{" "}
              <Link href="/account-deletion">
                Read the full deletion information
              </Link>
              .
            </p>
            <p>
              <a href="/api/member" download>
                Export your account data
              </a>{" "}
              before you continue.
            </p>
            <ApiForm
              endpoint="/api/member"
              action="delete"
              submit="Delete my account"
            >
              <Field label="Type DELETE to confirm" name="confirm" required />
            </ApiForm>
          </section>
        ) : (
          <AccountSettingsSignIn configured={configured} />
        )}
      </div>
    </AppShell>
  );
}
