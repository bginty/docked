import Link from "next/link";
import { sportDisplayText } from "@/core/customer-sports";
import policies from "../../config/launch-policy-content.json";
import { ApplePurchaseNotice } from "./apple-purchase-notice";

const replacedAppleSections: Record<string, readonly string[]> = {
  privacy: ["Purchases"],
  "refund-policy": [
    "Current availability",
    "Credit packages and pack contents",
    "Requesting help or a refund",
    "Payment and refund safety",
  ],
};

export function ReleasePolicyPage({
  id,
  apple = false,
}: {
  id: string;
  apple?: boolean;
}) {
  const document = policies.documents.find((item) => item.id === id);
  if (!document) throw new Error("Unknown policy document");
  const privateOffers = process.env.DOCKED_MARKET_CONVERSATIONS === "true";
  const version =
    "version" in document && typeof document.version === "string"
      ? document.version
      : policies.version;
  const date =
    "date" in document && typeof document.date === "string"
      ? document.date
      : policies.date;
  return (
    <article
      className="page narrow release-policy"
      aria-labelledby="policy-title"
    >
      <p className="eyebrow">Docked policies</p>
      <h1 id="policy-title">{document.title}</h1>
      <p>{document.status}</p>
      <p>
        <small>
          Published {date} · Version {version}
          {id !== "retention" && " · Withdrawal information updated 5 December 2026"}
        </small>
      </p>
      <nav aria-label="Policy documents">
        <ul>
          {policies.documents.map((item) => (
            <li key={item.id}>
              <Link
                href={`/${item.id}${apple && (item.id === "privacy" || item.id === "refund-policy") ? "?store=apple" : ""}`}
                aria-current={item.id === id ? "page" : undefined}
              >
                {item.title}
              </Link>
            </li>
          ))}
          <li>
            <Link href="/account-deletion">Delete your account</Link>
          </li>
        </ul>
      </nav>
      {apple && (id === "privacy" || id === "refund-policy") && (
        <ApplePurchaseNotice document={id} />
      )}
      {document.sections
        .filter(
          (section) =>
            !apple || !replacedAppleSections[id]?.includes(section.title),
        )
        .map((section) => (
          <section key={section.title} id={id === "refund-policy" && section.title === "Credit packages and pack contents" ? "pack-prices" : undefined}>
            <h2>
              {privateOffers &&
              id === "commercial-policy" &&
              section.title === "Packs and marketplace"
                ? "Packs and public marketplace listings"
                : section.title}
            </h2>
            {section.text.split("\n\n").map((paragraph) => (
              <p key={paragraph}>{sportDisplayText(paragraph)}</p>
            ))}
          </section>
        ))}
      {(id === "commercial-policy" || id === "refund-policy") && (
        <section>
          <h2>Requesting a withdrawal</h2>
          <p>
            Once your identity and bank account are verified, you can request a withdrawal
            from eligible completed card sales and funded cash prizes. App Store and Google Play
            top-ups are for in-app spending only.
          </p>
          <p><Link href="/profile/withdrawals">View your withdrawable balance and requests</Link></p>
        </section>
      )}
      {id === "privacy" && (
        <section>
          <h2>Giveaway and promotional notifications</h2>
          <p>
            If you choose giveaway alerts, Docked records your choice on your
            account and uses your registered device or browser push token to
            send Docked giveaways and promotional offers. Apple, Google or your
            browser’s push service delivers the notification. You can withdraw
            this permission at any time in{" "}
            <Link href="/fantasy/social?settings=alerts">
              Locker Room preferences
            </Link>
            .
          </p>
        </section>
      )}
      {privateOffers && id === "commercial-policy" && (
        <section>
          <h2>Private prices and swap discussions</h2>
          <p>Marketplace supplement · 29 November 2026</p>
          <p>
            You can message the other member about a listed card. For a sale,
            the seller can confirm a lower price for that buyer alone. The buyer
            reviews the exact card and price in Docked Credits and confirms the
            purchase. Docked calculates the seller’s fee on the agreed price. At
            800 credits, a 5% fee leaves the seller 760 credits.
          </p>
          <p>
            The public asking price stays visible to other buyers. The card
            remains available until a purchase completes. A private price lasts
            up to 24 hours and ends sooner if the seller withdraws or replaces
            it, the listing changes, or the card sells. Messages alone do not
            transfer a card or credits.
          </p>
          <p>
            For a swap, propose the two specific copies. The other member must
            accept the proposal in Docked. Core cards are eligible only for
            swaps during an open trade period. Keep payments and trades inside
            Docked.
          </p>
        </section>
      )}
      {privateOffers && id === "privacy" && (
        <section>
          <h2>Private marketplace conversations</h2>
          <p>Marketplace supplement · 29 November 2026</p>
          <p>
            Docked stores messages and private price offers with the listing and
            the accounts of the two members. Each conversation is visible to its
            buyer and seller. Either can report a message or block the other
            member. Reporting sends the selected message to Docked’s moderation
            team for review. Keep contact and payment details out of messages.
          </p>
          <p>
            Completed purchases are recorded separately in transaction history.
            See the retention notice for financial records and support reports.
          </p>
        </section>
      )}
      {id === "privacy" && (
        <section>
          <h2>Withdrawal verification uploads</h2>
          <p>
            If you use the withdrawal verification form, Docked collects the
            account holder name, BSB, account number and images you submit to
            check identity and bank ownership. Use the signed-in form for
            documents. Support receives a case reference and a link requiring
            reviewer sign-in and two-factor authentication.
          </p>
          <p>
            Docked encrypts the working copies in its Australian database and
            logs reviewer access. Complete submissions stay available throughout
            review. Docked removes working images after a decision, or seven
            days after a member withdraws a submission. A documented dispute,
            fraud investigation or legal hold preserves the images while needed.
            Files selected in an unfinished form stay on the device until
            submitted. Backups expire under the retention notice. Docked keeps
            the document types, checks, decision and necessary verified payment
            details separately. Contact support@docked.com.au for access or
            correction.
          </p>
        </section>
      )}
      {apple && (
        <p>
          <Link href={`/${id}`}>
            Read the existing cross-platform policy, including Google Play
          </Link>
        </p>
      )}
      <p>{policies.operator}</p>
      <p>
        <a href="mailto:support@docked.com.au">support@docked.com.au</a>
      </p>
      <p>
        <Link href="/beta-policies">Previously accepted beta policies</Link>
      </p>
      {id === "privacy" && (
        <p>
          <a href="https://www.oaic.gov.au/privacy/privacy-complaints">
            OAIC privacy complaints
          </a>
        </p>
      )}
    </article>
  );
}
