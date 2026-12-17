"use client";
import { sportDisplayName } from "@/core/customer-sports";

import { AverageScoreFilter } from "./average-score-filter";
import { defaultPickerPreferences, pickerSorts, usePlayerPickerPreferences } from "./player-picker-preferences";
import {
  compareHighestAverage,
  matchesAverage,
  averageLabel,
} from "@/core/average-score";
import { useMemo, useState } from "react";
import { competitionName, type CompetitionMode } from "@/core/competition-display";
import { rarities, rarityRule, type Rarity } from "@/core/card-rarity";
import {
  fitsSlot,
  salary,
  sevenIssues,
  type SevenCard,
  type SlotSelection,
} from "@/core/nfl-seven";
import type { LineupConfiguration } from "@/core/sport-configuration";
import { CollectibleFace, type CollectibleIdentity } from "./collectible-face";
import { FantasySheet } from "./fantasy-sheet";

export type TeamCard = SevenCard &
  CollectibleIdentity & {
    serial: number;
    averageScore?: number | null;
    usedInMode?: CompetitionMode | null;
    kickoff?: string;
    kickoffLocked?: boolean;
  };
type Props = {
  cards: TeamCard[];
  picks: SlotSelection[];
  position: LineupConfiguration["slots"][number];
  configuration: LineupConfiguration;
  mode: CompetitionMode;
  onChange: (id?: string) => void;
  onClose: () => void;
};

const money = new Intl.NumberFormat("en-AU", {
  style: "currency",
  currency: "AUD",
  maximumFractionDigits: 0,
});
const pageSize = 8;

