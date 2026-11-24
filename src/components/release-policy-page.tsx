import Link from "next/link";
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
  const version =
    "version" in document && typeof document.version === "string"
      ? document.version
      : policies.version;
  const date =
    "date" in document && typeof document.date === "string"
      ? document.date
      : policies.date;
  return (
    <article className="page narrow" aria-labelledby="policy-title">
      <p className="eyebrow">Docked policies</p>
      <h1 id="policy-title">{document.title}</h1>
      <p>{document.status}</p>
      <p>
        <small>
          Published {date} · Version {version}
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
          <section key={section.title}>
            <h2>{section.title}</h2>
            {section.text.split("\n\n").map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </section>
        ))}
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
