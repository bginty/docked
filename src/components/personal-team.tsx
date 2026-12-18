"use client";
import { competitionName, type CompetitionMode } from "@/core/competition-display";
import { australianBoard, type AustralianSport } from "@/core/australian-rounds";
import type { StandingRound } from "@/core/standings";
import { useAustralianSelection } from "./australian-round-room";
import { RoundPicker, RoundSummary } from "./round-display";
import { TeamFormatSelector } from "./team-format-selector";
import { sportDisplayName } from "@/core/customer-sports";

import { useEffect, useMemo, useRef, useState } from "react";
import { FantasySheet } from "./fantasy-sheet";
import { PlayerJersey } from "./player-jersey";
import { collectiblePresentation } from "@/core/card-presentation";
import { rarityStyle } from "@/core/rarity-theme";
import { SevenField } from "./seven-field";
import { TeamCardPicker, type TeamCard } from "./team-card-picker";
import { displayedPoints, type BoardPlayer } from "@/core/gridiron-rounds";
import { rarityRule } from "@/core/card-rarity";
import type { PublicSport } from "@/core/public-customer";
import { boundedFetch } from "@/core/bounded-request";
import { autoSelect } from "@/core/lineup-auto-select";
import { lineupGaps } from "@/core/lineup-gaps";
import { packShopHref } from "@/core/pack-presentation";
import Link from "next/link";
import {
  fitsSlot,
  sevenIssues,
  type SlotSelection,
} from "@/core/nfl-seven";
import type { LineupConfiguration } from "@/core/sport-configuration";

type Draft = {
  cards: TeamCard[];
  configuration: LineupConfiguration;
  revision: number;
  edgeChange?: "flex" | "replace";
  selections: SlotSelection[];
  previousSelections?: SlotSelection[];
  rolling?: boolean;
  lockedSlots?: string[];
  serverTime?: string;
};

// A quickly reopened editor waits for its outgoing write before reading again.
// Only keep the completion signal here, never a member's lineup.
const pendingWrites = new Map<string, Promise<void>>();
function samePicks(a: SlotSelection[], b: SlotSelection[]) {
  return (
    a.length === b.length &&
    a.every((p) => b.some((q) => p.slot === q.slot && p.card === q.card))
  );
}

function AustralianTeam({ sport, rounds }: { sport: AustralianSport; rounds: StandingRound[] }) {
  const { mode, week, weeks, selectWeek, changeMode } = useAustralianSelection(sport, rounds);
  const board = australianBoard(sport, mode, week, rounds);
  const mine = board.roundRows.find(row => row.mine);
  const mineSeason = board.seasonRows.find(row => row.mine);
  return (
    <section className="gr-room team-builder au-room" aria-label={sportDisplayName(sport) + " team"}>
      <TeamFormatSelector mode={mode} onChange={changeMode} label="Lineup format" onCore={() => changeMode("CORE_ONLY")} />
      <h2 className="gr-title">My team</h2>
      <RoundPicker week={week} weeks={weeks} selectWeek={selectWeek} stateLabel={board.status} />
      {board.locked ? (
        <>
          <RoundSummary mine={mine} mineSeason={mineSeason} filled={mine?.selected ?? 0}
            capacity={board.current?.slots?.length ?? (sport === "afl" ? 22 : 13)} />
          <p>Round {week} is closed. {mine ? "See published round details on the leaderboard." : "You have no entry in this round."}</p>
          <Link href={"/fantasy/results?sport=" + sport}>Leaderboard</Link>
        </>
      ) : (
        <TeamEditor key={sport + mode} sport={sport} mode={mode}
          renderSummary={(filled, capacity) => (
            <>
              <RoundSummary mine={mine} mineSeason={mineSeason} filled={filled} capacity={capacity} />
              <p className="au-carry">Your saved team carries across upcoming rounds.</p>
            </>
          )} />
      )}
    </section>
  );
}

export function PersonalTeam({ sport, rounds = [] }: { sport: PublicSport; rounds?: StandingRound[] }) {
  if (sport !== "nfl") return <AustralianTeam sport={sport} rounds={rounds} />;
  return <DefaultTeam sport={sport} />;
}

function DefaultTeam({ sport }: { sport: PublicSport }) {
  const [mode, setMode] = useState<CompetitionMode>("SALARY_CAP");
  return (
    <section className="fantasy-panel team-builder" aria-label="Team builder">
      <TeamFormatSelector mode={mode} onChange={setMode} label="Lineup format" />
      <h2>My team</h2>
      <TeamEditor key={sport + mode} sport={sport} mode={mode} />
    </section>
  );
}

