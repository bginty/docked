"use client";
import { useState, useEffect } from "react";

type Weekly = {
  enabled: boolean;
  member: string;
  canClaim: boolean;
  nextAt: string | null;
  serverTime: string;
  packId: string | null;
  sport: string | null;
  opened: boolean;
};
const endpoint = "/api/rewards/weekly";

export function WeeklyCoreReward({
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
  const [weekly, setWeekly] = useState<Weekly | null>(null);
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
            setWeekly(null);
            setError("");
          }
          return;
        }
        if (!response.ok) throw Error();
        const state: Weekly = await response.json();
        if (controller.signal.aborted) return;
        if (state.enabled && state.member !== member)
          throw Error("Account changed");
        setWeekly(state);
        setError("");
      } catch {
        if (!controller.signal.aborted)
          setError("Weekly pack status is unavailable.");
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
    if (!weekly?.enabled || weekly.canClaim || !weekly.nextAt) return;
    const delay = Date.parse(weekly.nextAt) - Date.parse(weekly.serverTime);
    if (!Number.isFinite(delay)) return;
    const timer = setTimeout(
      () => setRevision((n) => n + 1),
      Math.max(1000, delay + 200),
    );
    return () => clearTimeout(timer);
  }, [weekly]);
  if (!weekly?.enabled || weekly.member !== member) {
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
          Retry weekly pack
        </button>
      </p>
    );
  }

  async function claim() {
    if (!weekly || !weekly.canClaim || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedMember: weekly.member,
          sport,
          previous: weekly.packId,
        }),
      });
      if (!response.ok) throw Error();
      const result = await response.json();
      if (result.member !== member || !result.claimedPack?.id) throw Error();
      setWeekly(result);
      setRecovered(
        result.claimedPack.id === result.packId ? null : result.claimedPack,
      );
      // The claim has committed. The cached pack list may refresh independently.
      void onClaimed?.().catch(() => undefined);
    } catch {
      setError(
        "Checking whether your weekly pack was claimed. You can retry safely.",
      );
      setRevision((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel" aria-label="Weekly Core pack">
      <h3>Weekly Core pack</h3>
      <p>
        {weekly.canClaim
          ? `Choose your sport and claim nine free ${sport.toUpperCase()} Core cards. Your next pack is available seven days after you claim.`
          : `Claimed for ${weekly.sport?.toUpperCase()}. Your next pack is available ${new Date(weekly.nextAt!).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" })}.`}
      </p>
      {weekly.packId && (
        <button onClick={() => onOpen(weekly.packId!, weekly.opened)}>
          {weekly.opened ? "View weekly pack" : "Open weekly pack"}
        </button>
      )}
      {recovered && recovered.id !== weekly.packId && (
        <p role="status">
          Your earlier claim was saved.{" "}
          <button onClick={() => onOpen(recovered.id, recovered.opened)}>
            {recovered.opened ? "View" : "Open"} saved{" "}
            {recovered.sport.toUpperCase()} pack
          </button>
        </p>
      )}
      {weekly.canClaim && (
        <button onClick={claim} disabled={busy}>
          {busy ? "Claiming…" : "Claim weekly pack"}
        </button>
      )}
      {error && <p role="status">{error}</p>}
    </section>
  );
}
