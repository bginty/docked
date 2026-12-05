"use client";
import Link from "next/link";
import { useState } from "react";
import { channels, type LoungeChannel } from "@/core/locker-room";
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
export function LoungeDirectory({ data, sharedCard }: { data: Directory; sharedCard?: string }) {
  const [tab, setTab] = useState<"Lounge" | "My chats" | "Mentions">("Lounge");
  const presence = useLoungePresence(data.viewer, null);
  return <main className={styles.directory}>
    <header className={styles.directoryHero}>
      <span className={styles.roomIcon}><AppIcon name="community" /></span>
      <div><h1>The Locker Room</h1><p>Community · Cards · Trades</p></div>
    </header>
    <div className={styles.directoryBody}>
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
            <Link prefetch={false} key={r.id} href={roomHref(r.id) + (sharedCard ? "&shareCard=" + sharedCard : "")} data-room={r.id} className={styles.roomTile}>
              <span className={styles.roomIcon}><AppIcon name={r.icon} /></span>
              <span className={styles.tileInfo}><strong>{channels[r.id]}</strong><span>{r.description}</span>
                <small>{presence && <><i className={styles.onlineDot} data-active={presence.counts[r.id] > 0} /> {presence.counts[r.id]} online</>}
                {data.unread.includes(r.id) && <b>Unread</b>}</small></span>
              <b aria-hidden="true">›</b>
            </Link>)}
          {tab === "My chats" && !data.myRooms.length && <p>Your rooms appear here after you post or reply.</p>}
        </nav>}
    </div>
  </main>;
}
