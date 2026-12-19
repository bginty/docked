"use client";
import { productName } from "../brand/customer-brand";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useState, type ReactNode } from "react";
import { channels, type LoungeChannel } from "@/core/locker-room";
import type { CustomerSport } from "@/core/customer-sports";
import { chooseLoungeForDraft, discardLoungeCard, isLoungeDraftStorageKey, loungeCardHref, pendingLoungeCard, type LoungeCardDraft } from "@/core/lounge-card-link";
import { AppIcon, type AppIconName } from "./app-icon";
import { PresenceList, useLoungePresence } from "./lounge-presence";
import styles from "./locker-room.module.css";

const MyTradeChats = dynamic(() => import("./my-trade-chats").then(module => module.MyTradeChats));
const DirectChats = dynamic(() => import("./direct-chats").then(module => module.DirectChats));

const rooms: { id: LoungeChannel; description: string; icon: AppIconName }[] = [
  { id: "main", description: "Card pulls and trades", icon: "community" },
  { id: "nfl", description: "Touchdowns, lineups and trades", icon: "nfl" },
  { id: "afl", description: "Aussie Rules talk and player cards", icon: "afl" },
  { id: "nrl", description: "Match chat and team picks", icon: "nrl" },
];
type Directory = {
  viewer: string; unread: string[];
  announcement: { id: string; body: string } | null;
  mentions: { id: string; channel: LoungeChannel; body: string }[];
};
function roomHref(room: LoungeChannel, message?: string) {
  return "/fantasy/social?channel=" + room + (message ? "&focus=" + message + "#message-" + message : "");
}
function DirectoryHeader({ description }: { description: string }) {
  return <header className={styles.directoryHero}>
    <span className={styles.roomIcon}><AppIcon name="community" /></span>
    <div><h1>Lounge</h1><p>{description}</p></div>
  </header>;
}

function RoomTile({ room, href, children, onChoose }: { room: typeof rooms[number]; href: string; children?: ReactNode; onChoose?: () => void }) {
  return <Link prefetch={false} href={href} onClick={onChoose} data-room={room.id} className={styles.roomTile}>
    <span className={styles.roomIcon}><AppIcon name={room.icon} /></span>
    <span className={styles.tileInfo}><strong>{channels[room.id]}</strong><span>{room.description}</span>{children}</span>
    <b aria-hidden="true">›</b>
  </Link>;
}

export function LoungeCardRooms({ cardId, sport, member, requestId, unavailable }: {
  cardId: string; sport?: CustomerSport; member?: string; requestId?: string; unavailable?: boolean;
}) {
  useEffect(() => {
    if (unavailable && member && requestId) discardLoungeCard(member, requestId);
  }, [member, requestId, unavailable]);
  if (unavailable) return <main className={styles.directory}>
    <DirectoryHeader description="This card draft has already been posted or is no longer available." />
    <Link href="/fantasy/social">Back to the Lounge</Link>
  </main>;
  return <main className={styles.directory}>
    <DirectoryHeader description="Choose where to post your card." />
    <div className={styles.directoryBody}>
      <h2>Choose a room</h2>
      <nav className={styles.roomList} aria-label="Lounge channels">
        {rooms.filter(room => room.id === "main" || room.id === sport).map(room =>
          <RoomTile key={room.id} room={room} href={loungeCardHref(cardId, sport, room.id, requestId)}
            onChoose={() => { if (member && requestId) chooseLoungeForDraft(member, requestId, room.id); }} />)}
      </nav>
      <Link href={sport ? "/fantasy/cards?sport=" + sport : "/fantasy/cards"} onClick={() => { if (member && requestId) discardLoungeCard(member, requestId); }}>Back to My Cards</Link>
    </div>
  </main>;
}

