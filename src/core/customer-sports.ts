/** Owner launch scope. Admission/rights/commerce gates remain additional checks.
 * Keeping a sport here does not approve public registration or real payments.
 * Hidden sports retain their database configuration for a separately reviewed activation. */
export const customerSports = ["nfl", "afl", "nrl"] as const;
export type CustomerSport = (typeof customerSports)[number];
export const hiddenCustomerSports = ["basketball"] as const;
export function isCustomerSport(value: unknown): value is CustomerSport {
  return customerSports.some((sport) => sport === value);
}
export function isHiddenCustomerSport(value: unknown) {
  return hiddenCustomerSports.some((sport) => sport === value);
}
export function assertCustomerSport(
  value: unknown,
): asserts value is CustomerSport {
  if (!isCustomerSport(value))
    throw Error("This sport is currently unavailable.");
}

export const customerSportNames = {
  nfl: "Gridiron",
  afl: "Footy",
  nrl: "Rugby",
} as const;

export function sportDisplayName(value: string): string {
  const id = value.toLowerCase();
  if (isCustomerSport(id)) return customerSportNames[id];
  return Object.values(customerSportNames).find(name => name.toLowerCase() === id) ?? value.toUpperCase();
}

/** Format Docked catalogue and competition labels saved before the sport rename. */
export function sportDisplayText(value: string): string {
  return value.replace(/\b(?:AFL|NFL|NRL)\b/g, sportDisplayName);
}

export function packSportId(name: string): CustomerSport | undefined {
  const words: string[] = name.toLowerCase().match(/[a-z]+/g) ?? [];
  return customerSports.find(id =>
    words.includes(id) || words.includes(customerSportNames[id].toLowerCase()),
  );
}
