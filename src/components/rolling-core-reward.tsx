"use client";
import { useState, useEffect } from "react";
import { AppIcon } from "./app-icon";

type CoreClaim = {
  enabled: boolean;
  member: string;
  canClaim: boolean;
  nextAt: string | null;
  serverTime: string;
  packId: string | null;
  sport: string | null;
  opened: boolean;
};
const endpoint = "/api/rewards/core";
const claimDate = new Intl.DateTimeFormat("en-AU", {
  dateStyle: "medium",
  timeStyle: "short",
});

function PackCalendar({ checked = false }: { checked?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="3" y="5" width="18" height="16" rx="2.5" />
      <path d="M7.5 2.5v5M16.5 2.5v5M3 10h18" />
      {checked && <path d="m8.5 15 2.4 2.3 4.8-4.8" />}
    </svg>
  );
}

export function RollingCoreReward({
  member,
  sport,
  onOpen,
  onClaimed,
}: {
  member: string;
  sport: string;
  onOpen: (packId: string, replay: boolean) => void;
  onClaimed?: () => Promise<unknown>;
}) {
  const [claimState, setClaimState] = useState<CoreClaim | null>(null);
  const [recovered, setRecovered] = useState<{
    id: string;
    sport: string;
    opened: boolean;
  } | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await fetch(endpoint, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 403) {
          if (!controller.signal.aborted) {
            setClaimState(null);
            setError("");
          }
          return;
        }
        if (!response.ok) throw Error();
        const state: CoreClaim = await response.json();
        if (controller.signal.aborted) return;
        if (state.enabled && state.member !== member)
          throw Error("Account changed");
        setClaimState(state);
        setError("");
      } catch {
        if (!controller.signal.aborted)
          setError("Daily pack status is unavailable.");
      }
    }
    void refresh();
    const resume = () => {
      if (document.visibilityState === "visible") setRevision((n) => n + 1);
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("docked-app-resume", resume);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("docked-app-resume", resume);
    };
  }, [revision, member]);
  useEffect(() => {
    if (!claimState?.enabled || claimState.canClaim || !claimState.nextAt)
      return;
    const delay =
      Date.parse(claimState.nextAt) - Date.parse(claimState.serverTime);
    if (!Number.isFinite(delay)) return;
    const timer = setTimeout(
      () => setRevision((n) => n + 1),
      Math.max(1000, delay + 200),
    );
    return () => clearTimeout(timer);
  }, [claimState]);
  if (!claimState?.enabled || claimState.member !== member) {
    if (!error) return null;
    return (
      <p role="status">
        {error}{" "}
        <button
          onClick={() => {
            setError("");
            setRevision((n) => n + 1);
          }}
        >
          Retry daily pack
        </button>
      </p>
    );
  }

  async function claim() {
    if (!claimState || !claimState.canClaim || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedMember: claimState.member,
          sport,
          previous: claimState.packId,
        }),
      });
      if (!response.ok) throw Error();
      const result = await response.json();
      if (result.member !== member || !result.claimedPack?.id) throw Error();
      setClaimState(result);
      setRecovered(
        result.claimedPack.id === result.packId ? null : result.claimedPack,
      );
      // The claim has committed. The cached pack list may refresh independently.
      void onClaimed?.().catch(() => undefined);
    } catch {
      setError(
        "Checking whether your daily pack was claimed. You can retry safely.",
      );
      setRevision((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }
  const packSport = (
    claimState.canClaim ? sport : claimState.sport
  )?.toUpperCase();
  const nextAt = claimState.nextAt && new Date(claimState.nextAt);
  const savedId = claimState.packId;
  return (
    <section className="daily-core" aria-label="Daily Core pack">
      <div className="daily-core-hero">
        <div className="daily-core-top">
          <div className="daily-core-heading">
            <span className="daily-core-calendar">
              <PackCalendar checked />
            </span>
            <div>
              <h3>Daily pack</h3>
              <p>
                {claimState.canClaim
                  ? `Three free ${packSport} Core cards.`
                  : `Your free ${packSport ? packSport + " " : ""}pack is claimed!`}
              </p>
            </div>
          </div>
          <div className="daily-core-wrapper" aria-hidden="true">
            <span>{packSport}</span>
          </div>
        </div>
        <div className="daily-core-rule">
          {claimState.canClaim ? (
            <button
              type="button"
              className="pack-control primary"
              onClick={claim}
              disabled={busy}
            >
              {busy ? "Claiming…" : "Claim daily pack"}
            </button>
          ) : (
            <span className="daily-core-claimed" role="status">
              <span aria-hidden="true">✓</span> Claimed
            </span>
          )}
        </div>
        <div className="daily-core-timing">
          <PackCalendar />
          {claimState.canClaim ? (
            <span>One free pack every 24 hours.</span>
          ) : (
            <div>
              <span>Next pack available</span>
              {nextAt && Number.isFinite(nextAt.getTime()) && (
                <time dateTime={nextAt.toISOString()}>
                  {claimDate.format(nextAt)}
                </time>
              )}
            </div>
          )}
        </div>
      </div>
      {savedId && (
        <button
          type="button"
          className="pack-control daily-core-saved"
          onClick={() => onOpen(savedId, claimState.opened)}
        >
          <AppIcon name="save" size={19} />
          {claimState.opened ? "View saved pack" : "Open saved pack"}
          <span aria-hidden="true">›</span>
        </button>
      )}
      {recovered && recovered.id !== claimState.packId && (
        <p role="status">
          Your earlier claim was saved.{" "}
          <button onClick={() => onOpen(recovered.id, recovered.opened)}>
            {recovered.opened ? "View" : "Open"} saved{" "}
            {recovered.sport.toUpperCase()} pack
          </button>
        </p>
      )}
      {error && <p role="status">{error}</p>}
    </section>
  );
}