export function LoungeDirectory({ data, member, tradeChats, showChats, initialPeer, room, focus }: {
  data: Directory; member?: string; tradeChats?: boolean; showChats?: boolean; initialPeer?: string; room?: string; focus?: string;
}) {
  const [draft, setDraft] = useState<LoungeCardDraft | null>(null);
  useEffect(() => {
    if (!member) return;
    let current: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      current?.abort();
      clearTimeout(timer);
      const saved = pendingLoungeCard(member);
      setDraft(null);
      if (!saved) return;
      const controller = new AbortController();
      current = controller;
      timer = setTimeout(() => {
        controller.abort();
        discardLoungeCard(member, saved.requestId);
        setDraft(null);
      }, Math.max(0, saved.expires - Date.now()));
      try {
        const query = new URLSearchParams({ scope: "card-draft", card: saved.id, intent: saved.requestId });
        const response = await fetch("/api/locker-room?" + query, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) return;
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (result.member !== member || result.sport !== saved.sport) {
          discardLoungeCard(member, saved.requestId);
          return;
        }
        if (pendingLoungeCard(member)?.requestId === saved.requestId) setDraft(saved);
      } catch { /* Keep the draft for the next authenticated connection. */ }
    };
    const onStorage = (event: StorageEvent) => { if (isLoungeDraftStorageKey(event.key)) void check(); };
    const onVisible = () => { if (!document.hidden) void check(); };
    void check();
    window.addEventListener("storage", onStorage);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      current?.abort();
      clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [member]);
  const [tab, setTab] = useState<"Lounge" | "My chats" | "Mentions">(showChats ? "My chats" : "Lounge");
  const [showLinkedRoom, setShowLinkedRoom] = useState(!!room || !!initialPeer);
  const presence = useLoungePresence(data.viewer, null, tab === "Lounge");
  return <main className={styles.directory}>
    <DirectoryHeader description="Share pulls, compare teams and talk trades." />
    <div className={styles.directoryBody}>
      {draft && draft.member === member && <div className="card-share-options" aria-label="Card share draft">
        <Link className="pack-control primary" prefetch={false} href={loungeCardHref(draft.id, draft.sport, draft.channel, draft.requestId)}>
          Continue sharing your card
        </Link>
        <button type="button" className="pack-control secondary" onClick={() => {
          discardLoungeCard(draft.member, draft.requestId);
          setDraft(null);
        }}>Discard card draft</button>
      </div>}
      <div className={styles.directoryTabs} role="group" aria-label="Lounge views">
        {(["Lounge", "My chats", "Mentions"] as const).map((name, index) =>
          <button type="button" key={name} aria-pressed={name === tab} onClick={() => {
            if (name !== tab) setShowLinkedRoom(false);
            setTab(name);
          }}>
            {index === 2 ? <b aria-hidden="true">@</b> : <AppIcon name={index === 0 ? "comment" : "community"} />}{index === 0 ? "Rooms" : name}
          </button>)}
      </div>
      {tab === "Lounge" && <PresenceList presence={presence} />}
      {tab === "Lounge" && <Link prefetch={false} className={styles.notice} href="/fantasy/social?channel=announcements">
        <AppIcon name="bell" /><span><strong>Announcements</strong><span>{data.announcement?.body ?? `Updates from ${productName}`}</span></span><b aria-hidden="true">›</b>
      </Link>}
      {tab === "My chats" ? (
        <>
          <DirectChats key={data.viewer} viewer={data.viewer} initialPeer={showLinkedRoom ? initialPeer : undefined} />
          {tradeChats && member && <MyTradeChats key={showLinkedRoom ? room : "inbox"} member={member} initialRoom={showLinkedRoom ? room : undefined} initialFocus={showLinkedRoom ? focus : undefined} />}
        </>
      ) : tab === "Mentions" ? <>
        <h2>Your mentions</h2>
        {data.mentions.length ? data.mentions.map(m =>
          <Link key={m.id} prefetch={false} className={styles.mentionLink} href={roomHref(m.channel, m.id)}>
            <small>{channels[m.channel]}</small><strong>{m.body}</strong><b aria-hidden="true">›</b>
          </Link>) : <p>No mentions yet. When someone tags you in a room, you’ll see it here.</p>}
      </> : <>
        <h2>Chat rooms</h2>
        <nav className={styles.roomList} aria-label="Lounge channels">
          {rooms.map(r => <RoomTile key={r.id} room={r} href={roomHref(r.id)}>
            <small>{presence && <><i className={styles.onlineDot} data-active={presence.counts[r.id] > 0} /> {presence.counts[r.id]} online</>}
            {data.unread.includes(r.id) && <b>Unread</b>}</small>
          </RoomTile>)}
        </nav>
      </>}
    </div>
  </main>;
}
