import { CustomerLightIcon } from "@/components/app-icon";
import { LogoutControls } from "@/components/account-navigation";
import { AppearanceSwitch } from "@/components/appearance-switch";
import { cookies } from "next/headers";
import { appearanceCookie, customerAppearance } from "@/core/customer-appearance";
import Link from "next/link";
import { identity } from "@/server/auth";
import { config } from "@/server/config";
import { AppShell } from "@/components/app-shell";
import { AccountSettingsSignIn } from "@/components/account-settings-sign-in";
import { NativeOpenPreference } from "@/components/native-open-preference";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Account settings",
  robots: { index: false, follow: false },
};
export default async function Dashboard({ searchParams }: {
  searchParams: Promise<{ appOpens?: string }>;
}) {
  const settings = config();
  const who = settings.database && settings.auth ? await identity() : null;
  return (
    <AppShell authenticated={!!who}>
      <div className="app-settings">
        <header className="app-page-heading"><h1>Account settings</h1></header>
        {!who ? (
          <AccountSettingsSignIn configured={Boolean(settings.database && settings.auth)} />
        ) : (
          <>
            <section className="app-panel" id="preferences">
              <h2><CustomerLightIcon name="profile" />Profile and preferences</h2>
              <nav
                className="member-settings-links"
                aria-label="Profile and preferences"
              >
                <Link href="/fantasy/profile"><CustomerLightIcon name="profile" />My profile</Link>
                <Link href="/profile#edit"><CustomerLightIcon name="settings" />Edit community profile</Link>
                <Link href="/app/onboarding?edit=preferences">
                  <CustomerLightIcon name="trophy" />Sports preferences
                </Link>
                <Link href="/fantasy/social?settings=alerts">
                  <CustomerLightIcon name="bell" />Notification preferences
                </Link>
                <Link href="/notifications"><CustomerLightIcon name="mail" />Notification inbox</Link>
              </nav>
            </section>
            <AppearanceSwitch initial={customerAppearance((await cookies()).get(appearanceCookie)?.value)} />
            <section className="app-panel" id="account-controls">
              <h2><CustomerLightIcon name="shield" />Security and privacy</h2>
              <nav
                className="member-settings-links"
                aria-label="Security and privacy"
              >
                <Link href="/mfa"><CustomerLightIcon name="shield" />Multi-factor authentication</Link>
                <a href="/api/member" download>
                  <CustomerLightIcon name="share" />Export account data
                </a>
                <Link href="/privacy"><CustomerLightIcon name="info" />Privacy and legal</Link>
                <Link href="/dashboard/delete"><CustomerLightIcon name="profile" />Delete account</Link>
              </nav>
            </section>
            <p>
              <Link href="/help"><CustomerLightIcon name="comment" />Help &amp; Support</Link>
            </p>
            <NativeOpenPreference member={who.user.id} result={(await searchParams).appOpens} />
            <LogoutControls allDevices />
          </>
        )}
      </div>
    </AppShell>
  );
}
