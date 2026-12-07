"use client";
import { useEffect, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";
import { averageLabel } from "@/core/average-score";
import { rarityRule } from "@/core/card-rarity";
import { displayedPoints, type BoardPlayer, type RoundCardDetail } from "@/core/gridiron-rounds";
import type { NflMode } from "@/core/nfl-seven";
import { CollectibleFace } from "./collectible-face";
import { FantasySheet } from "./fantasy-sheet";

export function GridironPlayerCard({ player, week, mode, onClose, replacement }: {
  player: BoardPlayer;
  week: number;
  mode: NflMode;
  onClose: () => void;
  replacement?: { week: number; choose: () => void };
}) {
  const [back, setBack] = useState(false);
  const [detail, setDetail] = useState<RoundCardDetail>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    const query = new URLSearchParams({ mode, week: String(week), slot: player.slot });
    boundedFetch("/api/gridiron-rounds?" + query, { signal: ctl.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const result: RoundCardDetail = await res.json();
        if (!ctl.signal.aborted) setDetail(result);
      })
      .catch(() => { if (!ctl.signal.aborted) setFailed(true); });
    return () => ctl.abort();
  }, [mode, week, player.slot, attempt]);

  const points = detail ? detail.points : player.points;
  const total = points == null ? "Pending" : displayedPoints(points) + " pts";
  const face = {
    ...player, sport: "nfl", team: player.team ?? undefined,
    serial: detail?.serial ?? undefined, max_supply: rarityRule(player.tier).lifetimeCap ?? undefined,
    colour: detail?.colour ?? undefined, accentColour: detail?.accentColour ?? undefined,
    verifiedJerseyNumber: detail?.verifiedJerseyNumber,
  };
  return (
    <FantasySheet title={player.name} className="gr-player-sheet" historyEntry onClose={onClose}>
      <div className="gr-player-heading"><span>Round {week} · {player.slot}</span><strong>{total}</strong></div>
      {back ? (
        <section className="gr-stat-back" aria-label={`Round ${week} statistics`}>
          <h3>Round {week} scoring</h3>
          {failed ? <p role="alert">Round details couldn’t load. <button type="button" onClick={() => { setFailed(false); retry(n => n + 1); }}>Retry</button></p>
            : !detail ? <p role="status">Loading round details…</p>
            : detail.points == null ? <p>Postgame score pending.</p>
            : <>
              {detail.parts == null ? <p>A stat breakdown hasn’t been published for this round yet.</p>
                : detail.parts.length ? <table>
                  <thead><tr><th scope="col">Statistic</th><th scope="col">Total</th><th scope="col">Base pts</th></tr></thead>
                  <tbody>{detail.parts.map(part => <tr key={part.statistic}>
                    <th scope="row">{part.statistic.replaceAll("_", " ")}</th>
                    <td>{part.quantity}</td><td>{displayedPoints(part.centipoints)}</td>
                  </tr>)}</tbody>
                </table> : <p>No scoring stats recorded in this game.</p>}
              <dl><div><dt>Base points</dt><dd>{displayedPoints(detail.base)}</dd></div>
                <div><dt>{rarityRule(player.tier).label} multiplier</dt><dd>{(player.tenths / 10).toFixed(1)}×</dd></div>
                <div><dt>Points earned</dt><dd>{total}</dd></div></dl>
            </>}
          <p>{averageLabel(player.averageScore)}</p>
        </section>
      ) : (
        <button className="gr-full-face" type="button" aria-label={`Flip ${player.name} to Round ${week} stats`} onClick={() => setBack(true)}>
          <CollectibleFace card={face} appliedMultiplier={player.tenths / 10} variant="detailed" />
        </button>
      )}
      <button className="gr-flip" type="button" aria-pressed={back} onClick={() => setBack(value => !value)}>
        {back ? "Show card front" : `Flip to Round ${week} stats`}
      </button>
      {replacement && <button type="button" className="gr-change" onClick={replacement.choose}>
        Change {player.slot} for Round {replacement.week}
      </button>}
    </FantasySheet>
  );
}
