"use client";
import { collectiblePresentation } from "@/core/card-presentation";
import { rarityStyle } from "@/core/rarity-theme";
import { cardStatisticsSeason } from "@/core/season-card-summary";
import { AppIcon } from "./app-icon";
import { PlayerJersey } from "./player-jersey";
import { RarityBadge } from "./rarity-badge";

import { AverageScoreFilter } from "./average-score-filter";
import {
  defaultPickerPreferences,
  pickerSorts,
  usePlayerPickerPreferences,
} from "./player-picker-preferences";
import { compareHighestAverage, matchesAverage, averageLabel } from "@/core/average-score";
import { useEffect, useMemo, useRef, useState } from "react";
import { competitionName, type CompetitionMode } from "@/core/competition-display";
import { rarities, rarityRule, type Rarity } from "@/core/card-rarity";
import { fitsSlot, salary, sevenIssues, type SevenCard, type SlotSelection } from "@/core/nfl-seven";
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
  remaining: number;
  onChange: (id?: string) => void;
  onClose: () => void;
};

const money = new Intl.NumberFormat("en-AU", {
  style: "currency",
  currency: "AUD",
  maximumFractionDigits: 0,
});
const pageSize = 8;

function playerPositions(card: TeamCard) {
  return card.eligible_positions?.join("/") || card.position;
}

function score(value: TeamCard["averageScore"]) {
  return value == null ? "—" : value.toLocaleString("en-AU", { maximumFractionDigits: 2 });
}

export function TeamCardPicker(props: Props) {
  const { cards, picks, position, configuration, mode, remaining, onChange, onClose } = props;
  const currentId = picks.find((pick) => pick.slot === position.id)?.card;
  const current = currentId ? cards.find((card) => card.id === currentId) : undefined;
  const [replacing, setReplacing] = useState(false);
  const preview = !!currentId && !replacing;
  const name = current?.name ?? "Unavailable card";
  const cost = current ? salary(current.tier, configuration) : 0;
  const title = preview ? name : "My Cards";
  const heading = useRef<HTMLSpanElement>(null);

  // Keep one modal and one history entry. Each step starts at the top even
  // when returning from the last row of a long collection.
  useEffect(() => {
    const dialog = heading.current?.closest("dialog");
    if (dialog) {
      dialog.scrollTop = 0;
      dialog.querySelector<HTMLButtonElement>("header button")?.focus({ preventScroll: true });
    }
  }, [preview]);

  function back() {
    if (replacing) {
      setReplacing(false);
      return false;
    }
    onClose();
  }

  return (
    <FantasySheet
      title={title}
      heading={
        <span ref={heading} className="picker-title">
          {preview && current && (
            <small>
              {[playerPositions(current), collectiblePresentation(current).location]
                .filter(Boolean)
                .join(" · ")}
            </small>
          )}
          {title}
          {!preview && (
            <small>
              {currentId ? `Replace ${current?.name ?? "player"}` : `Add player · ${position.id}`}
            </small>
          )}
        </span>
      }
      className={`team-picker ${preview ? "picker-preview" : "picker-choices"}`}
      backLabel={replacing ? "Back to current player" : undefined}
      historyEntry
      onClose={back}
    >
      {preview ? (
        <>
          <span className="picker-current-label">Current player</span>
          {current && (
            <div className="picker-profile">
              <div className="team-detail-card">
                <CollectibleFace
                  variant="detailed"
                  card={{
                    ...current,
                    max_supply: current.max_supply ?? rarityRule(current.tier).lifetimeCap ?? undefined,
                  }}
                />
              </div>
              <dl>
                <div>
                  <dt>{cardStatisticsSeason} avg</dt>
                  <dd>{score(current.averageScore)}</dd>
                </div>
                <div>
                  <dt>Position</dt>
                  <dd>{playerPositions(current)}</dd>
                </div>
                {mode === "SALARY_CAP" && (
                  <div>
                    <dt>Salary</dt>
                    <dd>{money.format(cost)}</dd>
                  </div>
                )}
              </dl>
            </div>
          )}
          <div className="picker-budget">
            {mode === "SALARY_CAP" ? (
              <>
                Remaining cap <strong>{money.format(remaining)}</strong>
                {current && <span className="picker-after">After release <strong>{money.format(remaining + cost)}</strong></span>}
              </>
            ) : (
              <strong>{competitionName(mode)} · No salary cap</strong>
            )}
          </div>
          <button className="picker-primary" type="button" onClick={() => setReplacing(true)}>
            <AppIcon name="swap" /> Replace player
          </button>
          <div className="picker-links">
            <button type="button" onClick={onClose}>
              Cancel
            </button>
            <button type="button" onClick={() => onChange()}>
              Remove from team
            </button>
          </div>
        </>
      ) : (
        <CardChoices {...props} currentId={currentId} budget={remaining + cost} />
      )}
    </FantasySheet>
  );
}

