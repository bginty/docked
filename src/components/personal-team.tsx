"use client";

import { useEffect, useState } from "react";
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
    <section className="fantasy-panel" aria-label="Team builder">
      <h2>My team</h2>
      <label>
        Lineup format{" "}
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value as NflMode)}
        >
          <option value="SALARY_CAP">Traditional</option>
          <option value="OPEN">All-Star</option>
        </select>
      </label>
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
      <p>Your team stays private. You can save it with empty positions.</p>
      {mode === "SALARY_CAP" && (
        <p>
          Salary used ${check.total.toLocaleString("en-AU")} of $
          {configuration.salaryCap.toLocaleString("en-AU")}
        </p>
      )}
      {!cards.length && (
        <p>
          Open a pack to add eligible {sport.toUpperCase()} cards to your team.
        </p>
      )}
      <div className="lineup-pitch personal-pitch">
        <div className="field-toolbar">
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
            const position = configuration.slots.find(
              (item) => item.id === slot.id,
            )!;
            const eligible = cards.filter((item) =>
              fitsSlot(item, position.positions),
            );
            return (
              <label
                className={list ? "personal-list-slot" : "personal-field-slot"}
              >
                {list ? (
                  sport === "nfl" && <strong>{slot.id}</strong>
                ) : (
                  <>
                    {card ? (
                      <CollectibleFace
                        variant="lineup"
                        card={{
                          ...card,
                          max_supply:
                            card.max_supply ??
                            rarityRule(card.tier).lifetimeCap ??
                            undefined,
                        }}
                      />
                    ) : (
                      <span className="sport-empty-slot">
                        <strong aria-hidden="true">+</strong>
                        {sport === "nfl" && <span>{slot.id}</span>}
                        <small>
                          {eligible.length
                            ? "Choose player"
                            : "No eligible cards"}
                        </small>
                      </span>
                    )}
                    {card && sport === "nfl" && (
                      <span className="personal-position">{slot.id}</span>
                    )}
                  </>
                )}
                <select
                  aria-label={slot.id}
                  disabled={!eligible.length}
                  value={selected ?? ""}
                  onChange={(e) => {
                    const id = e.target.value;
                    setMessage("");
                    setPicks((old) => [
                      ...old.filter((pick) => pick.slot !== slot.id),
                      ...(id ? [{ slot: slot.id, card: id }] : []),
                    ]);
                  }}
                >
                  <option value="">
                    {eligible.length ? "Empty" : "No eligible cards"}
                  </option>
                  {eligible.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · {item.tier.replaceAll("_", " ")}
                      {item.tier !== "CORE" ? " #" + item.serial : ""}
                    </option>
                  ))}
                </select>
              </label>
            );
          }}
        </SevenField>
      </div>
      {check.errors.map((error) => (
        <p role="alert" key={error}>
          {error}
        </p>
      ))}
      <div className="actions">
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
          Fill empty positions
        </button>
        <button
          disabled={!cards.length || !!check.errors.length}
          onClick={() => void save()}
        >
          Save team
        </button>
        <button onClick={refresh}>Reload saved team</button>
      </div>
      <p role="status">{message}</p>
    </fieldset>
  );
}
