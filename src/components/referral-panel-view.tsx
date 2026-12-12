"use client";
import { sportDisplayName } from "@/core/customer-sports";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { packShopHref } from "@/core/pack-presentation";
import type { PublicSport } from "@/core/public-customer";
import {
  isStandardReferral,
  referralPackSizes,
  referralStandardOdds,
  referralWheel,
  type ReferralPanel,
} from "@/core/referral-rewards";
import styles from "./referral-panel-view.module.css";

const colors = ["#1665b7", "#7546a7", "#955619"];
type Prize = {
  id: string;
  count: number;
  sport: PublicSport;
  type: "STANDARD" | "CORE";
  slot: number | null;
};
async function request<T>(body: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/member/referral-rewards", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
    cache: "no-store",
  });
  if (!response.ok) throw Error();
  return response.json();
}

export function ReferralPanelView({ sport, earnedOnly = false }: { sport: PublicSport; earnedOnly?: boolean }) {
  const [panel, setPanel] = useState<ReferralPanel>();
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  const [lastPrize, setLastPrize] = useState<Prize>();
  const [orientation, setOrientation] = useState(0);
  const [shownWeights, setShownWeights] = useState<number[]>();
  const pending = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    request<ReferralPanel>({ action: "panel", sport }, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setPanel(result);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setNotice("Your referral rewards could not be loaded.");
      });
    return () => controller.abort();
  }, [attempt, sport]);

  if (!panel)
    return notice ? (
      <section className="fantasy-panel">
        <h2>Refer a friend</h2>
        <p role="status">{notice}</p>
        <button
          className="fantasy-button"
          onClick={() => {
            setNotice("");
            setAttempt((x) => x + 1);
          }}
        >
          Try again
        </button>
      </section>
    ) : null;
  if (earnedOnly && !lastPrize && (!panel.enabled || (!panel.available && !panel.pending))) {
    return <section className="fantasy-panel"><h2>Earlier rewards</h2><p>You have no earlier rewards to collect.</p></section>;
  }
  if (!panel.enabled) {
    if (!lastPrize) return null;
    return (
      <section className="fantasy-panel" aria-label="Referral result">
        <p role="status">Your {lastPrize.count}-card {lastPrize.type === "STANDARD" ? "Standard" : "Core"} pack is ready.</p>
        <Link href={packShopHref(lastPrize.sport, "mine")}>Open My Packs</Link>
      </section>
    );
  }
  const weights = panel.next?.weights ?? shownWeights ?? panel.weights;
  const segments = referralWheel(weights);
  async function spin() {
    if (!panel?.enabled || !panel.next || pending.current) return;
    pending.current = true;
    setBusy(true);
    setNotice("");
    const ticket = panel.next;
    try {
      const prize = await request<Prize>(panel.automatic ? {
        action: "reveal", spin: ticket.id,
      } : {
        action: "spin",
        sport,
        spin: ticket.id,
      });
      const earnedWheel = referralWheel(ticket.weights);
      const segment =
        prize.slot != null
          ? earnedWheel[prize.slot]
          : earnedWheel.find((s) => s.size === prize.count);
      if (!segment || segment.size !== prize.count) throw Error();
      const middle = (segment.from + segment.to) * 1.8;
      setShownWeights(ticket.weights);
      setOrientation(
        (previous) => Math.ceil(previous / 360) * 360 + 720 - middle,
      );
      setLastPrize(prize);
      setPanel((previous) =>
        previous?.enabled
          ? {
              ...previous,
              next: null,
              available: Math.max(0, previous.available - 1),
            }
          : previous,
      );
      setAttempt((x) => x + 1);
    } catch {
      setNotice(
        "We couldn’t confirm your spin. Try again to recover the same result, or check My Packs.",
      );
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }
  const nextWeights = weights;
  return (
    <section className={`fantasy-panel ${styles.panel}`}>
      <header>
        <h2>Refer a friend</h2>
        <p>
          {panel.code && !earnedOnly
            ? "Earn one free spin for each eligible referral that qualifies before the promotion closes. No purchase required."
            : "You can collect your earned referral packs here."}{" "}
          {panel.automatic && panel.code && !earnedOnly && <>New invites earn packs for {sportDisplayName(sport)}. </>}
          <Link href="/rewards">Referral rules and privacy</Link>
        </p>
      </header>
      {panel.code && !earnedOnly && <div className={styles.invite}>
        <code>{panel.code}</code>
        <button
          className="fantasy-button"
          onClick={async () => {
            const url = new URL("/app/signup", window.location.origin);
            if (!panel.code) return;
            url.searchParams.set("ref", panel.code);
            if (panel.campaignVersion) url.searchParams.set("campaign", panel.campaignVersion);
            try {
              await navigator.clipboard.writeText(url.href);
              setNotice("Invite link copied.");
            } catch {
              setNotice("Share the code shown above with your friend.");
            }
          }}
        >
          Copy invite link
        </button>
      </div>}
      <div className={styles.rewards}>
        <div aria-hidden="true" className={styles.pointer}>
          <div
            className={styles.wheel}
            style={{
              backgroundImage: `conic-gradient(${segments.map((s) => `${colors[referralPackSizes.indexOf(s.size)]} ${s.from}% ${s.to}%`).join(",")})`,
              transform: `rotate(${orientation}deg)`,
            }}
          >
            {segments.map((s) => (
              <span
                key={s.from}
                style={{
                  transform: `rotate(${(s.from + s.to) * 1.8}deg) translateY(-36px) rotate(${-(s.from + s.to) * 1.8}deg)`,
                }}
              >
                {s.size}
              </span>
            ))}
          </div>
        </div>
        <div>
          <strong>
            {panel.available} free {panel.available === 1 ? "spin" : "spins"}
          </strong>
          <p>
            {sportDisplayName(panel.next?.sport ?? sport)}{" "}
            {isStandardReferral(nextWeights) ? "Standard" : "Core"} packs
          </p>
          <p>
            {isStandardReferral(nextWeights)
              ? referralStandardOdds
              : referralPackSizes
                  .map(
                    (size, i) =>
                      nextWeights[i] > 0 &&
                      `${size} ${size === 1 ? "card" : "cards"} · ${nextWeights[i] / 100}%`,
                  )
                  .filter(Boolean)
                  .join(" / ")}
          </p>
          <button
            type="button"
            className="fantasy-button"
            disabled={busy || !panel.next}
            onClick={spin}
          >
            {busy ? "Spinning…" : panel.automatic ? "Reveal awarded pack" : "Use free spin"}
          </button>
          {Boolean(panel.pending) && <p role="status">Your referral qualified. Your pack is being prepared.</p>}
        </div>
      </div>
      {lastPrize && (
        <p role="status">
          You won a {lastPrize.count}-card {sportDisplayName(lastPrize.sport)}{" "}
          {lastPrize.type === "STANDARD" ? "Standard pack." : "Core pack."}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <Link href={packShopHref(lastPrize?.sport ?? sport, "mine")}>
        Open My Packs
      </Link>
    </section>
  );
}
