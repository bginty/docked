import {
  customerSportNames,
  customerSports,
  isHiddenCustomerSport,
  type CustomerSport,
} from "./customer-sports";

export const favouriteLimit = 3;

export interface DirectorySport {
  id: CustomerSport;
  name: string;
  short: string;
  icon: CustomerSport;
  theme: CustomerSport;
  aliases: string[];
  order: number;
  available: boolean;
}

// The launch list is authoritative. Per-account permissions and feature flags
// are resolved by the same capabilities endpoints as the rest of the workspace.
const details = {
  nfl: { short: "NFL", aliases: ["gridiron", "american", "national football league"], order: 10 },
  afl: { short: "AFL", aliases: ["footy", "australian rules", "australian football"], order: 20 },
  nrl: { short: "NRL", aliases: ["rugby", "national rugby league"], order: 30 },
} satisfies Record<CustomerSport, Pick<DirectorySport, "short" | "aliases" | "order">>;

export const sportRegistry: DirectorySport[] = customerSports.map(id => ({
  id,
  name: customerSportNames[id],
  icon: id,
  theme: id,
  available: !isHiddenCustomerSport(id),
  ...details[id],
})).sort((a, b) => a.order - b.order);

export function permittedSports(allowed: unknown, publicCustomer: boolean) {
  return sportRegistry.filter(({ id, available }) => available &&
    ((!publicCustomer && id === "nfl") || (Array.isArray(allowed) && allowed.includes(id))));
}

export function matchesSport(sport: DirectorySport, query: string) {
  const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const term = normalise(query);
  return !query.trim() || (!!term && [sport.short, sport.name, ...sport.aliases]
    .some(label => normalise(label).includes(term)));
}

export function pinnedSports<T extends string>(eligible: T[], favourites: T[] | null) {
  return [...new Set(favourites ?? eligible)].filter(id => eligible.includes(id)).slice(0, favouriteLimit);
}

// Only the last shortcut yields to an unpinned selection. Its previous
// occupant remains in the directory and returns when a favourite is selected.
export function quickSports<T extends string>(eligible: T[], pinned: T[], recent: T[], active: string) {
  const slots = [...new Set([...pinned, ...recent, ...eligible])]
    .filter(id => eligible.includes(id)).slice(0, favouriteLimit);
  const current = eligible.find(id => id === active);
  if (current && !slots.includes(current)) slots[slots.length - 1] = current;
  return slots;
}

export function togglePin<T extends string>(pinned: T[], next: T, replace?: T) {
  if (pinned.includes(next)) return pinned.filter(id => id !== next);
  if (pinned.length < favouriteLimit) return [...pinned, next];
  if (!replace || !pinned.includes(replace)) return null;
  return pinned.map(id => id === replace ? next : id);
}
