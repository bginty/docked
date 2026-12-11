"use client";
import { ChatAvatar } from "./chat-avatar";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { directChatHref } from "@/core/direct-chat-link";
import { boundedFetch } from "@/core/bounded-request";
import { channels, type LoungeChannel, type LoungePresence } from "@/core/locker-room";
import styles from "./locker-room.module.css";

export function useLoungePresence(viewer: string, channel: LoungeChannel | null, enabled = true) {
  const [presence, setPresence] = useState<LoungePresence | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const stop = new AbortController();
    let loading = false;
    async function visit() {
      if (document.hidden || loading) return;
      loading = true;
      try {
        const response = await boundedFetch("/api/locker-room", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "presence", input: { channel } }), signal: stop.signal,
        });
        const data: LoungePresence | null = response.ok ? await response.json() : null;
        if (!stop.signal.aborted) setPresence(data?.viewer === viewer && data.counts && Array.isArray(data.members) ? data : null);
      } catch {
        if (!stop.signal.aborted) setPresence(null);
      } finally { loading = false; }
    }
    void visit();
    const interval = setInterval(visit, 40000);
    document.addEventListener("visibilitychange", visit);
    window.addEventListener("online", visit);
    return () => {
      stop.abort();
      clearInterval(interval);
      document.removeEventListener("visibilitychange", visit);
      window.removeEventListener("online", visit);
    };
  }, [channel, viewer, enabled]);
  return presence?.viewer === viewer ? presence : null;
}

export function PresenceList({ presence, room, mention }: {
  presence: LoungePresence | null; room?: LoungeChannel; mention?: (handle: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const members = presence?.members.filter(m => !room || m.room === room) ?? [];
  const count = presence && (room ? presence.counts[room] : Object.values(presence.counts).reduce((a, b) => a + b, 0));
  return <>
    <button type="button" className={styles.peopleButton} onClick={() => dialog.current?.showModal()} aria-haspopup="dialog">
      <i className={styles.onlineDot} data-active={!!count} />{count === null ? "Members" : count + " online"}
      <span className={styles.avatarStack} aria-hidden="true">{members.slice(0, 3).map(m =>
        <span key={m.handle}><ChatAvatar name={m.name} url={m.avatarUrl} size={26} /></span>)}</span><span aria-hidden="true">›</span>
    </button>
    <dialog ref={dialog} className={styles.peopleDialog} aria-label="Online members">
      <header><div><h2>Online members</h2><small>{room ? channels[room] : "The Locker Room"} · Active in the last 90 seconds</small></div>
        <button type="button" onClick={() => dialog.current?.close()} aria-label="Close member list">×</button></header>
      {presence ? <>{members.length ? <ul>{members.map(m => <li key={m.handle}>
        <ChatAvatar name={m.name} url={m.avatarUrl} />
        <span><strong>{m.chatPeer && m.chatPeer !== presence.viewer
          ? <Link className={styles.authorLink} prefetch={false} href={directChatHref(m.chatPeer)}
              aria-label={"Message @" + m.handle} onClick={() => dialog.current?.close()}>{m.name}</Link>
          : m.name}</strong><small>@{m.handle}{!room && m.room ? " · " + channels[m.room] : ""}</small></span>
        {mention && <button aria-label={"Mention " + m.handle} onClick={() => { dialog.current?.close(); mention(m.handle); }}>@</button>}
      </li>)}</ul> : <p>No members are active here right now.</p>}
      {count !== null && members.length < count && <p>Showing the 50 most recently active members per room.</p>}</>
      : <p>Member activity is unavailable. It refreshes automatically.</p>}
    </dialog>
  </>;
}
