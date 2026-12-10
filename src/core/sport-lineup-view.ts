import type { SandboxState } from "./sport-sandbox";
import { sevenIssues, type SlotSelection } from "./nfl-seven";
import { eligibleInRound, isFreeCore } from "./free-core";

/** A suggestion for an open, free Australian round. Enter Team remains authoritative. */
export function previousAustralianPicks(
  state: SandboxState,
  target: SandboxState["competitions"][number],
) {
  const cfg = state.configurations[target.rules.lineup_version];
  if (!cfg || !state.public_play || !["afl", "nrl"].includes(target.sport))
    return [];
  const rounds = state.competitions
    .filter(
      (c) =>
        c.sport === target.sport &&
        c.season === target.season &&
        c.rules.mode === target.rules.mode &&
        c.round < target.round,
    )
    .sort((a, b) => b.round - a.round);
  const own = new Map(
    state.entries
      .filter((e) => e.user_id === state.user_id)
      .map((e) => [e.competition_id, e]),
  );
  const previous = rounds
    .map((c) => own.get(c.id))
    .find((e) => e !== undefined);
  const pool = state.cards.filter(
    (c) =>
      c.owner_id === state.user_id &&
      c.sport === target.sport &&
      eligibleInRound(c, target.id),
  );
  const picks: SlotSelection[] = [];
  for (const prior of previous?.snapshot ?? []) {
    // A free eligibility card may have a fresh ID for this round. Never substitute a different collectible.
    const card =
      pool.find((c) => c.id === prior.card_id) ??
      (isFreeCore(prior)
        ? pool.find(
            (c) =>
              isFreeCore(c) &&
              (c.canonical_player_id ?? c.player_id) ===
                (prior.canonical_player_id ?? prior.player_id) &&
              c.tier === prior.tier,
          )
        : undefined);
    if (!card) continue;
    const pick = { slot: prior.slot, card: card.id };
    if (
      !sevenIssues(target.rules.mode, [...picks, pick], pool, false, cfg).errors
        .length
    )
      picks.push(pick);
  }
  return picks;
}
/** Entry remains authoritative after lock; a newer private draft is editable beforehand. */
export function sandboxSelections(
  entry: SandboxState["entries"][number] | undefined,
  draft: SandboxState["drafts"][number] | undefined,
  locked: boolean,
): SlotSelection[] {
  if (
    !locked &&
    draft &&
    (!entry || Date.parse(draft.updated_at) > Date.parse(entry.updated_at))
  )
    return draft.selections;
  return (
    entry?.snapshot.map((c) => ({ slot: c.slot, card: c.card_id })) ??
    draft?.selections ??
    []
  );
}
