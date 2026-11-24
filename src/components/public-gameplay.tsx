"use client";
import { PublicClubhouse } from "./public-clubhouse";
import { plannedWeeklyPrizePacks } from "@/core/weekly-prize-plans";
import { PersonalTeam } from "./personal-team";
import Link from "next/link";
import { useEffect, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";
import type { PublicSport } from "@/core/public-customer";
import type { SandboxState } from "@/core/sport-sandbox";
import type { StandingRound } from "@/core/standings";
import { SportSandbox } from "./sport-sandbox";
import { CompetitionResults } from "./competition-results";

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
  if (error)
    return (
      <section className="fantasy-panel">
        <h1>{sport.toUpperCase()} Play</h1>
        <p role="alert">
          Your competitions could not load. Check your account eligibility and
          try again.
        </p>
        <button onClick={() => setAttempt((n) => n + 1)}>Retry</button>
      </section>
    );
  if (!state)
    return <p role="status">Loading {sport.toUpperCase()} competitionsâ€¦</p>;
  if (!state.competitions.length) return <p>No competition rounds are open.</p>;
  return (
    <SportSandbox
      initial={state}
      privateBeta
      publicCustomer
      apiPath={apiPath}
    />
  );
}

function PublicRankings({ sport }: { sport: PublicSport }) {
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
        if (!controller.signal.aborted) setRounds(data.rounds);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [endpoint, attempt]);
  if (rounds?.length)
    return (
      <CompetitionResults
        sport={sport}
        refreshEndpoint={endpoint}
        seasonAggregationEnabled={false}
        rounds={[]}
        standings={[]}
        records={[]}
        weekly={rounds}
      />
    );
  return (
    <section className="fantasy-panel">
      <h1>{sport.toUpperCase()} rankings</h1>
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
      <Link href={`/fantasy/prizes?sport=${sport}`}>Weekly prizes</Link>
    </section>
  );
}

export function PublicGameplay(props: {
  sport: PublicSport;
  surface: "play" | "results" | "prizes";
}) {
  if (props.surface === "results")
    return <PublicRankings key={props.sport} sport={props.sport} />;
  if (props.surface === "prizes")
    return (
      <section className="fantasy-panel">
        <h1>{props.sport.toUpperCase()} weekly prizes</h1>
        <p>No prize round is open. Practice results do not earn packs.</p>
        <h2>Planned weekly prizes</h2>
        <dl>
          {plannedWeeklyPrizePacks(props.sport).map(({ place, pack }) => (
            <div key={place}>
              <dt>{place}</dt>
              <dd>{pack}</dd>
            </div>
          ))}
        </dl>
        <p>Dates and eligibility will appear here when a prize round is scheduled.</p>
        <Link href={`/fantasy/results?sport=${props.sport}`}>
          View rankings
        </Link>
      </section>
    );
  return (
    <>
      <PublicClubhouse sport={props.sport} />
      <PersonalTeam sport={props.sport} />
      <CompetitionWorkspace sport={props.sport} />
    </>
  );
}
