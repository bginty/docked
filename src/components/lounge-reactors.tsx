"use client";
import { useEffect, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";

export function LoungeReactors({ message, emoji }: { message: string; emoji: string }) {
  const [names, setNames] = useState<string[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [after, setAfter] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    const abort = new AbortController();
    const params = new URLSearchParams({scope: "reactions", message, emoji});
    if (after) params.set("after", after);
    setStatus("loading");
    void (async () => {
      try {
        const response = await boundedFetch("/api/locker-room?" + params, {cache: "no-store", signal: abort.signal});
        if (!response.ok) throw Error();
        const page: { names: string[]; next: string | null } = await response.json();
        if (abort.signal.aborted) return;
        setNames(previous => after ? [...previous, ...page.names] : page.names);
        setNext(page.next);
        setStatus("ready");
      } catch {
        if (!abort.signal.aborted) setStatus("error");
      }
    })();
    return () => abort.abort();
  }, [message, emoji, after, attempt]);
  return <section aria-label="Members who reacted">
    <strong>{emoji === "👍" ? "Liked by" : `Reacted with ${emoji}`}</strong>
    {names.length > 0 && <ul>{names.map((name, index) => <li key={index}>{name}</li>)}</ul>}
    {status === "loading" && <p role="status">Loading names…</p>}
    {status === "ready" && !names.length && <p>No visible reactions.</p>}
    {status === "error" && <p>Names couldn’t load. <button type="button" onClick={() => setAttempt(n => n + 1)}>Retry</button></p>}
    {status === "ready" && next && <button type="button" onClick={() => setAfter(next)}>Show more</button>}
  </section>;
}
