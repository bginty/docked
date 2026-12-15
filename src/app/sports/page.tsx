import type { Metadata } from "next";
import Link from "next/link";
import { sports } from "@/content/sports";
import { productTitle } from "@/brand/customer-brand";
import { fantasyAssets } from "@/brand/fantasy-assets";
import { customerSports, isCustomerSport } from "@/core/customer-sports";
import { sportGuides } from "@/core/sport-guides";
import { publicOrigin, publicSearchEnabled } from "@/server/public-search";
import "./guides.css";

export async function generateMetadata(): Promise<Metadata> {
  const title = "Fantasy sports and team sizes | " + productTitle;
  const description = "Compare Aussie Rules, Rugby League and American Football fantasy teams. Choose a sport to learn the positions and start collecting player cards.";
  const url = publicOrigin + "/sports";
  const index = await publicSearchEnabled();
  return {
    title: { absolute: title }, description, alternates: { canonical: url },
    robots: { index, follow: index },
    openGraph: { title, description, url, type: "website", images: [fantasyAssets.social] },
  };
}
export default function Sports() {
  return <article className="sport-guide">
    <nav><Link prefetch={false} href="/">{productTitle}</Link><Link prefetch={false} href="/app/login">Log in</Link></nav>
    <span className="guide-kicker">Fantasy sports</span>
    <h1>Choose your sport</h1>
    <p>Each sport has its own collection and lineup. Start with a sport you follow or compare the positions below.</p>
    {customerSports.map(id => <section key={id}>
      <h2><Link prefetch={false} href={"/sports/" + id}>{sportGuides[id].name} →</Link></h2>
      <p>{sportGuides[id].count} players · {sportGuides[id].shape.join(" · ")}</p>
    </section>)}
    <details><summary>Other community sports</summary>
      <nav>{sports.filter(s => !isCustomerSport(s.slug)).map(s =>
        <Link key={s.slug} prefetch={false} href={"/sports/" + s.slug}>{s.title}</Link>)}</nav>
    </details>
    <nav><Link prefetch={false} href="/app/onboarding?edit=preferences">Save sport preferences</Link></nav>
  </article>;
}
