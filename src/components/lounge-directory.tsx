"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { channels, type LoungeChannel } from "@/core/locker-room";
import type { CustomerSport } from "@/core/customer-sports";
import { discardLoungeCard, loungeCardHref, pendingLoungeCard, type LoungeCardDraft } from "@/core/lounge-card-link";
import { AppIcon, type AppIconName } from "./app-icon";
import { PresenceList, useLoungePresence } from "./lounge-presence";
import styles from "./locker-room.module.css";

const rooms: { id: LoungeChannel; description: string; icon: AppIconName }[] = [
  { id: "main", description: "Card pulls and trades", icon: "community" },
  { id: "nfl", description: "Touchdowns, lineups and trades", icon: "trophy" },
  { id: "afl", description: "Footy talk and player cards", icon: "points" },
  { id: "nrl", description: "Match chat and team picks", icon: "shield" },
];
type Directory = {
  viewer: string; unread: string[]; myRooms: LoungeChannel[];
  announcement: { id: string; body: string } | null;
  mentions: { id: string; channel: LoungeChannel; body: string }[];
};
function roomHref(room: LoungeChannel, message?: string) {
  return "/fantasy/social?channel=" + room + (message ? "&focus=" + message + "#message-" + message : "");
}
function DirectoryHeader({ description }: { description: string }) {
  return <header className={styles.directoryHero}>
    <span className={styles.roomIcon}><AppIcon name="community" /></span>
    <div><h1>The Locker Room</h1><p>{description}</p></div>
  </header>;
}

function RoomTile({ room, href, children }: { room: typeof rooms[number]; href: string; children?: ReactNode }) {
  return <Link prefetch={false} href={href} data-room={room.id} className={styles.roomTile}>
    <span className={styles.roomIcon}><AppIcon name={room.icon} /></span>
    <span className={styles.tileInfo}><strong>{channels[room.id]}</strong><span>{room.description}</span>{children}</span>
    <b aria-hidden="true">›</b>
  </Link>;
}

export function LoungeCardRooms({ cardId, sport }: { cardId: string; sport?: CustomerSport }) {
  return <main className={styles.directory}>
    <DirectoryHeader description="Choose where to post your card." />
    <div className={styles.directoryBody}>
      <h2>Choose a Lounge</h2>
      <nav className={styles.roomList} aria-label="Lounge channels">
        {rooms.filter(room => room.id === "main" || room.id === sport).map(room =>
          <RoomTile key={room.id} room={room} href={loungeCardHref(cardId, sport, room.id)} />)}
      </nav>
      <Link href={sport ? "/fantasy/cards?sport=" + sport : "/fantasy/cards"} onClick={() => discardLoungeCard(cardId)}>Back to My Cards</Link>
    </div>
  </main>;
}

export function LoungeDirectory({ data, member }: { data: Directory; member?: string }) {
  const [draft, setDraft] = useState<LoungeCardDraft | null>(null);
  useEffect(() => {
    if (!member) return;
    const saved = pendingLoungeCard(member);
    setDraft(saved);
    if (!saved) return;
    const timeout = setTimeout(() => {
      discardLoungeCard(saved.id);
      setDraft(null);
    }, Math.max(0, saved.expires - Date.now()));
    return () => clearTimeout(timeout);
  }, [member]);
  const [tab, setTab] = useState<"Lounge" | "My chats" | "Mentions">("Lounge");
  const presence = useLoungePresence(data.viewer, null);
  return <main className={styles.directory}>
    <DirectoryHeader description="Community · Cards · Trades" />
    <div className={styles.directoryBody}>
      {draft && draft.member === member && <div className="card-share-options" aria-label="Card share draft">
        <Link className="pack-control primary" prefetch={false} href={loungeCardHref(draft.id, draft.sport)}>
          Continue sharing your card
        </Link>
        <button type="button" className="pack-control secondary" onClick={() => {
          discardLoungeCard(draft.id);
          setDraft(null);
        }}>Discard card draft</button>
      </div>}
      <div className={styles.directoryTabs} role="group" aria-label="Locker Room views">
        {(["Lounge", "My chats", "Mentions"] as const).map((name, index) =>
          <button type="button" key={name} aria-pressed={name === tab} onClick={() => setTab(name)}>
            {index === 2 ? <b aria-hidden="true">@</b> : <AppIcon name={index === 0 ? "comment" : "community"} />}{name}
          </button>)}
      </div>
      <PresenceList presence={presence} />
      {tab === "Lounge" && data.announcement && <Link prefetch={false} className={styles.notice} href={roomHref("main", data.announcement.id)}>
        <AppIcon name="bell" /><span><strong>Docked announcement</strong><span>{data.announcement.body}</span></span><b aria-hidden="true">›</b>
      </Link>}
      <h2>{tab === "Lounge" ? "Choose a Lounge" : tab === "My chats" ? "Rooms you’ve posted in" : "Your mentions"}</h2>
      {tab === "Mentions" ? data.mentions.length ? data.mentions.map(m =>
        <Link key={m.id} prefetch={false} className={styles.mentionLink} href={roomHref(m.channel, m.id)}>
          <small>{channels[m.channel]}</small><strong>{m.body}</strong><b aria-hidden="true">›</b>
        </Link>) : <p>When someone tags you in a room, their message appears here.</p>
        : <nav className={styles.roomList} aria-label="Lounge channels">
          {rooms.filter(r => tab === "Lounge" || data.myRooms.includes(r.id)).map(r =>
            <RoomTile key={r.id} room={r} href={roomHref(r.id)}>
              <small>{presence && <><i className={styles.onlineDot} data-active={presence.counts[r.id] > 0} /> {presence.counts[r.id]} online</>}
              {data.unread.includes(r.id) && <b>Unread</b>}</small>
            </RoomTile>)}
          {tab === "My chats" && !data.myRooms.length && <p>Your rooms appear here after you post or reply.</p>}
        </nav>}
    </div>
  </main>;
}
