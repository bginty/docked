import { dynastyOperator, operatorDetails } from "@/brand/operator";
import { productName, productUpper, supportAddress, supportMailto } from "../../brand/customer-brand";
import Link from "next/link";
import { referralPackSizes, referralPeriod, referralWheelSlots } from "@/core/referral-rewards";
import { friendPacksOpen, publicReferralCampaign } from "@/server/public-referral-status";

export const dynamic = "force-dynamic";
export const metadata = { title: "Free pack rewards" };

export default async function FreeRewards() {
  const [campaign, friendsOpen] = await Promise.all([publicReferralCampaign(), friendPacksOpen()]);
  if (friendsOpen) return <article className="page narrow">
    <h1>Refer a friend</h1>
    <p>Share your code or invite link from Profile. When an eligible new customer signs up and verifies their email and Australian mobile, they receive one unopened Standard 9-card pack in My Packs. A referring customer also earns one pack. For an invitation from a {productUpper} owner, only the new customer earns a pack.</p>
    <p>Your friend chooses the sport at signup. Each pack uses the normal Standard player pool and rarity chances. Delivery is automatic and usually takes a few minutes.</p>
    <p>If your friend asks for an email invitation, you can send one from Profile. Their invitation link lasts 30 days and works with the email address that received it. The email includes a link to stop future referral invitations.</p>
    <p>Open to eligible customers aged 18 or older in NSW, Victoria, Queensland and Tasmania. Approved owners may invite customers. Staff cannot earn rewards. Restricted accounts and self-referrals are ineligible. Each new account and verified mobile can qualify once. No purchase is required.</p>
    <p>We link the two accounts and use a protected fingerprint of the verified mobile to prevent repeat awards. Your friend’s contact details stay private.</p>
    <p><Link href="/profile/referrals">Find my referral code</Link> · <Link href="/rewards/round-one-2027">Earlier Round 1 promotion</Link></p>
    <p>{dynastyOperator ? operatorDetails : "Ginty United Investments Pty Ltd · ABN 78 606 187 106"}. Apple has no involvement. <a href={supportMailto}>Contact {productName} support</a></p>
  </article>;
  return (
    <article className="page narrow">
      <h1>Free pack rewards</h1>
      <h2>Referral Standard packs</h2>
      <p><strong>{campaign?.open ? "The referral promotion is open." : "The referral promotion is closed to new entries."}</strong></p>
      {campaign && <p>Both members must be adults in {campaign.states.join(", ")}. The campaign runs from {referralPeriod(campaign)} and closes early when {productName} records {campaign.limit.toLocaleString("en-AU")} eligible referrals. A signup alone does not reserve a place. <Link href={campaign.rulesPath}>Read the dated promotion rules</Link>.</p>}
      <p>When referrals are open, an eligible adult member can share their code from Profile. A friend enters the code when creating a new {productName} account and verifies their email and Australian mobile. One eligible new signup earns the referrer one free spin. Each verified mobile number can qualify once. No purchase or credit deposit is required.</p>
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
      <p>Each spin is independent. {productName} records its outcome when the referral qualifies. The free Standard pack uses the same player pool, rarity chances and supply limits as a Standard pack of that size in the shop. Retrying retrieves the original result.</p>
      <p>For the Round 1 promotion, {productName} emails the winner and delivers the unopened pack to My Packs in the referrer’s preferred sport. <Link href="/rewards/round-one-2027">Round 1 rules and dates</Link>.</p>
      <p>Earned rewards survive ordinary closing. These rewards carry no cash alternative. Existing account eligibility, recovery holds and Marketplace rules apply.</p>
      <h2>Referral privacy</h2>
      <p>Using a referral code is optional. {productName} links the new account to the referring account and stores a keyed fingerprint of the verified mobile number to prevent repeat claims. The referrer sees their spin and pack result. Their rewards screen does not show their friend’s phone number or email address. {productName} retains reward and card ownership records so it can resolve missing packs and duplicate claims.</p>
      <p>Ginty United Investments Pty Ltd · ABN 78 606 187 106 sponsors this promotion. Apple has no involvement in the promotion. {dynastyOperator && <>Current operator from 15 December 2026 — {operatorDetails}. </>} For help with a referral or pack, email <a href={supportMailto}>{supportAddress}</a>.</p>
      <nav aria-label="Reward policies"><Link href="/privacy">Privacy notice</Link> · <Link href="/refund-policy">Pack contents and purchases</Link></nav>
    </article>
  );
}
