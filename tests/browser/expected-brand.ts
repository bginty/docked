// Keep the expected labels independent of the components under test.
const preview = process.env.NEXT_PUBLIC_DYNASTY_DECK_PREVIEW === "true";
export const expectDynastyDeck =
  preview || process.env.NEXT_PUBLIC_CUSTOMER_BRAND === "dynasty-deck";
export const expectedProductName = expectDynastyDeck ? "Dynasty Deck" : "Docked";
export const expectedCreditName = expectDynastyDeck ? "Dynasty Credits" : "Docked Credits";
export const expectedDownloadPrefix = expectDynastyDeck ? "dynasty-deck" : "docked";
export const expectedSupportMailto =
  preview || (expectDynastyDeck && process.env.NEXT_PUBLIC_DYNASTY_SUPPORT === "true")
    ? "mailto:support@dynastydeck.com"
    : "mailto:support@docked.com.au";
