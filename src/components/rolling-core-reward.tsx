"use client";
import { useState, useEffect } from "react";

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
  return (
    <section className="panel" aria-label="Daily Core pack">
      <h3>Daily Core pack</h3>
      <p>
        {claimState.canClaim
          ? `Choose your sport and claim three free ${sport.toUpperCase()} Core cards. Your next pack is available 24 hours after you claim.`
          : `Claimed for ${claimState.sport?.toUpperCase()}. Your next pack is available ${new Date(claimState.nextAt!).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" })}.`}
      </p>
      {claimState.packId && (
        <button onClick={() => onOpen(claimState.packId!, claimState.opened)}>
          {claimState.opened ? "View saved pack" : "Open saved pack"}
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
      {claimState.canClaim && (
        <button onClick={claim} disabled={busy}>
          {busy ? "Claiming…" : "Claim daily pack"}
        </button>
      )}
      {error && <p role="status">{error}</p>}
    </section>
  );
}
