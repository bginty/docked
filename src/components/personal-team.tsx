"use client";
import { sportDisplayName } from "@/core/customer-sports";

import { useEffect, useState } from "react";
import { FantasySheet } from "./fantasy-sheet";
import { PlayerJersey } from "./player-jersey";
import { collectiblePresentation } from "@/core/card-presentation";
import { rarityStyle } from "@/core/rarity-theme";
import { SevenField } from "./seven-field";
import { TeamCardPicker, type TeamCard } from "./team-card-picker";
import { rarityRule } from "@/core/card-rarity";
import type { PublicSport } from "@/core/public-customer";
import { boundedFetch } from "@/core/bounded-request";
import { autoSelect } from "@/core/lineup-auto-select";
import {
  fitsSlot,
  sevenIssues,
  type NflMode,
  type SlotSelection,
} from "@/core/nfl-seven";
import type { LineupConfiguration } from "@/core/sport-configuration";

type Draft = {
  cards: TeamCard[];
  configuration: LineupConfiguration;
  revision: number;
  selections: SlotSelection[];
};

export function PersonalTeam({ sport }: { sport: PublicSport }) {
  const [mode, setMode] = useState<NflMode>("SALARY_CAP");
  return (
    <section className="fantasy-panel team-builder" aria-label="Team builder">
      <h2>My team</h2>
      <div className="owned-sports" role="group" aria-label="Lineup format">
        <button type="button" aria-pressed={mode === "OPEN"} onClick={() => setMode("OPEN")}>
          All Star
        </button>
        <button type="button" aria-pressed={mode === "SALARY_CAP"} onClick={() => setMode("SALARY_CAP")}>
          Traditional
        </button>
      </div>
      <TeamEditor key={sport + mode} sport={sport} mode={mode} />
    </section>
  );
}

