"use client";

import { useEffect, useState } from "react";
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
  cards: (SevenCard & { name: string; serial: number })[];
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
      setTeam(updated);
      setPicks(updated.selections);
      setMessage("Team saved.");
    } catch {
      setMessage("Could not confirm your save. Reload to check your team.");
    } finally {
      setSaving(false);
    }
  }
  if (!cards.length)
    return (
      <p>
        Open a pack to add eligible {sport.toUpperCase()} cards to your team.
      </p>
    );
  return (
    <fieldset disabled={saving}>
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
      {configuration.slots.map((slot) => (
        <label key={slot.id} style={{ display: "block" }}>
          {slot.id}{" "}
          <select
            aria-label={slot.id}
            value={picks.find((p) => p.slot === slot.id)?.card ?? ""}
            onChange={(e) => {
              const card = e.target.value;
              setMessage("");
              setPicks((old) => [
                ...old.filter((p) => p.slot !== slot.id),
                ...(card ? [{ slot: slot.id, card }] : []),
              ]);
            }}
          >
            <option value="">Empty</option>
            {cards
              .filter((c) => fitsSlot(c, slot.positions))
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.tier.replaceAll("_", " ")}
                  {c.tier !== "CORE" ? " #" + c.serial : ""}
                </option>
              ))}
          </select>
        </label>
      ))}
      {check.errors.map((error) => (
        <p role="alert" key={error}>
          {error}
        </p>
      ))}
      <div className="actions">
        <button
          disabled={!!check.errors.length}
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
        <button disabled={!!check.errors.length} onClick={() => void save()}>
          Save team
        </button>
        <button onClick={refresh}>Reload saved team</button>
      </div>
      <p role="status">{message}</p>
    </fieldset>
  );
}