export function TeamEditor({
  sport,
  mode,
  week,
  initialSlot,
  roundPlayers,
  onInspect,
  onInitialSlotOpened,
  renderSummary,
}: {
  sport: PublicSport;
  mode: CompetitionMode;
  week?: number;
  initialSlot?: string;
  roundPlayers?: BoardPlayer[];
  onInspect?: (slot: string) => void;
  onInitialSlotOpened?: () => void;
  renderSummary?: (filled: number, capacity: number) => React.ReactNode;
}) {
  const url =
    "/api/personal-team?" +
    new URLSearchParams({
      sport,
      mode,
      ...(week === undefined ? {} : { week: String(week), view: "editor" }),
    });
  const [team, setTeam] = useState<Draft | null>(null);
  const [picks, setPicks] = useState<SlotSelection[]>([]);
  const [message, setMessage] = useState("");
  const [list, setList] = useState(false);
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const [retryPicks, setRetryPicks] = useState<SlotSelection[] | null>(null);
  const [needsReload, setNeedsReload] = useState(false);
  const [activeSlot, setActiveSlot] = useState<string | null>(
    initialSlot ?? null,
  );
  useEffect(() => {
    if (initialSlot) onInitialSlotOpened?.();
  }, [initialSlot, onInitialSlotOpened]);
  const [confirmClear, setConfirmClear] = useState(false);
  const [attempt, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        await pendingWrites.get(url);
        if (controller.signal.aborted) return;
        const response = await boundedFetch(url, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw Error();
        const data: Draft = await response.json();
        if (!controller.signal.aborted) {
          setTeam(data);
          setPicks(data.selections);
          setMessage("");
          setRetryPicks(null);
          setNeedsReload(false);
        }
      } catch {
        if (!controller.signal.aborted) setMessage("Your team could not load.");
      }
    })();
    return () => controller.abort();
  }, [url, attempt]);
  const refresh = () => {
    setMessage("");
    setTeam(null);
    reload((a) => a + 1);
  };
  const inventory = team?.cards;
  const rolling = team?.rolling;
  const serverTime = team?.serverTime;
  const cards = useMemo(() => {
    if (!inventory) return [];
    if (!rolling) return inventory;
    const asOf = Date.parse(serverTime ?? "");
    return inventory.map(card => card.kickoff
      ? { ...card, kickoffLocked: Date.parse(card.kickoff) <= asOf }
      : card);
  }, [inventory, rolling, serverTime]);
  const cardsById = useMemo(() => new Map(cards.map(card => [card.id, card])), [cards]);
  const guidance = useMemo(() => team && !team.lockedSlots?.length && picks.length < team.configuration.slots.length
    ? lineupGaps(cards, picks, mode, team.configuration)
    : null, [cards, picks, mode, team]);
  if (!team)
    return message ? (
      <p role="alert">
        {message} <button onClick={refresh}>Reload team</button>
      </p>
    ) : (
      <p role="status">Loading your team…</p>
    );
  const configuration = team.configuration;
  const lockedSlots = team.lockedSlots ?? [];
  const previousSelections = team.previousSelections ?? [];
  const check = sevenIssues(mode, picks, cards, false, configuration);
  const occupiedCopies = cards.filter(
    (card) => card.usedInMode && picks.some((pick) => pick.card === card.id),
  );
  const position = configuration.slots.find((slot) => slot.id === activeSlot);
  const changedSlots = configuration.slots.filter((slot) => {
    const pick = picks.find((p) => p.slot === slot.id);
    const card = pick && cardsById.get(pick.card);
    return card && !fitsSlot(card, slot.positions) && !lockedSlots.includes(slot.id);
  });
  function changePlayer(id?: string) {
    if (!position) return;
    const otherPicks = picks.filter((pick) => pick.slot !== position.id);
    commitChange(
      id ? [...otherPicks, { slot: position.id, card: id }] : otherPicks,
    );
    setActiveSlot(null);
  }
  function commitChange(next: SlotSelection[], retry = false) {
    if (!team || writing.current || needsReload) return;
    const invalid = sevenIssues(
      mode,
      next,
      team.cards,
      false,
      configuration,
    ).errors;
    if (
      invalid.length ||
      next.some((p) => cardsById.get(p.card)?.usedInMode)
    ) {
      setPicks(next);
      setMessage("Changes not saved yet. Fix the remaining selections to save.");
      return;
    }
    if (!retry && samePicks(next, team.selections)) {
      setPicks(team.selections);
      setMessage("Your saved team is shown.");
      return;
    }
    writing.current = true;
    setSaving(true);
    setPicks(next);
    setRetryPicks(null);
    setMessage("Saving…");
    const write = save(team, next, retry);
    pendingWrites.set(url, write);
    void write.finally(() => {
      if (pendingWrites.get(url) === write) pendingWrites.delete(url);
      writing.current = false;
      setSaving(false);
    });
  }
  async function save(original: Draft, next: SlotSelection[], retry: boolean) {
    const success =
      week === undefined ? "Team saved." : `Round ${week} team saved.`;
    try {
      if (retry) {
        const read = await boundedFetch(url, { cache: "no-store" });
        if (!read.ok) throw Error();
        const latest: Draft = await read.json();
        if (samePicks(latest.selections, next)) {
          setTeam(latest);
          setPicks(latest.selections);
          setMessage(success);
          return;
        }
        if (latest.revision !== original.revision) {
          setTeam(latest);
          setPicks(latest.selections);
          setMessage(
            "Your team changed on another device. The latest saved team is shown.",
          );
          return;
        }
      }
      const res = await boundedFetch(url, {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: original.revision, selections: next }),
      });
      if (!res.ok) {
        if (res.status === 429 || res.status >= 500) throw Error();
        const code =
          res.status === 409
            ? (await res.json().catch(() => null))?.code
            : null;
        setPicks(original.selections);
        setNeedsReload(true);
        if (code === "ROUND_LOCKED" || code === "PLAYER_LOCKED") {
          setMessage("Kickoff has passed. Your change was not saved.");
          return;
        }
        setMessage(
          code === "COPY_IN_OTHER_LINEUP"
            ? "A selected copy is in your other team. Reload and choose a different copy."
            : res.status === 409
              ? "This team changed on another device. Reload to see the saved team."
              : "Your change was not saved. Reload to check eligibility and your team.",
        );
        return;
      }
      const updated: Draft = await res.json();
      // A save returns authoritative eligibility and selections. Keep display artwork
      // already read for these same copies without fetching the collection again.
      const previous = new Map(original.cards.map((card) => [card.id, card]));
      setTeam({
        ...updated,
        cards: updated.cards.map((card) => ({
          ...previous.get(card.id),
          ...card,
        })),
      });
      setPicks(updated.selections);
      setMessage(success);
    } catch {
      setPicks(original.selections);
      setRetryPicks(next);
      setMessage("Save unconfirmed. Showing your last confirmed team.");
    }
  }
  return (
    <fieldset className="personal-team-editor" disabled={saving}>
      <legend>
        {sportDisplayName(sport)} {competitionName(mode)}{" "}
        {week === undefined ? "draft" : `· Round ${week}`}
      </legend>
      {renderSummary?.(picks.length, configuration.slots.length)}
        {team.edgeChange && (
          <p role="status">
            {team.edgeChange === "flex"
              ? "Your third Edge fits in Flex. Choose a Hooker to complete the new formation."
              : "Hooker replaces the third Edge. Your next edit will leave that Edge card in My Cards."}
          </p>
        )}
      <div role="status">{message && <p>{message}</p>}</div>
      {retryPicks && (
        <button type="button" onClick={() => commitChange(retryPicks, true)}>
          Retry change
        </button>
      )}
      {(retryPicks || needsReload) && (
        <button type="button" onClick={refresh}>
          Reload saved team
        </button>
      )}
      <fieldset
        disabled={needsReload || retryPicks !== null}
        className="team-selection-controls"
      >
        {!!previousSelections.length && (
          <button
            type="button"
            onClick={() => commitChange(previousSelections)}
          >
            Use previous lineup
          </button>
        )}
        {!!changedSlots.length && (
          <div className="team-starter">
            <p>Player positions changed. Review these slots to save your team.</p>
            <div className="picker-controls">
              {changedSlots.map(({ id }) => (
                <button key={id} type="button" onClick={() => setActiveSlot(id)}>
                  Review {id}
                </button>
              ))}
            </div>
          </div>
        )}
        {guidance && guidance.total > 0 && !check.errors.length && !occupiedCopies.length && (
          <details className="team-starter" open={picks.length === 0}>
            <summary>Position gaps · {guidance.summary}</summary>
            <p>{guidance.fit > 0
              ? "Auto Fill below the field saves available picks and keeps your selections."
              : "Choose another eligible player for each empty position."}
              {" "}One card per player.{mode === "CORE_ONLY" && " Core cards only."}
              {mode === "SALARY_CAP" && " Position counts exclude the salary cap. Salary uses no credits."}
            </p>
            <Link prefetch={false} href={"/fantasy/cards?sport=" + sport}>My {sportDisplayName(sport)} cards</Link>
            <Link prefetch={false} href={packShopHref(sport)}>Check daily Core pack →</Link>
          </details>
        )}
        <div className="lineup-pitch personal-pitch">
          <div className="field-toolbar">
            {mode === "SALARY_CAP" && (
              <span>
                Salary used
                <strong>
                  ${check.total.toLocaleString("en-AU")} / $
                  {configuration.salaryCap.toLocaleString("en-AU")}
                </strong>
              </span>
            )}
            <strong>
              {picks.length} / {configuration.slots.length} positions filled
            </strong>
            <button
              type="button"
              aria-pressed={list}
              onClick={() => setList(!list)}
            >
              {list ? "Field view" : "List view"}
            </button>
          </div>
          <SevenField
            sport={sport}
            slots={configuration.slots}
            list={list}
            label={sportDisplayName(sport) + " team formation"}
          >
            {(slot) => {
              const selected = picks.find(
                (pick) => pick.slot === slot.id,
              )?.card;
              const card = selected ? cardsById.get(selected) : undefined;
              const isLocked = lockedSlots.includes(slot.id);
              const stats = roundPlayers?.find(p => p.slot === slot.id);
              const face = card && collectiblePresentation(card);
              const rule = card && rarityRule(card.tier);
              const acceptedPositions = configuration.slots.find(
                (item) => item.id === slot.id,
              )?.positions;
              const needsReplacement =
                card && acceptedPositions && !fitsSlot(card, acceptedPositions);
              return (
                <button
                  type="button"
                  className="team-marker"
                  aria-haspopup="dialog"
                  aria-label={
                    slot.id +
                    ": " +
                    (card?.name ??
                      (selected ? "Unavailable card" : "Add player")) +
                    (needsReplacement ? " · Review changed position" : "")
                  }
                  style={card ? rarityStyle(card.tier) : undefined}
                  onClick={() => isLocked ? onInspect?.(slot.id) : setActiveSlot(slot.id)}
                >
                  {card && face && rule ? (
                    <>
                      <span className="marker-rarity">
                        {rule.label} {(rule.multiplierTenths / 10).toFixed(1)}
                        &times;
                      </span>
                      <span className="marker-player">
                        <PlayerJersey card={card} />
                        <span>
                          <strong>{face.name}</strong>
                          <small>{face.location}</small>
                          {needsReplacement && (
                            <small>Position changed · Review</small>
                          )}
                        </span>
                      </span>
                    </>
                  ) : (
                    <>
                      <b aria-hidden="true">+</b>
                      <span>
                        {selected ? "Unavailable card" : "Add player"}
                      </span>
                    </>
                  )}
                  {sport === "nfl" && <small>{slot.id}</small>}
                  {selected && (
                    <small className="team-replace-label">{isLocked
                      ? stats?.points != null ? displayedPoints(stats.points) + " pts · Locked" : "Locked"
                      : "Replace"}</small>
                  )}
                </button>
              );
            }}
          </SevenField>
        </div>
        {position && (
          <TeamCardPicker
            key={position.id}
            cards={cards}
            picks={picks}
            position={position}
            remaining={check.remaining}
            configuration={configuration}
            mode={mode}
            onClose={() => setActiveSlot(null)}
            onChange={changePlayer}
          />
        )}
        {confirmClear && (
          <FantasySheet
            title="Clear this team?"
            onClose={() => setConfirmClear(false)}
          >
            <p>
              This clears every position and saves the empty team. Your cards
              stay in your collection.
            </p>
            <button type="button" onClick={() => setConfirmClear(false)}>
              Keep team
            </button>
            <button
              type="button"
              onClick={() => {
                commitChange([]);
                setConfirmClear(false);
              }}
            >
              Clear draft
            </button>
          </FantasySheet>
        )}
        {check.errors.map((error) => (
          <p role="alert" key={error}>
            {error}
          </p>
        ))}
        {occupiedCopies.length > 0 && (
          <p role="alert">
            Both teams contain{" "}
            {occupiedCopies
              .map((card) => card.name + " #" + card.serial)
              .join(", ")}
            . Remove each shared copy from one team.
          </p>
        )}
        <div className="team-actions">
          <button
            disabled={
              !cards.length || !!lockedSlots.length || !!check.errors.length || !!occupiedCopies.length
            }
            onClick={() => {
              const result = autoSelect(
                cards
                  .filter((c) => !c.usedInMode && !c.kickoffLocked)
                  .map((c) => ({ ...c, value: null })),
                mode,
                picks,
                configuration,
              );
              if (samePicks(result.picks, picks))
                setMessage("No additional eligible positions to fill.");
              else commitChange(result.picks);
            }}
          >
            Auto Fill
          </button>
          <button
            type="button"
            disabled={!picks.length || !!lockedSlots.length}
            onClick={() => setConfirmClear(true)}
          >
            Clear team
          </button>
        </div>
      </fieldset>
      {week === undefined && (
        <p className="team-format-note">{renderSummary
          ? "The leaderboard shows your username and number of picks from your first player. Your cards stay private."
          : "Your team stays private. Empty positions are allowed."}</p>
      )}
    </fieldset>
  );
}
