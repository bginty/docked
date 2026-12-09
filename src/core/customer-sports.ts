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
  nfl: "American Football",
  afl: "Aussie Rules",
  nrl: "Rugby League",
} as const satisfies Record<CustomerSport, string>;

const previousNames: Record<CustomerSport, string> = {
  nfl: "Gridiron",
  afl: "Footy",
  nrl: "Rugby",
};
const sportIds = new Map<string, CustomerSport>();
for (const sport of customerSports) {
  for (const label of [sport, previousNames[sport], customerSportNames[sport]]) {
    sportIds.set(label.toLowerCase(), sport);
  }
}

// Match the complete current name before its former one-word prefix.
const labelPattern = [...sportIds.keys()].sort((a, b) => b.length - a.length).join("|");
const sportWord = new RegExp("\\b(?:" + labelPattern + ")\\b", "i");
const sportWords = new RegExp(sportWord.source, "gi");

export function sportDisplayName(value: string): string {
  const id = sportIds.get(value.trim().toLowerCase());
  return id ? customerSportNames[id] : value.toUpperCase();
}

/** Read current and historical catalogue labels without changing stored data. */
export function sportDisplayText(value: string): string {
  return value.replace(sportWords, sportDisplayName);
}

export function packSportId(name: string): CustomerSport | undefined {
  const match = name.replaceAll("_", " ").match(sportWord);
  return match ? sportIds.get(match[0].toLowerCase()) : undefined;
}