export function TeamCardPicker({
  cards,
  picks,
  position,
  configuration,
  mode,
  onChange,
  onClose,
}: Props) {
  const [{ sort, average, search, includeUnavailable, list }, update] = usePlayerPickerPreferences(configuration.sport);
  const australian = configuration.sport === "afl" || configuration.sport === "nrl";
  const [page, setPage] = useState(0);
  const [highlight, setHighlight] = useState<string | null>(null);
  function changeFilter(changes: Parameters<typeof update>[0]) {
    update(changes);
    setPage(0);
    setHighlight(null);
  }
  const { rows, current, currentId, budget } = useMemo(() => {
    const byId = new Map(cards.map((card) => [card.id, card]));
    const currentId = picks.find((p) => p.slot === position.id)?.card;
    const current = currentId ? byId.get(currentId) : undefined;
    const otherPicks = picks.filter((p) => p.slot !== position.id);
    const occupied = new Map<string, string>();
    const otherCards: TeamCard[] = [];
    for (const pick of otherPicks) {
      const card = byId.get(pick.card);
      if (card) {
        occupied.set(card.canonical_player_id ?? card.player_id, pick.slot);
        otherCards.push(card);
      }
    }
    // Other slots may need repairs after a position update. They contribute to
    // the budget, but only the full-team save should enforce their validity.
    const { remaining: budget } = sevenIssues(
      mode,
      otherPicks,
      otherCards,
      false,
      configuration,
    );
    const rows = cards
      .filter(
        (card) =>
          (mode !== "CORE_ONLY" || card.tier === "CORE") &&
          fitsSlot(card, position.positions),
      )
      .map((card) => {
        const cost = salary(card.tier, configuration);
        const used = occupied.get(card.canonical_player_id ?? card.player_id);
        const reasons: string[] = [];
        if (card.kickoffLocked) reasons.push("Kickoff locked");
        if (card.usedInMode)
          reasons.push(
            "In " +
              competitionName(card.usedInMode),
          );
        if (card.id === currentId) reasons.push("In this position");
        if (used) reasons.push("In lineup · " + used);
        if (mode === "SALARY_CAP" && cost > budget)
          reasons.push("Over cap by " + money.format(cost - budget));
        if (!reasons.length) {
          const candidate = sevenIssues(
            mode,
            [{ slot: position.id, card: card.id }],
            [card],
            false,
            configuration,
          );
          reasons.push(...candidate.errors);
        }
        return { card, cost, reasons, rule: rarityRule(card.tier) };
      });
    rows.sort((a, b) => {
      // Keep usable Australian cards on the first page, even with unavailable
      // copies visible. Respect the chosen sort within each group.
      if (australian && !!a.reasons.length !== !!b.reasons.length)
        return a.reasons.length ? 1 : -1;
      let order = 0;
      if (sort === "average")
        order = compareHighestAverage(a.card.averageScore, b.card.averageScore);
      if (sort === "salary") order = a.cost - b.cost;
      if (sort === "multiplier")
        order = b.rule.multiplierTenths - a.rule.multiplierTenths;
      if (sort === "rarity")
        order =
          rarities.indexOf(b.card.tier as Rarity) -
          rarities.indexOf(a.card.tier as Rarity);
      return (
        order ||
        a.card.name.localeCompare(b.card.name, "en-AU") ||
        a.card.serial - b.card.serial ||
        a.card.id.localeCompare(b.card.id)
      );
    });
    return { rows, current, currentId, budget };
  }, [cards, picks, position, configuration, mode, sort, australian]);
  const needle = search.trim().toLocaleLowerCase("en-AU");
  const matching = rows.filter(({ card }) =>
    matchesAverage(card.averageScore, average) &&
    card.name.toLocaleLowerCase("en-AU").includes(needle),
  );
  const eligible = matching.filter(({ reasons }) => !reasons.length);
  const chosen = eligible.find(({ card }) => card.id === highlight);
  // An occupied slot should never present an empty collection simply because
  // all matching copies are in use. Keep blocked cards disabled and explain why.
  const explain = australian && !!currentId && !eligible.length;
  const hiddenByFilters = explain && rows.some(({ reasons }) => !reasons.length);
  const filtered = currentId && !includeUnavailable && !explain ? eligible : matching;
  const pages = Math.ceil(filtered.length / pageSize);
  const visible = filtered.slice(page * pageSize, (page + 1) * pageSize);

  return (
    <FantasySheet
      title={currentId ? `Replace ${current?.name ?? "player"}` : "Select player"}
      className="team-picker"
      historyEntry
      onClose={onClose}
    >
      <p className="picker-position">
        {sportDisplayName(configuration.sport)} · {position.id} ·{" "}
        {position.positions.join(" / ")}
      </p>
      <div className="picker-budget">
        {mode !== "SALARY_CAP" ? (
          <strong>{competitionName(mode)} · No salary cap</strong>
        ) : (
          <>
            <span>
              Remaining cap{" "}
              <strong>
                {money.format(
                  budget - (current ? salary(current.tier, configuration) : 0),
                )}
              </strong>
            </span>
            {current && (
              <span>
                Available for replacement{" "}
                <strong>{money.format(budget)}</strong>
              </span>
            )}
          </>
        )}
      </div>
      {currentId && (
        <details className="picker-current">
          <summary>
            {current?.name ?? "Unavailable card"} · Current player
          </summary>
          {current && (
            <div className="team-detail-card">
              <CollectibleFace
                variant="detailed"
                card={{
                  ...current,
                  max_supply:
                    current.max_supply ??
                    rarityRule(current.tier).lifetimeCap ??
                    undefined,
                }}
              />
            </div>
          )}
          <button type="button" onClick={() => onChange()}>
            Remove from team
          </button>
        </details>
      )}
      <div className="picker-tools">
        <strong>My cards ({australian ? matching.length : filtered.length})</strong>
        <label>Find player <input type="search" value={search} onChange={e => changeFilter({ search: e.target.value })} /></label>
        {currentId && !explain && <label><input type="checkbox" checked={includeUnavailable} onChange={e => changeFilter({ includeUnavailable: e.target.checked })} /> Show unavailable cards</label>}
        <AverageScoreFilter
          value={average}
          onChange={(value) => {
            changeFilter({ average: value, ...(value !== "any" ? { sort: "average" } : {}) });
          }}
        />
        <label>
          Sort{" "}
          <select
            value={sort}
            onChange={(e) => {
              changeFilter({ sort: e.target.value as keyof typeof pickerSorts });
            }}
          >
            {Object.entries(pickerSorts).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {hiddenByFilters ? (
        <button type="button" onClick={() => changeFilter({ search: "", average: "any" })}>
          Show all eligible replacements
        </button>
      ) : (search || average !== "any" || sort !== "multiplier" || includeUnavailable) && (
        <button type="button" onClick={() => changeFilter({ ...defaultPickerPreferences, list })}>Reset filters</button>
      )}
      {explain ? (
        <p role="status">
          {hiddenByFilters
            ? "Your filters hide available replacements."
            : !rows.some(({ card }) => card.id !== currentId)
              ? "No spare cards for this position."
              : "No eligible replacements. Check the reasons on each card."}
        </p>
      ) : filtered.length === 0 && (
        <p>
          {matching.length ? "No eligible replacements. Turn on “Show unavailable cards” to see why."
            : search || average !== "any" ? "No cards match these filters." : "You have no cards for this position."}
        </p>
      )}
      <div className={list ? "team-picker-list" : "team-picker-grid"}>
        {visible.map(({ card, cost, reasons, rule }) => (
          <button
            key={card.id}
            type="button"
            className="picker-card"
            disabled={!!reasons.length}
            aria-pressed={currentId ? undefined : card.id === highlight}
            aria-label={[
              card.name,
              card.eligible_positions?.join(" or ") ?? card.position,
              rule.label,
              "salary " + money.format(cost),
              ...reasons,
            ].join(", ")}
            onClick={() => currentId ? onChange(card.id) : setHighlight(card.id)}
          >
            <CollectibleFace
              variant="compact"
              card={{
                ...card,
                max_supply: card.max_supply ?? rule.lifetimeCap ?? undefined,
              }}
            />
            <span className="picker-card-info">
              {list && <strong>{card.name}</strong>}
              {currentId && !reasons.length && <strong>Use this card</strong>}
              <span>Salary {money.format(cost)}</span>
              <span>{averageLabel(card.averageScore)}</span>
              {reasons.map((reason) => (
                <small key={reason}>{reason}</small>
              ))}
            </span>
          </button>
        ))}
      </div>
      <div className="picker-controls">
        {pages > 1 && (
          <nav aria-label="Card pages">
            <button
              type="button"
              aria-label="Previous page"
              disabled={!page}
              onClick={() => {
                setPage(page - 1);
                setHighlight(null);
              }}
            >
              ‹
            </button>
            <span aria-live="polite">
              {page + 1} / {pages}
            </span>
            <button
              type="button"
              aria-label="Next page"
              disabled={page + 1 >= pages}
              onClick={() => {
                setPage(page + 1);
                setHighlight(null);
              }}
            >
              ›
            </button>
          </nav>
        )}
        {!!rows.length && (
          <button type="button" onClick={() => update({ list: !list })}>
            {list ? "Card grid" : "Card list"}
          </button>
        )}
      </div>
      {!currentId && <div className="picker-confirm">
        <div aria-live="polite">
          {chosen && (
            <strong>
              {chosen.card.name}
              {mode === "SALARY_CAP" &&
                " · " +
                  money.format(budget - chosen.cost) +
                  " cap after selection"}
            </strong>
          )}
        </div>
        <button
          type="button"
          disabled={!chosen}
          onClick={() => {
            if (chosen) onChange(chosen.card.id);
          }}
        >
          Add to Team
        </button>
      </div>}
    </FantasySheet>
  );
}
