import { productName, supportAddress, supportMailto } from "../../brand/customer-brand";
import Link from "next/link";
import { CopySupportAddress } from "@/components/copy-support-address";

export const metadata = { title: "Help & Support" };

export default function HelpPage() {
  return (
    <div className="page narrow member-help" data-customer-ui="">
      <Link href="/fantasy/profile">Back to profile</Link>
      <h1>Help &amp; Support</h1>
      <section className="app-panel">
        <h2>Contact Support</h2>
        <p>Send your question to <a href={supportMailto}>{supportAddress}</a>.</p>
        <CopySupportAddress />
      </section>
      <section className="app-panel">
        <h2>Payment and Purchase Issues</h2>
        <p>For missing credits or a purchase you don’t recognise, check your transaction history. Include the store, amount and approximate date when you contact support.</p>
        <Link href="/fantasy/test-wallet#credit-history">View transaction history</Link>
      </section>
      <section className="app-panel" id="refunds">
        <h2>Refund Requests</h2>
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
