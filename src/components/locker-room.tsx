"use client";
import { useEffect, useRef, useState } from "react";
import {
  channels,
  emojis,
  loungeGuidelines,
  type LoungeChannel,
  type LoungeMessage,
} from "@/core/locker-room";
import type { AwardedCard } from "@/core/pack-opening";
import { CollectibleViewer } from "./collectible-viewer";
import { FantasyCardArtwork } from "./fantasy-card-artwork";
import { WebPushSettings } from "./web-push-settings";
import styles from "./locker-room.module.css";

type Preferences = {
  guidelines: string;
  announcement: "anonymous" | "off" | "named";
  replies: boolean;
  rare_pulls: boolean;
  community: boolean;
};
type Page = {
  viewer: string;
  unread: string[];
  warning: string | null;
  messages: LoungeMessage[];
  more: boolean;
  preferences: Preferences | null;
};
async function command(action: string, input: unknown) {
  const response = await fetch("/api/locker-room", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, input }),
  });
  const value = await response.json();
  if (!response.ok) throw Error(value.error || "Please try again.");
  return value;
}
export function LockerRoom({
  channel,
  initial,
  sharedCard,
  focus,
}: {
  channel: LoungeChannel;
  initial: Page;
  sharedCard?: string;
  focus?: string;
}) {
  const [rows, setRows] = useState(initial.messages),
    [more, setMore] = useState(initial.more),
    [error, setError] = useState(""),
    [pending, setPending] = useState(false);
  const [reply, setReply] = useState<LoungeMessage | null>(null),
    [body, setBody] = useState(""),
    [cardId, setCardId] = useState(sharedCard);
  const [unread, setUnread] = useState(initial.unread);
  const pageAnchor = useRef(focus ? "&focus=" + encodeURIComponent(focus) : "");
  const acknowledged = useRef("");
  const [safety, setSafety] = useState<LoungeMessage | null>(null),
    [reason, setReason] = useState("spam"),
    [warning, setWarning] = useState(initial.warning);
  const [viewer, setViewer] = useState<AwardedCard | null>(null),
    [newMessages, setNew] = useState(false),
    [connected, setConnected] = useState(false);
  const [agreed, setAgreed] = useState(
    initial.preferences?.guidelines === loungeGuidelines,
  );
  const [prefs, setPrefs] = useState(initial.preferences),
    [options, setOptions] = useState(!initial.preferences);
  const [announcement, setAnnouncement] = useState<Preferences["announcement"]>(
    initial.preferences?.announcement ?? "anonymous",
  );
  const [replies, setReplies] = useState(initial.preferences?.replies ?? false),
    [rare, setRare] = useState(initial.preferences?.rare_pulls ?? false),
    [community, setCommunity] = useState(
      initial.preferences?.community ?? false,
    );
  const box = useRef<HTMLDivElement>(null),
    key = useRef<string | null>(null),
    latest = useRef(rows.at(-1)?.id),
    refresh = useRef<() => void>(() => {}),
    bottom = useRef(true);
  useEffect(() => {
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined,
      events: EventSource | undefined,
      running = false,
      queued = false;
    const sync = async () => {
      if (stop.signal.aborted || document.hidden) return;
      if (running) {
        queued = true;
        return;
      }
      running = true;
      try {
        const r = await fetch(
          "/api/locker-room?channel=" + channel + pageAnchor.current,
          { signal: stop.signal, cache: "no-store" },
        );
        if (!r.ok) {
          if ([401, 403, 404].includes(r.status)) {
            setRows([]);
            setReply(null);
            setViewer(null);
            setPrefs(null);
          }
          throw Error("Lounge access unavailable.");
        }
        const page: Page = await r.json();
        if (stop.signal.aborted) return;
        const end = page.messages.at(-1)?.id;
        // Replace the visible page to apply blocks/removals, including while reconnecting.
        setRows(page.messages);
        setMore(page.more);
        setWarning(page.warning);
        setUnread(page.unread);
        setPrefs(page.preferences);
        setError("");
        if (
          !pageAnchor.current &&
          end &&
          bottom.current &&
          acknowledged.current !== end
        ) {
          acknowledged.current = end;
          void command("seen", { id: end }).catch(() => {
            acknowledged.current = "";
          });
        }
        if (latest.current !== end) {
          latest.current = end;
          if (bottom.current)
            requestAnimationFrame(() =>
              box.current?.scrollTo(0, box.current.scrollHeight),
            );
          else setNew(true);
        }
      } catch {
        if (!stop.signal.aborted)
          setError("Could not refresh the Lounge. Reconnecting…");
      } finally {
        running = false;
        if (queued) {
          queued = false;
          schedule();
        }
      }
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void sync(), 160);
    };
    const start = () => {
      events?.close();
      clearTimeout(timer);
      if (document.hidden) return;
      events = new EventSource("/api/locker-room/events?channel=" + channel);
      events.onmessage = (e) => {
        setConnected(true);
        if (pageAnchor.current && e.data === "changed") setNew(true);
        schedule();
      };
      events.onerror = () => setConnected(false);
      schedule();
    };
    refresh.current = schedule;
    start();
    requestAnimationFrame(() =>
      box.current?.scrollTo(0, box.current.scrollHeight),
    );
    document.addEventListener("visibilitychange", start);
    window.addEventListener("online", start);
    return () => {
      stop.abort();
      clearTimeout(timer);
      events?.close();
      document.removeEventListener("visibilitychange", start);
      window.removeEventListener("online", start);
    };
  }, [channel]);
  async function run(action: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setPending(false);
    }
  }
  const clearDraftKey = () => {
    key.current = null;
  };
  async function older() {
    const first = rows[0];
    if (!first) return;
    const r = await fetch(
      "/api/locker-room?" +
        new URLSearchParams({ channel, before: first.created, id: first.id }),
      { cache: "no-store" },
    );
    if (!r.ok) throw Error("Older messages unavailable.");
    const page: Page = await r.json();
    pageAnchor.current =
      "&" + new URLSearchParams({ before: first.created, id: first.id });
    setRows(page.messages);
    setMore(page.more);
    requestAnimationFrame(() => {
      if (box.current) box.current.scrollTop = 0;
    });
  }
  return (
    <main className={styles.lounge}>
      <header>
        <h1>The Locker Room</h1>
        <button onClick={() => setOptions((v) => !v)} aria-expanded={options}>
          Preferences
        </button>
      </header>
      <nav aria-label="Lounge channels">
        {Object.entries(channels).map(([id, name]) => (
          <a
            key={id}
            aria-current={channel === id ? "page" : undefined}
            href={
              "/fantasy/social?" +
              new URLSearchParams({
                channel: id,
                ...(cardId ? { shareCard: cardId } : {}),
              })
            }
          >
            {name}
            {id !== channel && unread.includes(id) && (
              <span aria-label="unread messages"> ●</span>
            )}
          </a>
        ))}
      </nav>
      {warning && <p role="status">Message from a moderator: {warning}</p>}
      {safety && (
        <section className={styles.options} aria-label="Message safety">
          <h2>Report or block</h2>
          <label>
            Reason{" "}
            <select value={reason} onChange={(e) => setReason(e.target.value)}>
              {["spam", "harassment", "scam", "privacy", "other"].map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          {(["report-message", "report-member", "block"] as const)
            .filter(
              (a) =>
                a === "report-message" ||
                safety.profileId !== "00000000-0000-4000-8000-000000000001",
            )
            .map((a) => (
              <button
                key={a}
                disabled={pending}
                onClick={() =>
                  void run(async () => {
                    await command("safety", {
                      message: safety.id,
                      action: a,
                      reason,
                    });
                    setSafety(null);
                    refresh.current();
                  })
                }
              >
                {a === "block"
                  ? "Block member"
                  : a === "report-message"
                    ? "Report message"
                    : "Report member"}
              </button>
            ))}
          <button onClick={() => setSafety(null)}>Cancel</button>
        </section>
      )}
      {options && (
        <form
          className={styles.options}
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await command("preferences", {
                guidelines: loungeGuidelines,
                announcement,
                replies,
                rarePulls: rare,
                community,
              });
              setOptions(false);
              refresh.current();
            });
          }}
        >
          <p>
            Respect other members. Report harassment, spam, scams or offers to
            transact outside Docked. Share only your own Docked cards.
          </p>
          <label>
            <input
              type="checkbox"
              required
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
            />
            I accept the Lounge community guidelines.
          </label>
          <label>
            When I reveal a Legendary or Icon{" "}
            <select
              value={announcement}
              onChange={(e) =>
                setAnnouncement(e.target.value as Preferences["announcement"])
              }
            >
              <option value="anonymous">Announce anonymously</option>
              <option value="off">Keep my pulls private</option>
              <option value="named">Include my public display name</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={replies}
              onChange={(e) => setReplies(e.target.checked)}
            />
            Reply notifications
          </label>
          <label>
            <input
              type="checkbox"
              checked={rare}
              onChange={(e) => setRare(e.target.checked)}
            />
            Rare pull notifications
          </label>
          <label>
            <input
              type="checkbox"
              checked={community}
              onChange={(e) => setCommunity(e.target.checked)}
            />
            Community announcements
          </label>
          <button disabled={pending || !agreed}>Save preferences</button>
        </form>
      )}
      {options && <WebPushSettings lounge />}
      <div
        className={styles.timeline}
        ref={box}
        onScroll={() => {
          const n = box.current;
          if (n) {
            bottom.current = n.scrollHeight - n.scrollTop - n.clientHeight < 80;
            if (bottom.current) setNew(false);
          }
        }}
      >
        {more && (
          <button disabled={pending} onClick={() => void run(older)}>
            Older messages
          </button>
        )}
        {!rows.length && <p>No messages yet in {channels[channel]}.</p>}
        {rows.map((m) => (
          <article
            data-pull={m.announcement || undefined}
            id={"message-" + m.id}
            key={m.id}
          >
            <header>
              <strong>{m.important?"Community announcement · ":""}{m.displayName}</strong>
              <time dateTime={m.created}>
                {new Date(m.created).toLocaleTimeString("en-AU", {
                  hour: "2-digit",
                  minute: "2-digit",
                  timeZone: "Australia/Sydney",
                  timeZoneName: "short",
                })}
              </time>
            </header>
            {m.replyTo && (
              <small>
                Reply to{" "}
                {rows.find((r) => r.id === m.replyTo)?.displayName ??
                  "an earlier message"}
              </small>
            )}
            {m.body && <p>{m.body}</p>}
            {m.card && (
              <button
                className={styles.card}
                aria-label={"Open shared " + m.card.name}
                onClick={() => setViewer(m.card)}
              >
                <FantasyCardArtwork card={m.card} faceOnly />
                <span>Shared at reveal or from collection</span>
              </button>
            )}
            <footer>
              <button onClick={() => setSafety(m)}>Report or block</button>
              <button
                onClick={() => {
                  setReply(m);
                  clearDraftKey();
                }}
              >
                Reply
              </button>
              {emojis.map((emoji) => {
                const r = m.reactions.find((v) => v.emoji === emoji);
                return (
                  <button
                    key={emoji}
                    disabled={pending || !prefs}
                    aria-pressed={!!r?.mine}
                    onClick={() =>
                      void run(async () => {
                        await command("reaction", {
                          messageId: m.id,
                          emoji,
                          selected: !r?.mine,
                        });
                        refresh.current();
                      })
                    }
                  >
                    {emoji} {r?.total || ""}
                  </button>
                );
              })}
            </footer>
          </article>
        ))}
      </div>
      {(newMessages || pageAnchor.current) && (
        <button
          onClick={() => {
            pageAnchor.current = "";
            bottom.current = true;
            setNew(false);
            refresh.current();
          }}
        >
          {newMessages ? "New messages ↓" : "Latest messages"}
        </button>
      )}
      <form
        className={styles.composer}
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const slot =
              "docked:lounge:pending:" + initial.viewer + ":" + channel;
            const buffer = await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(
                JSON.stringify([
                  channel,
                  body.trim(),
                  reply?.id ?? null,
                  cardId ?? null,
                ]),
              ),
            );
            const fingerprint = Array.from(new Uint8Array(buffer), (b) =>
              b.toString(16).padStart(2, "0"),
            ).join("");
            try {
              const saved = JSON.parse(sessionStorage.getItem(slot) ?? "null");
              if (
                saved?.fingerprint === fingerprint &&
                typeof saved.id === "string"
              )
                key.current = saved.id;
            } catch {
              /* In-memory recovery remains available when browser storage is disabled. */
            }
            key.current ??= crypto.randomUUID();
            try {
              sessionStorage.setItem(
                slot,
                JSON.stringify({ fingerprint, id: key.current }),
              );
            } catch {}
            await command("send", {
              channel,
              requestId: key.current,
              body,
              replyTo: reply?.id ?? null,
              cardId: cardId ?? null,
            });
            try {
              sessionStorage.removeItem(slot);
            } catch {}
            setBody("");
            setReply(null);
            setCardId(undefined);
            key.current = null;
            bottom.current = true;
            refresh.current();
          });
        }}
      >
        {reply && (
          <button
            type="button"
            onClick={() => {
              setReply(null);
              clearDraftKey();
            }}
          >
            Reply to {reply.displayName} ×
          </button>
        )}
        {cardId && (
          <button
            type="button"
            onClick={() => {
              setCardId(undefined);
              clearDraftKey();
            }}
          >
            Selected Docked card ×
          </button>
        )}
        <label>
          Message {channels[channel]}
          <textarea
            rows={2}
            value={body}
            maxLength={500}
            onChange={(e) => {
              setBody(e.target.value);
              clearDraftKey();
            }}
          />
        </label>
        <button disabled={pending || !prefs || !(body.trim() || cardId)}>
          Send
        </button>
      </form>
      {!connected && <small role="status">Connecting to live messages…</small>}
      {error && <p role="alert">{error}</p>}
      {viewer && (
        <CollectibleViewer
          card={viewer}
          onClose={() => setViewer(null)}
          historical
        />
      )}
    </main>
  );
}
