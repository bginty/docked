import { productName } from "../../brand/customer-brand";
import Link from "next/link";
import { customerSportNames, customerSports, isCustomerSport } from "@/core/customer-sports";
import { FantasyLogo } from "@/components/fantasy-brand";
import { HowToPlay } from "@/components/how-to-play";
import "@/components/how-to-play.css";

import { publicOrigin, publicSearchEnabled } from "@/server/public-search";
import { productTitle } from "@/brand/customer-brand";
import { fantasyAssets } from "@/brand/fantasy-assets";

export async function generateMetadata() {
  const index = await publicSearchEnabled();
  const url = publicOrigin + "/how-to-play";
  const title = "How to play fantasy sports with cards | " + productTitle;
  const description = "From your free Core packs to a first lineup. Learn how positions, salary caps, multipliers, lockouts and round results work.";
  const images = [publicOrigin + fantasyAssets.social];
  return {
    title: { absolute: title }, description, alternates: { canonical: url },
    robots: { index, follow: index },
    openGraph: { title, description, url, images, type: "website" },
    twitter: { title, description, images, card: "summary_large_image" },
  } as const;
}

export default async function PublicHowToPlayPage({ searchParams }: {
  searchParams: Promise<{ sport?: string }>;
}) {
  const { sport: requested } = await searchParams;
  const sport = isCustomerSport(requested) ? requested : "nfl";
  return (
    <div className="public-play-guide" data-customer-ui="">
      <Link className="guide-home" href="/" aria-label={`${productName} home`}><FantasyLogo /></Link>
      <nav className="guide-sports" aria-label="Choose a sport">
        {customerSports.map(id => <Link key={id} href={`/how-to-play?sport=${id}`}
          aria-current={id === sport ? "page" : undefined}>{customerSportNames[id]}</Link>)}
      </nav>
      <HowToPlay sport={sport} />
      <nav className="guide-sports" aria-label="More help"><Link href={"/sports/" + sport}>{customerSportNames[sport]} positions</Link><Link href="/sports">Compare sports</Link><Link href="/help">Get help</Link></nav>
    </div>
  );
}
