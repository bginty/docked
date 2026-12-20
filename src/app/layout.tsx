import { dynastyDeckBrand, productName, productUpper } from "../brand/customer-brand";
import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { appearanceCookie, customerAppearance } from "@/core/customer-appearance";
import "./brand-theme.css";
export const dynamic = "force-dynamic";
import "./globals.css";
import "./sports-visuals.css";
import "./sports-experience.css";
import "./community-app.css";
import "./native.css";
import "./mobile-app.css";
import "./app-auth.css";
import "./beta-experience.css";
import { NativeBridge } from "@/components/native-bridge";
import { nativeOpenStart } from "@/core/native-app-opens";
import { environmentPresentation } from "@/server/presentation";
import { EnvironmentProvider } from "@/components/environment-context";
import { AnalyticsObserver } from "@/components/analytics-observer";
import { brand } from "@/brand/brand";
import "./fantasy.css";
import "./fantasy-play.css";
import "./pack-opening.css";
import "./pack-pull-share.css";
import "./scoring.css";
import "./mobile-cleanup.css";
import "./play-cards.css";
import "./redemption.css";
import "./social-hub.css";
import "./collectible.css";
import "./card-viewer.css";
import "./player-statistics.css";
import "./nfl-testing.css";
import "./standings.css";
import "./prizes.css";
import "./startup-loading.css";
import { StartupBoundary } from "@/components/startup-loading";
import "./pack-shop.css";
import "./premium-ux.css";
import "./multi-sport.css";
import "./owned-collection.css";
import "./marketplace.css";
import "./member-surfaces.css";
import "./foil-pack-artwork.css";
import { SportProvider } from "@/components/sport-context";
import { fantasyTagline } from "@/core/fantasy";
import { fantasyAssets } from "@/brand/fantasy-assets";
import { reviewOrigin } from "@/core/hosted-review.mjs";
import { betaOrigin } from "@/core/hosted-beta.mjs";
export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.DOCKED_BETA_STAGING === "true"
      ? betaOrigin(process.env)
      : process.env.DOCKED_HOSTED_REVIEW === "true"
        ? reviewOrigin(process.env)
        : (process.env.SITE_URL ?? "http://localhost:3000"),
  ),
  title: { default: `${productName} — ` + fantasyTagline, template: `%s | ${productName}` },
  description:
    "Permanent American Football, Aussie Rules and Rugby League collectible cards. Standard and Premium packs, lifetime rarity limits and secure saved collections. Australian customers aged 18 or older.",
  manifest: "/manifest.webmanifest",
  robots: { index: false, follow: false },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: productName,
  },
  icons: { icon: fantasyAssets.favicon, apple: fantasyAssets.apple },
  openGraph: {
    title: `${productName} — ` + fantasyTagline,
    images: [fantasyAssets.social],
  },
  twitter: {
    card: "summary_large_image",
    title: `${productName} — ` + fantasyTagline,
    images: [fantasyAssets.social],
  },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: brand.colors.navy,
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [environment, preferences] = await Promise.all([environmentPresentation(), cookies()]);
  return (
    <html lang="en" data-scroll-behavior="smooth" data-appearance={customerAppearance(preferences.get(appearanceCookie)?.value)}>
      <body className="fantasy-mode" data-brand-preview={dynastyDeckBrand ? "dynasty-deck" : undefined}>
        {process.env.DOCKED_ISOLATED_GOOGLE_TEST === "true" && (
          <aside
            aria-label="Isolated acceptance notice"
            style={{ padding: 12, background: "#18364b", color: "white" }}
          >
            Isolated Google TEST · No real money or permanent cards
            <form action="/profile/qa_billing_exit" method="post">
              <button>Exit TEST session</button>
            </form>
          </aside>
        )}
        <EnvironmentProvider value={environment}>
          <SportProvider>
            {environment.liveBeta && (
              <div
                className="topline"
                role="region"
                aria-label="Beta participation notice"
              >
                <span>{productUpper} BETA · Invited members only</span>
                <span>
                  18+ · Experimental gameplay and rankings · No cash value
                </span>
              </div>
            )}
            <AnalyticsObserver />
            <NativeBridge countOpens={Boolean(nativeOpenStart(process.env.DOCKED_APP_OPENS_FROM))} />
            <a className="skip-link" href="#main">
              Skip to content
            </a>
            <main id="main">
              <StartupBoundary>{children}</StartupBoundary>
            </main>
          </SportProvider>
        </EnvironmentProvider>
      </body>
    </html>
  );
}
import "./owner-reference.css";
import "./customer-appearance.css";
import "./sport-themes.css";
import "./sport-navigation.css";