function CardChoices({
  cards,
  picks,
  position,
  configuration,
  mode,
  currentId,
  budget,
  onChange,
}: Omit<Props, "remaining" | "onClose"> & { currentId?: string; budget: number }) {
  const [{ sort, average, search, includeUnavailable, list, rarity }, update] =
    usePlayerPickerPreferences(configuration.sport);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [role, setRole] = useState("");
  const tier = mode === "CORE_ONLY" ? "" : rarity;
  const australian = configuration.sport === "afl" || configuration.sport === "nrl";
  const [page, setPage] = useState(0);
  const [highlight, setHighlight] = useState<string | null>(null);
  function changeFilter(changes: Parameters<typeof update>[0]) {
    update(changes);
    setPage(0);
    setHighlight(null);
  }
  const rows = useMemo(() => {
    const byId = new Map(cards.map((card) => [card.id, card]));
    const otherPicks = picks.filter((p) => p.slot !== position.id);
    const occupied = new Map<string, string>();
    for (const pick of otherPicks) {
      const card = byId.get(pick.card);
      if (card) {
        occupied.set(card.canonical_player_id ?? card.player_id, pick.slot);
      }
    }
    const rows = cards
      .filter(
        (card) => (mode !== "CORE_ONLY" || card.tier === "CORE") && fitsSlot(card, position.positions),
      )
      .map((card) => {
        const cost = salary(card.tier, configuration);
        const used = occupied.get(card.canonical_player_id ?? card.player_id);
        const reasons: string[] = [];
        if (card.kickoffLocked) reasons.push("Kickoff locked");
        if (card.usedInMode) reasons.push("In " + competitionName(card.usedInMode));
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
      if (australian && !!a.reasons.length !== !!b.reasons.length) return a.reasons.length ? 1 : -1;
      let order = 0;
      if (sort === "average") order = compareHighestAverage(a.card.averageScore, b.card.averageScore);
      if (sort === "salary") order = a.cost - b.cost;
      if (sort === "multiplier") order = b.rule.multiplierTenths - a.rule.multiplierTenths;
      if (sort === "rarity")
        order = rarities.indexOf(b.card.tier as Rarity) - rarities.indexOf(a.card.tier as Rarity);
      return (
        order ||
        a.card.name.localeCompare(b.card.name, "en-AU") ||
        a.card.serial - b.card.serial ||
        a.card.id.localeCompare(b.card.id)
      );
    });
    return rows;
  }, [cards, picks, position, configuration, mode, sort, australian, budget, currentId]);
  const needle = search.trim().toLocaleLowerCase("en-AU");
  const matching = rows.filter(
    ({ card }) =>
      matchesAverage(card.averageScore, average) &&
      (!tier || tier === card.tier) &&
      (!role || fitsSlot(card, [role])) &&
      (!needle || card.name.toLocaleLowerCase("en-AU").includes(needle)),
  );
  const eligible = matching.filter(({ reasons }) => !reasons.length);
  const chosen = eligible.find(({ card }) => card.id === highlight);
  const explain = !!currentId && !eligible.length;
  const hiddenByFilters = explain && rows.some(({ reasons }) => !reasons.length);
  const filtered = currentId && !includeUnavailable && !explain ? eligible : matching;
  const pages = Math.ceil(filtered.length / pageSize);
  const visible = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const advanced = !!tier || average !== "any" || (!!currentId && includeUnavailable);
  const hasFilters = advanced || search || role || sort !== defaultPickerPreferences.sort;

  function resetFilters() {
    setRole("");
    changeFilter({
      ...defaultPickerPreferences,
      sort: hiddenByFilters ? sort : defaultPickerPreferences.sort,
      list,
    });
  }

  return (
    <>
      <div className="picker-budget">
        {mode === "SALARY_CAP" ? (
          <>
            Available cap <strong>{money.format(budget)}</strong>
          </>
        ) : (
          <strong>{competitionName(mode)} · No salary cap</strong>
        )}
      </div>
      <div className="picker-tools">
        <label className="picker-search">
          <AppIcon name="search" size={19} />
          <input
            type="search"
            aria-label="Find player"
            placeholder="Search players"
            value={search}
            onChange={(event) => changeFilter({ search: event.target.value })}
          />
        </label>
        <button
          type="button"
          className="picker-filter-button"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          <AppIcon name="settings" size={18} /> Filters{advanced && <span aria-label="active">•</span>}
        </button>
      </div>
      <div className="picker-order">
        {position.positions.length > 1 ? (
          <select
            aria-label="Position"
            value={role}
            onChange={(event) => {
              setRole(event.target.value);
              setHighlight(null);
              setPage(0);
            }}
          >
            <option value="">{position.id}</option>
            {position.positions.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        ) : (
          <span>{position.positions[0]}</span>
        )}
        <select
          aria-label="Sort"
          value={sort}
          onChange={(event) => changeFilter({ sort: event.target.value as keyof typeof pickerSorts })}
        >
          {Object.entries(pickerSorts).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-label={list ? "Card grid" : "Card list"}
          onClick={() => update({ list: !list })}
        >
          <AppIcon name={list ? "grid" : "list"} size={19} />
        </button>
      </div>
      {filtersOpen && (
        <div className="picker-filters">
          {mode !== "CORE_ONLY" && (
            <label>
              Rarity
              <select value={tier} onChange={(event) => changeFilter({ rarity: event.target.value })}>
                <option value="">Any rarity</option>
                {rarities.map((r) => (
                  <option key={r} value={r}>
                    {rarityRule(r).label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <AverageScoreFilter
            value={average}
            onChange={(value) =>
              changeFilter({ average: value, ...(value !== "any" ? { sort: "average" } : {}) })
            }
          />
          {currentId && (
            <label className="picker-unavailable">
              <input
                type="checkbox"
                checked={includeUnavailable}
                onChange={(event) => changeFilter({ includeUnavailable: event.target.checked })}
              />
              Show unavailable cards
            </label>
          )}
        </div>
      )}
      <div className="picker-results">
        <span aria-live="polite">
          {filtered.length === eligible.length ? "Eligible cards" : "My cards"} ({filtered.length})
        </span>
        {hasFilters && !hiddenByFilters && (
          <button type="button" onClick={resetFilters}>
            Reset filters
          </button>
        )}
      </div>
      {hiddenByFilters ? (
        <button type="button" onClick={resetFilters}>
          Show all eligible replacements
        </button>
      ) : !matching.length && hasFilters ? (
        <p role="status">No matches. Reset filters to see your cards.</p>
      ) : explain ? (
        <p role="status">
          {!rows.some(({ card }) => card.id !== currentId)
            ? "You have no spare card for this position. Check My Packs for unopened packs."
            : "No eligible replacements. Check the reasons on each card."}
        </p>
      ) : (
        !filtered.length && <p role="status">You have no cards for this position. Check My Packs for unopened packs.</p>
      )}
      <div className={list ? "team-picker-list" : "team-picker-grid"}>
        {visible.map(({ card, cost, reasons, rule }) => {
          const { location } = collectiblePresentation(card);
          const copy =
            card.tier !== "CORE" && card.serial ? "#" + String(card.serial).padStart(3, "0") : "";
          return (
            <button
              key={card.id}
              type="button"
              className="picker-card"
              disabled={!!reasons.length}
              aria-pressed={currentId ? undefined : card.id === highlight}
              aria-label={[
                card.name,
                playerPositions(card),
                rule.label,
                location,
                copy,
                averageLabel(card.averageScore),
                "salary " + money.format(cost),
                ...reasons,
                !reasons.length && currentId && mode === "SALARY_CAP" && money.format(budget - cost) + " remaining",
                !reasons.length && (currentId ? "Replace now" : highlight === card.id ? "Selected" : "Select"),
              ]
                .filter(Boolean)
                .join(", ")}
              onClick={() => (currentId ? onChange(card.id) : setHighlight(card.id))}
            >
              <span className="picker-uniform" style={rarityStyle(card.tier)}>
                <PlayerJersey card={card} />
                <RarityBadge tier={card.tier} compact />
              </span>
              <span className="picker-identity">
                <strong>{card.name}</strong>
                <small>{[location, copy].filter(Boolean).join(" · ")}</small>
              </span>
              <span className="picker-stats">
                <span>
                  <small>Avg</small>
                  {score(card.averageScore)}
                </span>
                <span>
                  <small>Salary</small>
                  {money.format(cost)}
                </span>
              </span>
              {reasons.length ? (
                <small className="picker-blocked">{reasons.join(" · ")}</small>
              ) : (
                <span className="picker-decision">
                  {currentId && mode === "SALARY_CAP" && <small>{money.format(budget - cost)} left</small>}
                  <span className="picker-select">{currentId ? "Replace now" : highlight === card.id ? "Selected" : "Select"}</span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      {pages > 1 && (
        <div className="picker-controls">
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
        </div>
      )}
      {!currentId && (
        <div className="picker-confirm">
          <div aria-live="polite">
            {chosen && (
              <strong>
                {chosen.card.name}
                {mode === "SALARY_CAP" &&
                  " · " + money.format(budget - chosen.cost) + " cap after selection"}
              </strong>
            )}
          </div>
          <button
            type="button"
            className="picker-primary"
            disabled={!chosen}
            onClick={() => {
              if (chosen) onChange(chosen.card.id);
            }}
          >
            Add to team
          </button>
        </div>
      )}
    </>
  );
}
