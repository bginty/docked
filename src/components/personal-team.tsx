"use client";

import { useEffect, useState } from "react";
import { FantasySheet } from "./fantasy-sheet";
import { PlayerJersey } from "./player-jersey";
import { collectiblePresentation } from "@/core/card-presentation";
import { rarityStyle } from "@/core/rarity-theme";
import { SevenField } from "./seven-field";
import { CollectibleFace, type CollectibleIdentity } from "./collectible-face";
import { rarityRule } from "@/core/card-rarity";
import type { PublicSport } from "@/core/public-customer";
import { boundedFetch } from "@/core/bounded-request";
import { autoSelect } from "@/core/lineup-auto-select";
import {
  fitsSlot,
  sevenIssues,
  type NflMode,
  type SevenCard,
  type SlotSelection,
} from "@/core/nfl-seven";
import type { LineupConfiguration } from "@/core/sport-configuration";

type Draft = {
  cards: (SevenCard & CollectibleIdentity & { serial: number })[];
  configuration: LineupConfiguration;
  revision: number;
  selections: SlotSelection[];
};

export function PersonalTeam({ sport }: { sport: PublicSport }) {
  const [mode, setMode] = useState<NflMode>("SALARY_CAP");
  return (
    <section className="fantasy-panel team-builder" aria-label="Team builder">
      <h2>My team</h2>
      <select
        aria-label="Lineup format"
        value={mode}
        onChange={(e) => setMode(e.target.value as NflMode)}
      >
        <option value="SALARY_CAP">
          {sport.toUpperCase()} Traditional Draft
        </option>
        <option value="OPEN">{sport.toUpperCase()} All-Star Draft</option>
      </select>
      <TeamEditor key={sport + mode} sport={sport} mode={mode} />
    </section>
  );
}

function TeamEditor({ sport, mode }: { sport: PublicSport; mode: NflMode }) {
  const url = "/api/personal-team?" + new URLSearchParams({ sport, mode });
  const [team, setTeam] = useState<Draft | null>(null);
  const [picks, setPicks] = useState<SlotSelection[]>([]);
  const [message, setMessage] = useState("");
  const [list, setList] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeSlot, setActiveSlot] = useState<string | null>(null);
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
  const position = configuration.slots.find((slot) => slot.id === activeSlot);
  const selectedId = picks.find((pick) => pick.slot === activeSlot)?.card;
  const selected = cards.find((card) => card.id === selectedId);
  const otherPicks = picks.filter((pick) => pick.slot !== activeSlot);
  const otherIds = new Set(otherPicks.map((pick) => pick.card));
  const otherCards = position
    ? cards.filter((card) => otherIds.has(card.id))
    : [];
  const options = position
    ? cards.filter(
        (card) =>
          card.id !== selectedId &&
          fitsSlot(card, position.positions) &&
          !sevenIssues(
            mode,
            [...otherPicks, { slot: position.id, card: card.id }],
            [...otherCards, card],
            false,
            configuration,
          ).errors.length,
      )
    : [];
  function changePlayer(id?: string) {
    if (!position) return;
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
        setMessage(
          res.status === 409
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
      setMessage("Team saved.");
    } catch {
      setMessage("Could not confirm your save. Reload to check your team.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <fieldset className="personal-team-editor" disabled={saving}>
      <legend>
        {sport.toUpperCase()} {mode === "OPEN" ? "All-Star" : "Traditional"}{" "}
        draft
      </legend>
      {!cards.length && (
        <p>
          Open a pack to add eligible {sport.toUpperCase()} cards to your team.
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
          label={sport.toUpperCase() + " team formation"}
        >
          {(slot) => {
            const selected = picks.find((pick) => pick.slot === slot.id)?.card;
            const card = cards.find((item) => item.id === selected);
            const face = card && collectiblePresentation(card);
            const rule = card && rarityRule(card.tier);
            return (
              <button
                type="button"
                className="team-marker"
                aria-haspopup="dialog"
                aria-label={
                  slot.id +
                  ": " +
                  (card?.name ?? (selected ? "Unavailable card" : "Add player"))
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
              </button>
            );
          }}
        </SevenField>
      </div>
      {position && (
        <FantasySheet
          title={position.id + " - " + (selected?.name ?? "Choose player")}
          onClose={() => setActiveSlot(null)}
          historyEntry
        >
          {selected && (
            <div className="team-detail-card">
              <CollectibleFace
                variant="detailed"
                card={{
                  ...selected,
                  max_supply:
                    selected.max_supply ??
                    rarityRule(selected.tier).lifetimeCap ??
                    undefined,
                }}
              />
            </div>
          )}
          {options.length > 0 ? (
            <label className="team-replacement">
              {selectedId ? "Replace player" : "Add player"}
              <select
                aria-label={selectedId ? "Replace player" : "Add player"}
                value=""
                onChange={(event) => changePlayer(event.target.value)}
              >
                <option disabled value="">
                  Choose an eligible card
                </option>
                {options.map((card) => (
                  <option key={card.id} value={card.id}>
                    {card.name} - {rarityRule(card.tier).label}
                    {card.tier !== "CORE" && " #" + card.serial}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p>
              {selectedId
                ? "No eligible replacement for this position."
                : "No eligible cards for this position."}
            </p>
          )}
          {selectedId && (
            <button type="button" onClick={() => changePlayer()}>
              Remove from team
            </button>
          )}
        </FantasySheet>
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
      <div className="team-actions">
        <button
          disabled={!cards.length || !!check.errors.length}
          onClick={() => {
            const result = autoSelect(
              cards.map((c) => ({ ...c, value: null })),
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
          disabled={!!check.errors.length}
          onClick={() => void save()}
        >
          Save team
        </button>
      </div>
      <p>Your team stays private. You can save it with empty positions.</p>
      <button onClick={refresh}>Reload saved team</button>
      <p role="status">{message}</p>
    </fieldset>
  );
}
