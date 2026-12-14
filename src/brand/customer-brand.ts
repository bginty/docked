/**
 * Presentation only. Keep hostnames, sender addresses, native IDs, store
 * products, consent records and the registered operator independent of this.
 * A preview build must opt in explicitly. Never select a brand from a URL.
 */
export const dynastyDeckPreview =
  process.env.NEXT_PUBLIC_DYNASTY_DECK_PREVIEW === "true";

export const productName = dynastyDeckPreview ? "Dynasty Deck" : "Docked";
export const productTitle = dynastyDeckPreview ? productName : "Docked Fantasy";
export const productUpper = dynastyDeckPreview ? "DYNASTY DECK" : "DOCKED";
export const productNameplate = dynastyDeckPreview
  ? "/brand/dynasty-deck/nameplate.svg"
  : undefined;
