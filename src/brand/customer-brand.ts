import domains from "../../config/dynasty-deck-domains.json";

/**
 * Presentation only. Keep hostnames, sender addresses, native IDs, store
 * products, consent records and the registered operator independent of this.
 * A preview build must opt in explicitly. Never select a brand from a URL.
 */
export const dynastyDeckPreview =
  process.env.NEXT_PUBLIC_DYNASTY_DECK_PREVIEW === "true";

// The confirmed brand can be built on the legacy host independently of DNS.
// Preview still forces noindex, even when both settings are present.
export const dynastyDeckBrand =
  dynastyDeckPreview ||
  process.env.NEXT_PUBLIC_CUSTOMER_BRAND === "dynasty-deck";

export const productName = dynastyDeckBrand ? "Dynasty Deck" : "Docked";
export const productTitle = dynastyDeckBrand ? productName : "Docked Fantasy";
export const productUpper = dynastyDeckBrand ? "DYNASTY DECK" : "DOCKED";
export const downloadPrefix = dynastyDeckBrand ? "dynasty-deck" : "docked";
export const productNameplate = dynastyDeckBrand
  ? "/brand/dynasty-deck/nameplate.svg"
  : undefined;

// Only display labels change. Existing receipts and platform product IDs stay intact.
export const creditName = dynastyDeckBrand ? "Dynasty Credits" : "Docked Credits";
export const profileCreditName = dynastyDeckBrand ? creditName : "DOCKED Credits";

/** Format versioned first-party labels only. Never use on member-authored text. */
export function brandLabel(label: string) {
  if (!dynastyDeckBrand) return label;
  return label.replace(/\bDocked Credits\b/gi, creditName)
    .replace(/\bDOCKED\b/g, productUpper).replace(/\bDocked\b/g, productName);
}

// The help mailbox can go live separately from the brand and the email sender.
export const supportAddress =
  dynastyDeckBrand &&
  (dynastyDeckPreview || process.env.NEXT_PUBLIC_DYNASTY_SUPPORT === "true")
    ? "support@dynastydeck.com"
    : "support@docked.com.au";
export const supportMailto = "mailto:" + supportAddress;

// Never print an unverified host, staging URL or query string on a shared card.
export function cardShareDomain(hostname: string) {
  return dynastyDeckPreview || (dynastyDeckBrand && hostname === domains.primary)
    ? domains.primary
    : "docked.com.au";
}
