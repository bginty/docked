import { dynastyOperator, operatorDetails } from "@/brand/operator";
import { productName, supportAddress, supportMailto } from "../../../brand/customer-brand";
import Link from "next/link";
import { publicReferralCampaign, roundOneOpening } from "@/server/public-referral-status";

export const dynamic = "force-dynamic";
export const metadata = { title: "Round 1 referral promotion rules" };
export default async function RoundOneRules() {
  const [campaign, opening] = await Promise.all([publicReferralCampaign(), roundOneOpening()]);
  const openingLabel = opening && new Intl.DateTimeFormat("en-AU", {dateStyle:"long",timeStyle:"short",timeZone:"Australia/Sydney"}).format(new Date(opening));
  const published = campaign?.version === "round-one-2027" ? campaign : null;
  return <article className="page narrow">
    <h1>Round 1 referral promotion</h1>
    <p><strong>{published?.open ? "Open to eligible referrals." : "Closed to new entries."}</strong></p>
    <p>{openingLabel ? "Opening time: " + openingLabel + " (Sydney time)." : "The opening time is currently unavailable."} Entries close at 11:59 pm on Sunday 21 March 2027, Sydney time, or when the 100th referral qualifies, whichever comes first.</p>
    <h2>Who can enter</h2>
    <p>Both members must be 18 or older and live in NSW, Victoria, Queensland or Tasmania. Entry is free. {productName} staff, restricted accounts and self-referrals are ineligible. Share your Profile invite only with people who want it. Your friend must use your code when creating their new account, accept the current terms and complete email and Australian mobile verification during the promotion. Each verified mobile can qualify once. A signup alone reserves no place.</p>
    <h2>What you can win</h2>
    <p>Each eligible referral earns its referrer one free Standard pack. {productName} draws the size electronically in Sydney when the referral qualifies. Entries qualify in the order {productName} records them. Each draw is independent.</p>
    <ul><li>One card — 5 chances in 9, retail value A$1.</li><li>Three cards — 3 chances in 9, retail value A$3.</li><li>Nine cards — 1 chance in 9, retail value A$7.</li></ul>
    <p>The total prize pool is up to 100 packs with a maximum combined retail value of A$700. Standard shop rarity odds and permanent supply limits apply. There is no cash alternative.</p>
    <h2>Getting your pack</h2>
    <p>{productName} places the unopened pack in My Packs in your referral sport and emails your verified account address. Your referral sport is the sport shown in Profile when your friend signs up with your code. You can open the pack whenever you like. The optional spin reveals your stored award. Earned prizes survive the ordinary close. Delivery or email failures are investigated against the original award.</p>
    <p>Winners are notified individually. There is no public winners list, elimination round, jackpot or redraw for an unopened pack. {productName} uses the account link and a protected mobile-number fingerprint to prevent duplicate awards. Your friend’s contact details are private.</p>
    <p>Promoted by Ginty United Investments Pty Ltd, ABN 78 606 187 106. For prize or delivery enquiries email <a href={supportMailto}>{supportAddress}</a>. {dynastyOperator && <>Current operator from 15 December 2026 — {operatorDetails}. </>}Apple is not a sponsor and has no involvement in the promotion.</p>
    <Link href="/privacy">Privacy notice</Link>
  </article>;
}