export function TeamEditor({ sport, mode, week, initialSlot, onInitialSlotOpened }: { sport: PublicSport; mode: NflMode; week?: number; initialSlot?: string; onInitialSlotOpened?: () => void }) {
  const url = "/api/personal-team?" + new URLSearchParams({ sport, mode, ...(week === undefined ? {} : { week: String(week) }) });
  const [team, setTeam] = useState<Draft | null>(null);
  const [picks, setPicks] = useState<SlotSelection[]>([]);
  const [message, setMessage] = useState("");
  const [list, setList] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeSlot, setActiveSlot] = useState<string | null>(initialSlot ?? null);
  useEffect(() => { if (initialSlot) onInitialSlotOpened?.(); }, [initialSlot, onInitialSlotOpened]);
  const [confirmClear, setConfirmClear] = useState(false);
  const [attempt, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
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
  if (!team)
    return message ? (
      <p role="alert">
        {message} <button onClick={refresh}>Reload team</button>
      </p>
    ) : (
      <p role="status">Loading your team…</p>
    );
  const { cards, configuration } = team;
  const check = sevenIssues(mode, picks, cards, false, configuration);
  const occupiedCopies = cards.filter(
    (card) => card.usedInMode && picks.some((pick) => pick.card === card.id),
  );
  const position = configuration.slots.find((slot) => slot.id === activeSlot);
  function changePlayer(id?: string) {
    if (!position) return;
    const otherPicks = picks.filter((pick) => pick.slot !== position.id);
    setPicks(
      id ? [...otherPicks, { slot: position.id, card: id }] : otherPicks,
    );
    setMessage("Draft updated. Save your team to keep this change.");
    setActiveSlot(null);
  }
  async function save() {
    if (!team || saving) return;
    setSaving(true);
    setMessage("");
    try {
      const res = await boundedFetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: team.revision, selections: picks }),
      });
      if (!res.ok) {
        const code = res.status === 409 ? (await res.json().catch(() => null))?.code : null;
        if (code === "ROUND_LOCKED") {
          setMessage("Kickoff has passed. This round is locked.");
          return;
        }
        setMessage(
          code === "COPY_IN_OTHER_LINEUP"
            ? "A selected copy is saved in your other team. Reload to see which copy, or remove it from the other team and save there first."
            : res.status === 409
              ? "This team changed on another device. Reload to see the saved team."
              : "Could not confirm your save. Reload to check your team.",
        );
        return;
      }
      const updated: Draft = await res.json();
      // A save returns authoritative eligibility and selections. Keep display artwork
      // already read for these same copies without fetching the collection again.
      const previous = new Map(team.cards.map((card) => [card.id, card]));
      setTeam({
        ...updated,
        cards: updated.cards.map((card) => ({
          ...previous.get(card.id),
          ...card,
        })),
      });
      setPicks(updated.selections);
      setMessage(week === undefined ? "Team saved." : `Round ${week} team saved.`);
    } catch {
      setMessage("Could not confirm your save. Reload to check your team.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <fieldset className="personal-team-editor" disabled={saving}>
      <legend>
        {sportDisplayName(sport)} {mode === "OPEN" ? "All-Star" : "Traditional"}{" "}
        {week === undefined ? "draft" : `· Round ${week}`}
      </legend>
      {!cards.length && (
        <p>
          Open a pack to add eligible {sportDisplayName(sport)} cards to your team.
        </p>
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
            const selected = picks.find((pick) => pick.slot === slot.id)?.card;
            const card = cards.find((item) => item.id === selected);
            const face = card && collectiblePresentation(card);
            const rule = card && rarityRule(card.tier);
            const acceptedPositions = configuration.slots.find((item) => item.id === slot.id)?.positions;
            const needsReplacement = card && acceptedPositions && !fitsSlot(card, acceptedPositions);
            return (
              <button
                type="button"
                className="team-marker"
                aria-haspopup="dialog"
                aria-label={
                  slot.id +
                  ": " +
                  (card?.name ?? (selected ? "Unavailable card" : "Add player")) +
                  (needsReplacement ? " · Review changed position" : "")
                }
                style={card ? rarityStyle(card.tier) : undefined}
                onClick={() => setActiveSlot(slot.id)}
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
                        {needsReplacement && <small>Position changed · Review</small>}
                      </span>
                    </span>
                  </>
                ) : (
                  <>
                    <b aria-hidden="true">+</b>
                    <span>{selected ? "Unavailable card" : "Add player"}</span>
                  </>
                )}
                {sport === "nfl" && <small>{slot.id}</small>}
                {selected && <small className="team-replace-label">Replace</small>}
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
            Your cards stay in your collection. Save the empty team to replace
            this saved lineup.
          </p>
          <button type="button" onClick={() => setConfirmClear(false)}>
            Keep team
          </button>
          <button
            type="button"
            onClick={() => {
              setPicks([]);
              setConfirmClear(false);
              setMessage("Draft cleared. Save your team to keep this change.");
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
          . Remove each shared copy from one team and save.
        </p>
      )}
      <div className="team-actions">
        <button
          disabled={
            !cards.length || !!check.errors.length || !!occupiedCopies.length
          }
          onClick={() => {
            const result = autoSelect(
              cards
                .filter((c) => !c.usedInMode)
                .map((c) => ({ ...c, value: null })),
              mode,
              picks,
              configuration,
            );
            setPicks(result.picks);
            setMessage(
              result.picks.length === picks.length
                ? "No additional eligible positions to fill."
                : "Review your selections and save your team.",
            );
          }}
        >
          Auto Fill
        </button>
        <button
          type="button"
          disabled={!picks.length}
          onClick={() => setConfirmClear(true)}
        >
          Clear team
        </button>
        <button
          className="team-save"
          disabled={!!check.errors.length || !!occupiedCopies.length || (week !== undefined && picks.length > 0 && picks.length !== configuration.slots.length)}
          onClick={() => void save()}
        >
          {week === undefined ? "Save team" : picks.length ? `Save Round ${week} team` : "Save empty team"}
        </button>
      </div>
      <p>{week === undefined ? "Your team stays private. You can save it with empty positions." : "Fill all seven positions to enter. Your team locks at the first kickoff."}</p>
      <button onClick={refresh}>Reload saved team</button>
      <p role="status">{message}</p>
    </fieldset>
  );
}
