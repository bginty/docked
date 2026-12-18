import { creditName, supportAddress, supportMailto } from "@/brand/customer-brand";
import Link from "next/link";
import { betaPolicyPacket } from "@/core/beta-policy-packet.mjs";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Restricted beta policies",
  robots: { index: false, follow: false },
};

export default function BetaPolicies() {
  const { packet: policies, friends } = betaPolicyPacket(process.env);
  return (
    <main className="page-shell">
      <h1>Restricted beta policies</h1>
      {friends ? (
        <p>
          Version {policies.version}. Free American Football friends beta: invitation-only for
          up to ten Australian adults. Scores are post-game; EPL is unavailable.
          The marketplace supports fixed-price sales for test {creditName}.
          Cash payments and withdrawals are disabled.
        </p>
      ) : (
        <p>
          Version {policies.version}. The owner approved these exact documents
          subject to their unresolved requirements. Historical draft labels are
          preserved in the approved text. Previous research and betting product
          references are historical; the current product is fantasy sports
          cards. External admission is still closed.
        </p>
      )}
      <p>
        Australia only, aged 18+, invitation-only and free. Beta cards and
        points have no monetary value.
      </p>
      <nav aria-label="Beta policy documents">
        <ul>
          {policies.documents.map((doc) => (
            <li key={doc.id}>
              <Link href={`#${doc.id}`}>{doc.title}</Link>
            </li>
          ))}
        </ul>
      </nav>
      {policies.documents.map((doc) => (
        <section id={doc.id} key={doc.id}>
          <h2>{doc.title}</h2>
          <p>Policy version: {policies.version}</p>
          <div
            style={{
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
              lineHeight: 1.65,
            }}
          >
            {doc.text}
          </div>
        </section>
      ))}
      <p>
        Support and privacy:{" "}
        <a href={supportMailto}>{supportAddress}</a>
      </p>
    </main>
  );
}
