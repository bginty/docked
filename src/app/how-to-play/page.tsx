import { productName } from "../../brand/customer-brand";
import Link from "next/link";
import { customerSportNames, customerSports, isCustomerSport } from "@/core/customer-sports";
import { FantasyLogo } from "@/components/fantasy-brand";
import { HowToPlay } from "@/components/how-to-play";
import "@/components/how-to-play.css";

export const metadata = { title: "How to Play" };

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
    </div>
  );
}
