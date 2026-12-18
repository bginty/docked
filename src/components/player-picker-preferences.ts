"use client";
import { useMemo, useSyncExternalStore } from "react";
import { averageFilters, type AverageFilter } from "@/core/average-score";
import { rarities } from "@/core/card-rarity";

export const pickerSorts = {
  multiplier: "Highest multiplier",
  average: "Highest average",
  salary: "Lowest salary",
  name: "Player name (A–Z)",
  rarity: "Rarest first",
};

type Preferences = {
  search: string;
  rarity: string;
  sort: keyof typeof pickerSorts;
  average: AverageFilter;
  includeUnavailable: boolean;
  list: boolean;
};
export const defaultPickerPreferences: Preferences = {
  search: "", rarity: "", sort: "average", average: "any", includeUnavailable: false, list: false,
};
const inMemory = new Map<string, string>();
const eventName = "docked:player-picker-preferences";
function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(eventName, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(eventName, notify);
  };
}
function read(key: string) {
  try { return localStorage.getItem(key) ?? inMemory.get(key) ?? ""; }
  catch { return inMemory.get(key) ?? ""; }
}
function decode(raw: string): Preferences {
  if (!raw) return defaultPickerPreferences;
  try {
    const p = JSON.parse(raw);
    return {
      search: typeof p.search === "string" ? p.search : "",
      rarity: rarities.includes(p.rarity) ? p.rarity : "",
      sort: Object.hasOwn(pickerSorts, p.sort) ? p.sort : defaultPickerPreferences.sort,
      average: averageFilters.includes(p.average) ? p.average : "any",
      includeUnavailable: p.includeUnavailable === true,
      list: p.list === true,
    };
  } catch { return defaultPickerPreferences; }
}
export function usePlayerPickerPreferences(sport: string) {
  const key = "docked:team-picker:v1:" + sport;
  const raw = useSyncExternalStore(subscribe, () => read(key), () => "");
  const preferences = useMemo(() => decode(raw), [raw]);
  function update(changes: Partial<Preferences>) {
    const next = JSON.stringify({ ...decode(read(key)), ...changes });
    inMemory.set(key, next);
    try { localStorage.setItem(key, next); } catch { /* Keep the choice for this visit. */ }
    window.dispatchEvent(new Event(eventName));
  }
  return [preferences, update] as const;
}
