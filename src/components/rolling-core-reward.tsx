"use client";
import { productName } from "../brand/customer-brand";
import { sportDisplayName } from "@/core/customer-sports";
import { useState, useEffect, useRef } from "react";
import { CoreStarter } from "./core-starter";
import { AppIcon } from "./app-icon";
import { PackArtwork } from "./pack-artwork";

type CoreClaim = {
  enabled: boolean;
  starterAvailable?: boolean;
  member: string;
  canClaim: boolean;
  issuancePaused?: boolean;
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
  const [claimFeedback, setClaimFeedback] = useState<{
    previous: string | null;
    message: string;
    uncertain: boolean;
  } | null>(null);
  const claimGeneration = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    const generation = claimGeneration.current;
    async function refresh() {
      try {
        const response = await fetch(endpoint + "?sport=" + encodeURIComponent(sport), {
          cache: "no-store",
          signal: controller.signal,
        });
        if (controller.signal.aborted || generation !== claimGeneration.current)
          return;
        if (response.status === 403) {
          if (!controller.signal.aborted) {
            setClaimState(null);
            setError("");
          }
          return;
        }
        if (!response.ok) throw Error();
        const state: CoreClaim = await response.json();
        if (controller.signal.aborted || generation !== claimGeneration.current)
          return;
        if ((state.enabled || state.starterAvailable) && state.member !== member)
          throw Error("Account changed");
        setClaimState(state);
        setError("");
        setClaimFeedback((last) => {
          if (!last || !state.enabled) return last;
          if (state.packId && state.packId !== last.previous) return null;
          if (last.uncertain)
            return {
              ...last,
              uncertain: false,
              message:
                "No new daily pack is showing yet. Check again or retry your claim.",
            };
          return last;
        });
      } catch {
        if (
          !controller.signal.aborted &&
          generation === claimGeneration.current
        )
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
  }, [revision, member, sport]);
  useEffect(() => {
    if (
      !claimState?.enabled ||
      claimState.issuancePaused ||
      claimState.canClaim ||
      !claimState.nextAt
    )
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
  const starter = claimState?.starterAvailable && claimState.member === member
    ? <CoreStarter member={member} sport={sport} onClaimed={onClaimed} /> : null;
  if (!claimState?.enabled || claimState.member !== member) {
    if (starter) return starter;
    if (!error && !claimFeedback) return null;
    return (
      <p role="status">
        {claimFeedback?.message} {error}{" "}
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
    if (
      !claimState ||
      !claimState.canClaim ||
      claimState.issuancePaused ||
      busy
    )
      return;
    claimGeneration.current++;
    setBusy(true);
    setError("");
    setClaimFeedback(null);
    try {
      const response = await fetch(endpoint + "?sport=" + encodeURIComponent(sport), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedMember: claimState.member,
          sport,
          previous: claimState.packId,
        }),
      });
      if (!response.ok) {
        const details = await response.json().catch(() => null);
        if (details?.code === "ISSUANCE_PAUSED") {
          setClaimState({
            ...claimState,
            issuancePaused: true,
            canClaim: false,
          });
        } else if ([403, 409, 429].includes(response.status)) {
          setClaimFeedback({
            previous: claimState.packId,
            message: details?.error || `${productName} could not accept this claim.`,
            uncertain: false,
          });
        } else throw Error();
        setRevision((n) => n + 1);
        return;
      }
      const result = await response.json();
      if (result.member !== member || !result.claimedPack?.id) throw Error();
      setClaimState(result);
      setRecovered(
        result.claimedPack.id === result.packId ? null : result.claimedPack,
      );
      // The claim has committed. The cached pack list may refresh independently.
      void onClaimed?.().catch(() => undefined);
    } catch {
      setClaimFeedback({
        previous: claimState.packId,
        uncertain: true,
        message: "Checking whether your daily pack was saved.",
      });
      setRevision((n) => n + 1);
    } finally {
      claimGeneration.current++;
      setBusy(false);
    }
  }
  const paused = claimState.issuancePaused === true;
  const packSport = sportDisplayName((paused || claimState.canClaim ? sport : claimState.sport) ?? "");
  const nextAt = claimState.nextAt && new Date(claimState.nextAt);
  const savedId = claimState.packId;
  return (
    <>
    {starter}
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
                {paused || claimState.canClaim
                  ? `Three free ${packSport} Core cards.`
                  : `Your free ${packSport ? packSport + " " : ""}pack is claimed!`}
              </p>
            </div>
          </div>
          <div className="daily-core-wrapper" aria-hidden="true">
            <PackArtwork name="Core pack" sport={sport} count={3} core compact />
          </div>
        </div>
        <div className="daily-core-rule">
          {paused ? (
            <span role="status">Daily pack claims are temporarily paused.</span>
          ) : claimState.canClaim ? (
            <button
              type="button"
              className="pack-control primary"
              onClick={claim}
              disabled={busy}
            >
              {busy ? "Claiming…" : "Claim free daily pack"}
            </button>
          ) : (
            <span className="daily-core-claimed" role="status">
              <span aria-hidden="true">✓</span> Claimed
            </span>
          )}
        </div>
        <div className="daily-core-timing">
          <PackCalendar />
          {paused || claimState.canClaim ? (
            <span>One free pack per sport every 24 hours.</span>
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
          className="pack-control primary daily-core-saved"
          onClick={() => onOpen(savedId, claimState.opened)}
        >
          <AppIcon name="save" size={19} />
          {claimState.opened ? "Replay – same cards" : "Open claimed pack"}
          <span aria-hidden="true">›</span>
        </button>
      )}
      {recovered && recovered.id !== claimState.packId && (
        <p role="status">
          Your earlier claim was saved.{" "}
          <button onClick={() => onOpen(recovered.id, recovered.opened)}>
            {recovered.opened ? "View" : "Open"} saved{" "}
            {sportDisplayName(recovered.sport)} pack
          </button>
        </p>
      )}
      {error && <p role="status">{error}</p>}
      {claimFeedback && <p role="status">{claimFeedback.message}</p>}
    </section>
    </>
  );
}
