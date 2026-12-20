import "server-only";
import { z } from "zod";
import {
  customerSports,
  isCustomerSport,
  isHiddenCustomerSport,
  type CustomerSport,
} from "@/core/customer-sports";
import type {
  SportPreferences,
  SportPreferencePatch,
} from "@/core/sport-preferences";
import { favouriteLimit } from "@/core/sport-directory";

type Account = { id: string; user_metadata?: Record<string, unknown> };
const sport = z.enum(customerSports);
const unique = (ids: string[]) => new Set(ids).size === ids.length;
const list = z.array(sport).max(favouriteLimit).refine(unique);

export const preferencePatch = z
  .strictObject({
    accountId: z.uuid(),
    favourites: list.optional(),
    previousFavourites: list.nullable().optional(),
    selected: sport.optional(),
    recent: list.optional(),
  })
  .refine((v) => v.favourites !== undefined || !!v.selected)
  .refine(
    (v) =>
      (v.favourites === undefined) === (v.previousFavourites === undefined),
  )
  .refine((v) => !v.recent || (!!v.selected && v.recent[0] === v.selected));

// User-editable Auth metadata is presentation only. Validate every read and
// intersect with independently authorised sports, including after a revocation.
function stored(value: unknown) {
  if (!Array.isArray(value) || value.length > favouriteLimit) return null;
  const result = list.safeParse(value);
  return result.success ? result.data : null;
}

export function accountSportPreferences(
  user: Account,
  allowed: readonly string[],
): SportPreferences {
  const visible = (id: CustomerSport) =>
    isCustomerSport(id) && !isHiddenCustomerSport(id) && allowed.includes(id);
  const favourites = stored(user.user_metadata?.dd_sport_pins);
  const recent =
    stored(user.user_metadata?.dd_sport_recent)?.filter(visible) ?? [];
  return {
    accountId: user.id,
    favourites: favourites?.filter(visible) ?? null,
    selected: recent[0] ?? null,
    recent,
  };
}

// Distinct top-level metadata keys let a recent-selection write leave pins
// alone, even from another device. The first recent ID is the last selection.
export function preferenceChanges(
  user: Account,
  allowed: readonly string[],
  patch: SportPreferencePatch,
) {
  const current = accountSportPreferences(user, allowed);
  const updates: Record<string, CustomerSport[]> = {};
  const { favourites, previousFavourites, selected, recent } = patch;
  const submitted = [
    ...(favourites ?? []),
    ...(recent ?? []),
    ...(selected ? [selected] : []),
  ];
  if (
    user.id !== patch.accountId ||
    submitted.some((id) => isHiddenCustomerSport(id) || !allowed.includes(id))
  )
    return { status: 403 } as const;
  if (favourites && favourites.join() !== current.favourites?.join()) {
    // Optimistic guard for stale tabs and queued offline edits. Null means
    // uncustomised, which must stay distinct from deliberately unpinning all.
    if (previousFavourites?.join() !== current.favourites?.join())
      return { status: 409, current } as const;
    const pins = [...favourites];
    stored(user.user_metadata?.dd_sport_pins)?.forEach((id, index) => {
      if (!allowed.includes(id) || isHiddenCustomerSport(id))
        pins.splice(index, 0, id);
    });
    if (pins.length > favouriteLimit) return { status: 409, current } as const;
    updates.dd_sport_pins = pins;
  }
  if (selected) {
    const ordered =
      recent ??
      [selected, ...current.recent.filter((id) => id !== selected)].slice(
        0,
        favouriteLimit,
      );
    if (ordered.join() !== current.recent.join())
      updates.dd_sport_recent = ordered;
  }
  return { status: 200, current, updates } as const;
}
