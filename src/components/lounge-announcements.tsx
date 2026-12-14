"use client";
import { productName } from "../brand/customer-brand";
import Link from "next/link";
import { useRef, useState } from "react";
import { emojis, type CompanyAnnouncement } from "@/core/locker-room";
import { AppIcon } from "./app-icon";
import styles from "./locker-room.module.css";

const room = "/fantasy/social?channel=announcements";
const labels = ["Like", "Fire", "Trophy", "Applause", "Love", "Laugh", "Star", "Mind blown", "Celebrate", "Eyes", "Strong", "Party"];
const date = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short", timeZone: "Australia/Sydney" });

function Post({ post, canReact }: { post: CompanyAnnouncement; canReact: boolean }) {
  const [reactions, setReactions] = useState(post.reactions);
  const [more, setMore] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  async function react(emoji: (typeof emojis)[number]) {
    if (sending.current || !canReact) return;
    const selected = !reactions.find(row => row.emoji === emoji)?.mine;
    sending.current = true;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/locker-room", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reaction", input: { messageId: post.id, emoji, selected } }) });
      if (!response.ok) throw Error();
      setReactions(rows => {
        const current = rows.find(row => row.emoji === emoji);
        const total = (current?.total ?? 0) + (selected ? 1 : -1);
        return [...rows.filter(row => row.emoji !== emoji), ...(total > 0 ? [{ emoji, total, mine: selected }] : [])];
      });
    } catch { setError("Couldn’t save your reaction. Try again."); }
    finally { sending.current = false; setPending(false); }
  }
  return <article className={styles.companyPost} id={"message-" + post.id}>
    <header><strong>{productName}</strong><time dateTime={post.created}>{date.format(new Date(post.created))} Sydney</time></header>
    <p>{post.body}{post.truncated && "…"}</p>
    {post.truncated && <Link href={room + "&focus=" + post.id} prefetch={false}>Read full announcement</Link>}
    <div className={styles.companyReactions} role="group" aria-label="Reactions">
      {emojis.map((emoji, index) => {
        const r = reactions.find(row => row.emoji === emoji);
        if (!more && !r && index > 3) return null;
        return <button type="button" key={emoji} aria-label={labels[index] + (r ? ", " + r.total : "")}
          disabled={pending || !canReact} aria-pressed={Boolean(r?.mine)} onClick={() => void react(emoji)}>
          {emoji}{r && <b>{r.total}</b>}
        </button>;
      })}
      {canReact && <button type="button" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Fewer" : "More reactions"}</button>}
    </div>
    {error && <p role="alert">{error}</p>}
  </article>;
}
export function LoungeAnnouncements({ data, focus }: {
  data: { posts: CompanyAnnouncement[]; next: string | null; canReact: boolean }; focus?: string;
}) {
  return <main className={styles.directory}>
    <header className={styles.directoryHero}><span className={styles.roomIcon}><AppIcon name="bell" /></span><div><h1>Company announcements</h1><p>Official updates from {productName}</p></div></header>
    <div className={styles.directoryBody}>
      <nav aria-label="Announcement navigation"><Link href="/fantasy/social">‹ Back to Lounge</Link>{focus && <> · <Link href={room}>All announcements</Link></>}</nav>
      {!data.posts.length && <p>{focus ? "This announcement is unavailable." : "No announcements here yet."}</p>}
      {data.posts.length > 0 && !data.canReact && <Link href="/fantasy/social?channel=main&settings=alerts">Accept the Lounge guidelines to react</Link>}
      {data.posts.map(post => <Post key={post.id} post={post} canReact={data.canReact} />)}
      {data.next && <Link href={room + "&cursor=" + data.next} prefetch={false}>Older announcements →</Link>}
    </div>
  </main>;
}
