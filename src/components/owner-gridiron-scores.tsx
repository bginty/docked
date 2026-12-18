"use client";
import { useEffect, useRef, useState } from "react";
type Status = {
  state: string;
  week?: number;
  weeks?: number[];
  checked?: string;
  retryAt?: string;
  result?: {
    total: number;
    completed: number;
    scored: number;
    selected: number;
    updated: number;
    awaitingStats?: number;
  };
};
const time = (value: string) =>
  new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Sydney",
    hour: "numeric",
    minute: "2-digit",
    day: "numeric",
    month: "short",
  }).format(new Date(value));
function describe(s: Status) {
  const r = s.result;
  if (s.state === "saved" && r) {
    const waiting = r.awaitingStats
      ? ` Waiting for player stats from ${r.awaitingStats} completed game${r.awaitingStats === 1 ? "" : "s"}.`
      : "";
    return `${r.completed} of ${r.total} games completed · ${r.scored} of ${r.selected} selected players scored · ${r.updated} player scores changed.${waiting}`;
  }
  if (s.state === "cooldown" && s.retryAt)
    return (
      "Another check was started recently. Next check available " +
      time(s.retryAt) +
      "."
    );
  const messages: Record<string, string> = {
    ready: "Ready to check completed games.",
    running: "A score check is in progress.",
    checking: "Checking completed games…",
    loading: "Loading the last check…",
    "no-round": "There are no published rounds past kickoff.",
    "no-targets": "There are no matched players in saved teams for this round.",
    denied: "Sign in with your verified Owner account.",
    disabled: "Manual scoring is currently off.",
    failed:
      "The score check failed. Open the last check to confirm its result.",
    interrupted: "The last run was interrupted. You can run another check.",
    limited: "Please wait a moment before checking again.",
  };
  return messages[s.state] ?? "The score service could not be reached.";
}
export function OwnerGridironScores({ owner }: { owner: string }) {
  const [week, select] = useState<number | null>(null),
    [weeks, options] = useState<number[]>([]),
    [status, show] = useState<Status>({ state: "loading" }),
    [reload, refresh] = useState(0),
    [busy, working] = useState(false);
  const pending = useRef(false),
    mounted = useRef(true);
  const url =
    "/api/admin/gridiron-scores" + (week === null ? "" : "?week=" + week);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const c = new AbortController();
    show({ state: "loading" });
    void fetch(url, {
      cache: "no-store",
      signal: c.signal,
      headers: { "x-docked-owner": owner },
    })
      .then((r) => r.json())
      .then((s: Status) => {
        if (!c.signal.aborted) {
          show(s);
          options(s.weeks ?? []);
        }
      })
      .catch(() => {
        if (!c.signal.aborted) show({ state: "unavailable" });
      });
    return () => c.abort();
  }, [url, owner, reload]);
  async function run() {
    if (pending.current || !status.week) return;
    pending.current = true;
    working(true);
    show({ state: "checking", week: status.week });
    try {
      const r = await fetch("/api/admin/gridiron-scores?week=" + status.week, {
        method: "POST",
        headers: {
          "x-docked-owner": owner,
          "Content-Type": "application/json",
        },
        body: "{}",
        cache: "no-store",
      });
      const next = await r.json();
      if (mounted.current) show({ ...next, week: next.week ?? status.week });
    } catch {
      if (mounted.current) show({ state: "unavailable", week: status.week });
    } finally {
      pending.current = false;
      if (mounted.current) working(false);
    }
  }
  return (
    <section
      className="owner-reference-panel"
      aria-label="American Football postgame scores"
    >
      <h2>American Football postgame scores</h2>
      {weeks.length > 0 && (
        <label>
          Round{" "}
          <select
            disabled={busy}
            value={week ?? status.week ?? weeks[0]}
            onChange={(e) => select(Number(e.target.value))}
          >
            {weeks.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </label>
      )}
      <p role="status">
        {describe(status)}{" "}
        {status.checked && (
          <small>Last check {time(status.checked)} (Sydney).</small>
        )}
      </p>
      <div className="actions">
        <button
          type="button"
          className="admin-control"
          disabled={busy || !status.week || status.state === "loading"}
          onClick={run}
        >
          {busy ? "Updating…" : "Update postgame scores"}
        </button>
        <button
          type="button"
          className="admin-control"
          disabled={busy}
          onClick={() => refresh((n) => n + 1)}
        >
          View last check
        </button>
      </div>
    </section>
  );
}
