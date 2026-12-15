import { creditName, productName, supportAddress, supportMailto } from "../brand/customer-brand";
import Link from "next/link";

export function ApplePurchaseNotice({
  document,
}: {
  document: "privacy" | "refund-policy";
}) {
  return (
    <section
      id="apple-purchase-notice"
      aria-labelledby="apple-purchase-notice-heading"
    >
      <h2 id="apple-purchase-notice-heading">
        {document === "privacy"
          ? `How ${productName} handles App Store purchases`
          : "App Store purchases and refunds"}
      </h2>
      {document === "privacy" ? (
        <>
          <p>
            Apple processes your payment. {productName} sends Apple an account token to
            match the verified transaction to your {productName} account. {productName} checks
            the transaction and product identifiers, storefront, price, currency
            and purchase or refund status.
          </p>
          <p>
            {productName} links this information to your account to deliver credits,
            prevent duplicate credits, reconcile refunds and investigate support
            requests. Authorised staff can review these records. The retention
            and account deletion provisions below apply to your {productName} purchase
            history.
          </p>
          <p>
            <a href="https://www.apple.com/au/legal/privacy/">
              Apple’s privacy policy
            </a>{" "}
            ·{" "}
            <Link href="/refund-policy?store=apple#apple-purchase-notice">
              App Store purchases and refunds
            </Link>
          </p>
        </>
      ) : (
        <>
          <p>
            To buy credits, you must be an eligible Australian member aged 18 or
            over with a verified email and Australian mobile. The iPhone wallet
            lists the available top-ups. Apple shows the Australian price,
            including GST, before you confirm. Each top-up is a one-time
            purchase of the number of {creditName} shown. The credits go to
            the {productName} account you used at checkout. A pack purchase spends its
            displayed credit price. Check its card count, rarity chances and
            guarantees before buying.
          </p>
          <h3>If your credits are missing</h3>
          <p>
            Reopen Wallet in the same {productName} account. If the credits are still
            missing, email{" "}
            <a href={supportMailto}>{supportAddress}</a>{" "}
            with your {productName} username, credit amount, approximate purchase time
            and Apple order reference. Wait for that purchase to be checked
            before buying again. Keep passwords, verification codes and payment
            card details private.
          </p>
          <h3>Requesting a refund</h3>
          <p>
            Sign in to Apple with the account used for the purchase, select{" "}
            <strong>Request a refund</strong> and choose the relevant purchase.
            {productName} support can help with missing or incorrect credits. Your
            rights and remedies under Australian Consumer Law apply.
          </p>
          <p>
            <a href="https://reportaproblem.apple.com/">
              Request a refund from Apple
            </a>{" "}
            ·{" "}
            <a href="https://support.apple.com/en-au/118223">
              Apple’s refund instructions
            </a>
          </p>
          <p>
            When Apple confirms a full refund, {productName} removes unspent credits
            from that purchase. If some have been spent, further spending may be
            restricted while support reviews the transaction. The original
            purchase and card allocation history are retained. A later change to
            Apple’s refund decision can require further review.
          </p>
          <p>
            <Link href="/privacy?store=apple#apple-purchase-notice">
              How {productName} handles App Store purchase data
            </Link>
          </p>
        </>
      )}
      <small>App Store purchase notice · AU 2026-11-24 v1</small>
    </section>
  );
}
