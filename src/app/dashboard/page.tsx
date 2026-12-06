import { LogoutControls } from "@/components/account-navigation";
import Link from "next/link";
import { identity } from "@/server/auth";
import { config } from "@/server/config";
import { AppShell } from "@/components/app-shell";
import { AppHeading } from "@/components/community-basics";
import { AccountSettingsSignIn } from "@/components/account-settings-sign-in";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Account settings",
  robots: { index: false, follow: false },
};
export default async function Dashboard() {
  const settings = config();
  const who = settings.database && settings.auth ? await identity() : null;
  return (
    <AppShell authenticated={!!who}>
      <div className="app-settings">
        <AppHeading eyebrow="PROFILE" title="Account settings" />
        {!who ? (
          <AccountSettingsSignIn configured={Boolean(settings.database && settings.auth)} />
        ) : (
          <>
            <section className="app-panel" id="preferences">
              <h2>Profile and preferences</h2>
              <nav
                className="member-settings-links"
                aria-label="Profile and preferences"
              >
                <Link href="/fantasy/profile">My profile</Link>
                <Link href="/profile#edit">Edit community profile</Link>
                <Link href="/app/onboarding?edit=preferences">
                  Sports preferences
                </Link>
                <Link href="/fantasy/social?settings=alerts">
                  Notification preferences
                </Link>
                <Link href="/notifications">Notification inbox</Link>
              </nav>
            </section>
            <section className="app-panel" id="account-controls">
              <h2>Security and privacy</h2>
              <nav
                className="member-settings-links"
                aria-label="Security and privacy"
              >
                <Link href="/mfa">Multi-factor authentication</Link>
                <a href="/api/member" download>
                  Export account data
                </a>
                <Link href="/privacy">Privacy and legal</Link>
                <Link href="/dashboard/delete">Delete account</Link>
              </nav>
            </section>
            <p>
              <Link href="/help">Help &amp; Support</Link>
            </p>
            <LogoutControls allDevices />
          </>
        )}
      </div>
    </AppShell>
  );
}
