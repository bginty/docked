"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";
import type { Participant } from "@/core/australian-rounds";
import type { StandingRound } from "@/core/standings";

export function useGameDay(
  initial: StandingRound[] = [],
  endpoint = "/api/fantasy/standings",
  readOnMount = true,
  includeTeams = false,
) {
  const [rounds, setRounds] = useState(initial);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(initial.length > 0);
  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    let disposed = false;
    let active = false;
    const controller = new AbortController();
    async function read() {
      if (active || document.hidden) return;
      active = true;
      if (includeTeams) setRefreshing(true);
      try {
        const response = await boundedFetch(endpoint, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (includeTeams && !disposed && (response.status === 401 || response.status === 403)) {
          setParticipants([]);
          setRounds([]);
          setLoaded(false);
          throw Error("Check your account and try again.");
        }
        const body = await response.json();
        if (!response.ok)
          throw Error(body.error || "Scores unavailable. Try again.");
        if (!Array.isArray(body.rounds) || (includeTeams && !Array.isArray(body.participants)))
          throw Error("Scores unavailable. Try again.");
        if (!disposed) {
          if (includeTeams) setParticipants(body.participants);
          setRounds(body.rounds);
          setError("");
          setLoaded(true);
        }
      } catch (e) {
        if (!disposed)
          setError(e instanceof Error ? e.message : "Scores unavailable.");
      } finally {
        active = false;
        if (includeTeams && !disposed) setRefreshing(false);
      }
    }
    refresh.current = () => void read();
    if (readOnMount) void read();
    const timer = setInterval(read, 30000);
    const resume = () => void read();
    window.addEventListener("focus", resume);
    window.addEventListener("docked-app-resume", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      disposed = true;
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", resume);
      window.removeEventListener("docked-app-resume", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [endpoint, readOnMount, includeTeams]);
  return {
    rounds,
    participants,
    refreshing,
    error,
    loaded,
    retry: useCallback(() => refresh.current(), []),
  };
}
