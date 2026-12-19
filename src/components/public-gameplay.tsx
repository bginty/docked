"use client";
import { sportDisplayName } from "@/core/customer-sports";
import { PublicClubhouse } from "./public-clubhouse";
import { OpeningRoundPrizes } from "./opening-round-prizes";
import { PersonalTeam } from "./personal-team";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AustralianLeaderboard } from "./australian-round-room";
import type { AustralianSport } from "@/core/australian-rounds";
import { useGameDay } from "./use-game-day";
import { sportStandingRounds } from "@/core/sport-standings";
import { boundedFetch } from "@/core/bounded-request";
import type { PublicSport } from "@/core/public-customer";
import type { SandboxState } from "@/core/sport-sandbox";
import type { StandingRound } from "@/core/standings";
import { SportSandbox } from "./sport-sandbox";
import { CompetitionResults, CompetitionResultsView } from "./competition-results";
import { gridironEnabled } from "@/core/gridiron-rounds";
import dynamic from "next/dynamic";
const GridironRoundRoom = dynamic(() => import("./gridiron-round-room").then(m => m.GridironRoundRoom));

function CompetitionWorkspace({ sport }: { sport: PublicSport }) {
  const [state, setState] = useState<SandboxState | null>(null);
  const [error, setError] = useState(false),
    [attempt, setAttempt] = useState(0);
  const apiPath = `/api/public-gameplay?sport=${sport}`;
  useEffect(() => {
    const controller = new AbortController();
    let disposed = false;
    setState(null);
    setError(false);
    void boundedFetch(apiPath, { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error("Unavailable");
        const next = (await r.json()).state as SandboxState;
        if (next?.sport !== sport) throw Error("Sport mismatch");
        if (!disposed) setState(next);
      })
      .catch(() => {
        if (!disposed) setError(true);
      });
    return () => {
      disposed = true;
      controller.abort();
    };
  }, [apiPath, sport, attempt]);
  const published = useMemo(() => state ? sportStandingRounds({
    ...state,
    competitions: state.competitions.filter(c => c.fixture_kind === "verified"),
  }) : [], [state]);
  return (
    <>
      <PersonalTeam sport={sport} rounds={published} />
      {error ? (
        <p role="alert">
          Your competitions could not load. Check your account eligibility and try again.{" "}
          <button onClick={() => setAttempt((n) => n + 1)}>Retry</button>
        </p>
      ) : !state ? <p role="status">Loading {sportDisplayName(sport)} competitions…</p>
        : state.competitions.length ? (
          <SportSandbox initial={state} privateBeta publicCustomer apiPath={apiPath} />
        ) : sport === "nfl" ? <p>No competition rounds are open.</p> : null}
    </>
  );
}

function AustralianRankings({ sport }: { sport: AustralianSport }) {
  const live = useGameDay([], `/api/public-gameplay?sport=${sport}&view=standings`, true, true);
  return (
    <>
      <AustralianLeaderboard
        sport={sport}
        rounds={live.rounds}
        participants={live.participants}
        busy={!live.loaded}
        refreshing={live.refreshing}
        failed={!!live.error}
        refresh={live.retry}
      />
      {!!live.rounds.length && (
        <details className="fantasy-panel">
          <summary>Published round details</summary>
          <CompetitionResultsView sport={sport} usernames live={live}
            seasonAggregationEnabled={false} rounds={[]} standings={[]} records={[]} />
        </details>
      )}
    </>
  );
}

function PublicRankings({ sport }: { sport: "nfl" }) {
  const [rounds, setRounds] = useState<StandingRound[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const endpoint = `/api/public-gameplay?sport=${sport}&view=standings`;
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    setRounds(null);
    void boundedFetch(endpoint, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw Error("Rankings unavailable");
        const data = await response.json();
        if (!Array.isArray(data.rounds)) throw Error("Invalid standings");
        if (!controller.signal.aborted) {
          setRounds(data.rounds);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [endpoint, attempt, sport]);
  if (rounds?.length)
    return (
      <CompetitionResults
        sport={sport}
        usernames
        freshWeeklyFrom={endpoint}
        seasonAggregationEnabled={false}
        rounds={[]}
        standings={[]}
        records={[]}
        weekly={rounds}
      />
    );
  return (
    <section className="fantasy-panel">
      <h1>{sportDisplayName(sport)} leaderboard</h1>
      {failed ? (
        <>
          <p role="alert">Rankings could not be loaded.</p>
          <button onClick={() => setAttempt((n) => n + 1)}>Retry</button>
        </>
      ) : rounds ? (
        <p>
          There are no published scored rounds. Practice teams stay private.
        </p>
      ) : (
        <p role="status">Loading rankings…</p>
      )}
      <Link href={`/fantasy/prizes?sport=${sport}`}>Prizes</Link>
    </section>
  );
}

export function PublicGameplay(props: {
  sport: PublicSport;
  surface: "play" | "results" | "prizes";
}) {
  if (props.surface === "prizes")
    return <OpeningRoundPrizes sport={props.sport} />;
  const gridiron = props.sport === "nfl" && gridironEnabled();
  if (props.surface === "results")
    return gridiron ? (
      <GridironRoundRoom leaderboard />
    ) : props.sport !== "nfl" ? (
      <AustralianRankings key={props.sport} sport={props.sport} />
    ) : (
      <PublicRankings key={props.sport} sport={props.sport} />
    );
  return (
    <>
      <PublicClubhouse sport={props.sport} />
      <div id="play-competition-label" className="play-competition-label">
        Choose a competition
      </div>
      {gridiron ? (
        <GridironRoundRoom leaderboard={false} />
      ) : (
        <CompetitionWorkspace key={props.sport} sport={props.sport} />
      )}
    </>
  );
}
