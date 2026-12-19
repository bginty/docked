import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { sports } from "@/content/sports";
import { customerSports, isCustomerSport } from "@/core/customer-sports";
import { sportGuides, guideLinks } from "@/core/sport-guides";
import { productTitle } from "@/brand/customer-brand";
import { fantasyAssets } from "@/brand/fantasy-assets";
import { publicOrigin, publicSearchEnabled } from "@/server/public-search";
import { environmentPresentation } from "@/server/presentation";
import { phoneDeliveryReady } from "@/core/public-phone";
import { rarityRule } from "@/core/card-rarity";
import { CollectibleFace } from "@/components/collectible-face";
import { AppAuthShell } from "@/components/app-auth-shell";
import { AppIcon } from "@/components/app-icon";
import Link from "next/link";
import "../guides.css";

type Props = { params: Promise<{ sport: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { sport } = await params;
  if (!isCustomerSport(sport)) return { robots: { index: false, follow: false } };
  const guide = sportGuides[sport];
  const title = guide.title + " | " + productTitle;
  const url = publicOrigin + "/sports/" + sport;
  const index = await publicSearchEnabled();
  const description = guide.description;
  const images = [{ url: publicOrigin + fantasyAssets.social, alt: productTitle + " fantasy player cards" }];
  return {
    title: { absolute: title }, description, alternates: { canonical: url },
    robots: { index, follow: index },
    openGraph: { type: "website", siteName: productTitle, title, description, url, images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

export default async function Sport({ params }: Props) {
  const { sport } = await params;
  if (!isCustomerSport(sport)) {
    const item = sports.find(s => s.slug === sport);
    if (!item) notFound();
    return <AppAuthShell customer><h1>{item.title}</h1>
      <p>Fantasy gameplay for this sport is not available yet.</p>
      <p><Link prefetch={false} href={"/feed?sport=" + sport}>Community discussion</Link></p>
      <Link prefetch={false} href="/sports">All sports</Link></AppAuthShell>;
  }
  const g = sportGuides[sport], links = guideLinks(sport);
  const env = await environmentPresentation();
  const open = env.registrationAvailable && env.publicCustomer && env.commercialSurface &&
    process.env.DOCKED_COMMERCIAL_CHECKOUT === "true" && phoneDeliveryReady();
  const url = publicOrigin + "/sports/" + sport;
  const schema = {
    "@context": "https://schema.org", "@type": "WebPage", name: g.title, url,
    description: g.description, inLanguage: "en-AU",
    breadcrumb: { "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: productTitle, item: publicOrigin + "/" },
      { "@type": "ListItem", position: 2, name: "Sports", item: publicOrigin + "/sports" },
      { "@type": "ListItem", position: 3, name: g.name, item: url },
    ] },
  };
  return <article className="sport-guide">
    <script type="application/ld+json" nonce={(await headers()).get("x-docked-script-nonce") ?? undefined}
      dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }} />
    <nav><Link prefetch={false} href="/">{productTitle}</Link><Link prefetch={false} href="/sports">All sports</Link></nav>
    <header>
      <div>
        <span className="guide-kicker">{g.count} players · Fantasy guide</span>
        <h1>{g.title}</h1>
        <p>{g.intro}</p>
      </div>
      <figure>
        <CollectibleFace card={{ ...g.player, sport, tier: "ELITE", serial: 1, max_supply: rarityRule("ELITE").lifetimeCap ?? undefined }} />
        <figcaption>Example card</figcaption>
      </figure>
      <div className="guide-start">
        {open ? <Link prefetch={false} className="guide-primary" href={links.signup}>Create account <AppIcon name="arrow" size={18}/></Link> : <span>Registration is currently closed.</span>}
        <Link prefetch={false} href={links.login}>Log in to play</Link>
      </div>
    </header>
    <section>
      <h2>Your {g.count}-player lineup</h2>
      <ul>{g.shape.map(group => <li key={group}>{group}</li>)}</ul>
      <p>{g.tip}</p>
    </section>
    <section>
      <h2>{g.play}</h2>
      <p>{g.example}</p>
      <h3>From packs to Play</h3>
      <ol>
        <li>Verify your email and Australian mobile. Eligible new Australian members aged 18+ get five free nine-card Core packs for {g.name}. Open them in Cards → Packs → My Packs. A separate three-card Core pack is free every 24 hours per sport.</li>
        <li>In Play, choose {g.name} and a competition. {sport === "nfl" ? "Use eligible Core cards in either format. There is no separate Core competition." : "Core uses only Core cards and has no salary cap."} Traditional has a ${g.cap} fantasy salary cap. All Star has no cap.</li>
        <li>Use Auto Fill to add eligible players to open spots or pick them yourself. Check your saved lineup and the entry deadline for any open round.</li>
      </ol>
      <Link prefetch={false} href={links.rules}>How to play {g.name} →</Link>
    </section>
    <section>
      <h2>Common questions</h2>
      <details><summary>How do I check entry and prizes?</summary><p>Open Play and check the round, lockout and entry status for your format. A saved practice team is not a prize entry. Check Prizes for current rewards and eligibility.</p></details>
      <details><summary>{g.question}</summary><p>{g.answer}</p></details>
      <details><summary>Do I need to pay the salary cap?</summary><p>No. The cap is a team selection limit. It doesn’t deduct credits. You can build a team with eligible free Core cards.</p></details>
      <details><summary>Can I use cards from another sport?</summary><p>Only {g.name} cards can play in this lineup. Switch sports in My Cards to see your other collections.</p></details>
    </section>
    <nav aria-label="More fantasy guides">{customerSports.filter(id => id !== sport).map(id =>
      <Link key={id} prefetch={false} href={"/sports/" + id}>{sportGuides[id].name} →</Link>)}</nav>
  </article>;
}
