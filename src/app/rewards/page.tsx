import Link from "next/link";
import { referralPackSizes, referralPeriod, referralWheelSlots } from "@/core/referral-rewards";
import { publicReferralCampaign } from "@/server/public-referral-status";

export const dynamic = "force-dynamic";
export const metadata = { title: "Free pack rewards" };

export default async function FreeRewards() {
  const campaign = await publicReferralCampaign();
  return (
    <article className="page narrow">
      <h1>Free pack rewards</h1>
      <h2>Referral Standard packs</h2>
      <p><strong>{campaign?.open ? "The referral promotion is open." : "The referral promotion is closed to new entries."}</strong></p>
      {campaign && <p>Both members must be adults in {campaign.states.join(", ")}. The campaign runs from {referralPeriod(campaign)} and closes early when Docked records {campaign.limit.toLocaleString("en-AU")} eligible referrals. A signup alone does not reserve a place. <Link href={campaign.rulesPath}>Read the dated promotion rules</Link>.</p>}
      <p>When referrals are open, an eligible adult member can share their code from Profile. A friend enters the code when creating a new Docked account and verifies their email and Australian mobile. One eligible new signup earns the referrer one free spin. Each verified mobile number can qualify once. No purchase or credit deposit is required.</p>
      <table>
        <caption>Prize for one qualifying spin</caption>
        <thead><tr><th scope="col">Standard pack</th><th scope="col">Chance</th></tr></thead>
        <tbody>
          {referralPackSizes.map(size => <tr key={size}>
            <td>{size} {size === 1 ? "card" : "cards"}</td>
            <td>{referralWheelSlots.filter(slot => slot === size).length} in {referralWheelSlots.length}</td>
          </tr>)}
        </tbody>
      </table>
      <p>Each spin is independent. Docked records its outcome when the referral qualifies. The free Standard pack uses the same player pool, rarity chances and supply limits as a Standard pack of that size in the shop. Retrying retrieves the original result.</p>
      <p>For the Round 1 promotion, Docked emails the winner and delivers the unopened pack to My Packs in the referrer’s preferred sport. <Link href="/rewards/round-one-2027">Round 1 rules and dates</Link>.</p>
      <p>Earned rewards survive ordinary closing. These rewards carry no cash alternative. Existing account eligibility, recovery holds and Marketplace rules apply.</p>
      <h2>Referral privacy</h2>
      <p>Using a referral code is optional. Docked links the new account to the referring account and stores a keyed fingerprint of the verified mobile number to prevent repeat claims. The referrer sees their spin and pack result. Their rewards screen does not show their friend’s phone number or email address. Docked retains reward and card ownership records so it can resolve missing packs and duplicate claims.</p>
      <p>Ginty United Investments Pty Ltd · ABN 78 606 187 106 sponsors this promotion. Apple has no involvement in the promotion. For help with a referral or pack, email <a href="mailto:support@docked.com.au">support@docked.com.au</a>.</p>
      <nav aria-label="Reward policies"><Link href="/privacy">Privacy notice</Link> · <Link href="/refund-policy">Pack contents and purchases</Link></nav>
    </article>
  );
}
