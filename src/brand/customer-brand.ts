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
export const productNameplate = dynastyDeckBrand
  ? "/brand/dynasty-deck/nameplate.svg"
  : undefined;
