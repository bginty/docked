import { priceSuggestionText } from "../core/market-conversation";
import { creditName, dynastyDeckBrand } from "./customer-brand";

// The server verifies generated price suggestions against the original text.
// Only translate that exact structured offer for display. Never rewrite chat.
export function displayOffer(body: string | null, price?: number | null) {
  if (
    !dynastyDeckBrand ||
    price == null ||
    body !== priceSuggestionText(price)
  ) {
    return body;
  }
  return body.replace("Docked Credits", creditName);
}
