import { productName, productTitle } from "../brand/customer-brand";
import "./docked-home.css";
import { headers } from "next/headers";
import { environmentPresentation } from "@/server/presentation";
import { phoneDeliveryReady } from "@/core/public-phone";
import { PaidLaunchHome } from "@/components/paid-launch-home";
import type { Metadata } from "next";
import { fantasyAssets } from "@/brand/fantasy-assets";
import { publicOrigin, publicSearchEnabled } from "@/server/public-search";

export const dynamic = "force-dynamic";
const title = `${productTitle} – Aussie Rules, Rugby League and American Football collectible cards`;
const description =
  `Collect Aussie Rules, Rugby League and American Football player cards, build your fantasy team and trade eligible cards with other members. Play ${productTitle} on the web, iPhone and Android.`;

export async function generateMetadata(): Promise<Metadata> {
  const index = await publicSearchEnabled();
  return {
    title: { absolute: title },
    description,
    itunes: { appId: "6838915065" },
    alternates: { canonical: publicOrigin + "/" },
    robots: { index, follow: index },
    openGraph: {
      type: "website",
      siteName: productTitle,
      title,
      description,
      url: publicOrigin,
      images: [fantasyAssets.social],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [fantasyAssets.social],
    },
  };
}

export default async function Home() {
  // Same request-cached registration projection as signup; this controls a link,
  // while Auth and the database independently enforce admission.
  const environment = await environmentPresentation();
  const canRegister =
    environment.registrationAvailable &&
    environment.publicCustomer &&
    environment.commercialSurface &&
    process.env.DOCKED_COMMERCIAL_CHECKOUT === "true" &&
    phoneDeliveryReady();
  return (
    <>
      <script
        nonce={(await headers()).get("x-docked-script-nonce") ?? undefined}
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: productTitle,
            alternateName: productName,
            url: publicOrigin + "/",
          }),
        }}
      />
      <PaidLaunchHome canRegister={canRegister} />
    </>
  );
}
