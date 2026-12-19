import { productName, supportAddress, supportMailto } from "../../brand/customer-brand";
import Link from "next/link";
import { CopySupportAddress } from "@/components/copy-support-address";

export const metadata = { title: "Help & Support" };

export default function HelpPage() {
  return (
    <div className="page narrow member-help" data-customer-ui="">
      <Link href="/fantasy/profile">Back to profile</Link>
      <h1>Help and support</h1>
      <section className="app-panel">
        <h2>Quick answers</h2>
        <details><summary>Can’t log in or verify?</summary><p>Open <Link href="/app/login">Log in</Link> to resend your verification email or recover your password. Check junk mail and use the newest message. For mobile verification, check your Australian number and wait until you can request another code.</p></details>
        <details><summary>Missing a pack or a card?</summary><p>Choose the right sport in Cards. Check My Packs for unopened packs and History for confirmed results. Clear any collection filters. If you were charged, check your history before buying again.</p></details>
        <details><summary>How do I enter a competition?</summary><p>Choose a sport and format in Play. Check the round, entry status and deadline. See <Link href="/how-to-play">How to play</Link> for team selection and scoring.</p></details>
        <details><summary>Is my trade complete?</summary><p>Check Activity and Deals in Market. An offer is not a completed transfer. If the status is unclear, contact support before trying again.</p></details>
        <details><summary>Which funds can I withdraw?</summary><p>Store top-ups are for in-app spending only. See <Link href="/profile/withdrawals" prefetch={false}>Withdrawals</Link> for eligibility, identity and bank checks.</p></details>
      </section>
      <section className="app-panel">
        <h2>Contact support</h2>
        <p>Send your question to <a href={supportMailto}>{supportAddress}</a>.</p>
        <CopySupportAddress />
        <p>Never email passwords, verification codes, identity documents or full card or bank details.</p>
      </section>
      <section className="app-panel">
        <h2>Missing or delayed credits</h2>
        <p>If a purchase is pending, don’t pay again. In the app where you paid, use Check purchases if available. Check transaction history for missing or unfamiliar payments. Include the store, amount and approximate date when you contact support.</p>
        <Link href="/fantasy/test-wallet#credit-history">View transaction history</Link>
      </section>
      <section className="app-panel" id="refunds">
        <h2>Refund requests</h2>
        <p>Request help from {productName} or open the refund process for your store.</p>
        <div className="actions">
          <a className="pack-control primary" href="/refund-help">Email {productName} about a refund</a>
          <a href="https://support.google.com/googleplay/answer/15574897?hl=en-au">Google Play refunds</a>
          <a href="https://reportaproblem.apple.com/">App Store refunds</a>
        </div>
        <p><Link href="/refund-policy">Purchases and refunds policy</Link></p>
      </section>
    </div>
  );
}
