import type { CompetitionMode } from "./competition-display";
import type { SevenCard, SlotSelection } from "./nfl-seven";
import { fitsSlot } from "./nfl-seven";
import type { LineupConfiguration } from "./sport-configuration";

type Choice = SevenCard & { usedInMode?: unknown; kickoffLocked?: boolean };

// A position-only estimate, never an entry or a salary quote. Match the most
// restricted slots first and let a dual-position player move to cover a gap.
export function lineupGaps(cards: Choice[], picks: SlotSelection[], mode: CompetitionMode, config: LineupConfiguration) {
  const identity = (c: Choice) => c.canonical_player_id ?? c.player_id;
  const fixed = new Set(picks.map(p => p.card));
  const selected = new Set(cards.filter(c => fixed.has(c.id)).map(identity));
  const taken = new Set(picks.map(p => p.slot));
  const free = config.slots.filter(s => !taken.has(s.id))
    .sort((a,b) => a.positions.length - b.positions.length);
  const available = cards.filter(c => !c.listed && !c.usedInMode && !c.kickoffLocked &&
    c.status === "active" && (!c.sport || c.sport === config.sport) &&
    (mode !== "CORE_ONLY" || c.tier === "CORE") && !selected.has(identity(c)));
  const choices = free.map(slot => Array.from(new Set(available.filter(c => fitsSlot(c, slot.positions)).map(identity))));
  const assigned = new Map<string, number>();
  function fill(i: number, seen: Set<string>): boolean {
    for (const key of choices[i]) {
      if (seen.has(key)) continue;
      seen.add(key);
      const other = assigned.get(key);
      if (other === undefined || fill(other, seen)) {
        assigned.set(key, i);
        return true;
      }
    }
    return false;
  }
  const gaps = new Map<string, number>();
  free.forEach((slot, i) => {
    if (fill(i, new Set())) return;
    const label = slot.positions.length === 1 ? slot.positions[0] : "Flex";
    gaps.set(label, (gaps.get(label) ?? 0) + 1);
  });
  return { total: free.length - assigned.size, fit: assigned.size,
    summary: Array.from(gaps, ([pos,n]) => n + " " + pos).join(" · ") };
}
