import { CustomerLightIcon } from "./app-icon";
import { sportDisplayName } from "@/core/customer-sports";
import Link from "next/link";
import type { PublicSport } from "@/core/public-customer";

export function PublicClubhouse({ sport }: { sport: PublicSport }) {
  return (
    <nav className="clubhouse-links" aria-labelledby="clubhouse-heading">
      <h1 id="clubhouse-heading" className="sr-only">
        {sportDisplayName(sport)} clubhouse
      </h1>
      <Link
        className="pack-control secondary"
        href={`/fantasy/prizes?sport=${sport}`}
      >
        <CustomerLightIcon name="trophy" />Prizes
      </Link>
      <Link
        className="pack-control secondary"
        href={`/fantasy/results?sport=${sport}`}
      >
        <CustomerLightIcon name="edge" />Leaderboard
      </Link>
      <Link className="pack-control secondary" href={`/fantasy/how-to-play?sport=${sport}`}>
        <CustomerLightIcon name="feed" />How to play
      </Link>
    </nav>
  );
}
