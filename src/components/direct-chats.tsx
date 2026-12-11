"use client";
import { ChatWallpaper } from "./chat-wallpaper";
import { ChatAvatar } from "./chat-avatar";
import { Capacitor } from "@capacitor/core";
import { NativeLoungeAlerts } from "./native-lounge-alerts";
import { WebPushSettings } from "./web-push-settings";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";
import type { ChatMember, DirectInbox, DirectThread } from "@/core/direct-chats";
import { messageText } from "@/core/locker-room";
import { AppIcon } from "./app-icon";
import { FantasySheet } from "./fantasy-sheet";
import styles from "./direct-chats.module.css";
import lounge from "./locker-room.module.css";

type Send = { peer: string; body: string; request: string };

async function chatRequest<T>(viewer: string, query: Record<string,string>, signal?: AbortSignal, send?: Send): Promise<T> {
  const res = await boundedFetch("/api/locker-room?" + new URLSearchParams(query), {
    cache: "no-store", signal, ...(send && { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "direct-message", input: send }) }),
  });
  const data = await res.json();
  if (!res.ok || data.viewer !== viewer) throw Error(data.error || "Chat unavailable.");
  return data;
}

const timeLabel = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dayLabel = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
function sameGroup(a: DirectThread["messages"][number], b?: DirectThread["messages"][number]) {
  if (!b || a.mine !== b.mine) return false;
  const first = new Date(a.sent), next = new Date(b.sent);
  return first.toDateString() === next.toDateString() && Math.abs(+next - +first) < 5 * 60_000;
}

const errorText = (e: unknown) => e instanceof Error ? e.message : "Couldn’t load chat.";

function MemberPicker({ viewer, choose }: { viewer: string; choose: (p: ChatMember) => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<ChatMember[] | null>(null);
  const [error, setError] = useState("");
  const prefix = query.trim().replace(/^@/, "").toLowerCase();
  useEffect(() => {
    const controller = new AbortController();
    if (!prefix) return;
    const timer = setTimeout(async () => {
      if (!/^[a-z0-9_]{1,40}$/.test(prefix)) { setFound([]); return; }
      try {
        const data = await chatRequest<{members: ChatMember[]}>(viewer,{ scope:"direct-search", q:prefix },controller.signal);
        if (!controller.signal.aborted) setFound(data.members);
      } catch (e) { if (!controller.signal.aborted) setError(errorText(e)); }
    },250);
    return () => { clearTimeout(timer); controller.abort(); };
  },[prefix,viewer]);
  return <>
    <label className={styles.search}>Find a member
      <input autoFocus type="search" placeholder="Search @username" autoComplete="off" autoCapitalize="none"
        maxLength={41} value={query} onChange={e => {
          const value = e.target.value;
          if (value.trim().replace(/^@/,"").toLowerCase() !== prefix) { setFound(null); setError(""); }
          setQuery(value);
        }} />
    </label>
    {error ? <p role="alert">{error}</p> : prefix && !found ? <p role="status">Searching…</p> :
      found?.length === 0 ? <p role="status">No matching members.</p> : null}
    <div className={styles.list}>{found?.map(p => <button key={p.id} onClick={() => choose(p)}>
      <ChatAvatar name={p.handle} url={p.avatarUrl} /><strong className={styles.memberCopy}>@{p.handle}</strong><span aria-hidden="true">›</span></button>)}</div>
  </>;
}

function Thread({viewer, peer, onMember}: { viewer: string; peer: Pick<ChatMember,"id">; onMember: (p: ChatMember) => void }) {
  const [data,setData] = useState<DirectThread>();
  const [before,setBefore] = useState("");
  const [revision,setRevision] = useState(0);
  const [body,setBody] = useState("");
  const [error,setError] = useState("");
  const [sendError,setSendError] = useState("");
  const [sending,setSending] = useState(false);
  const lock = useRef(false);
  const pending = useRef<Send | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let loading = false;
    async function load() {
      clearTimeout(timer);
      if (document.hidden || loading || controller.signal.aborted) return;
      loading = true;
      let delay = 20000;
      try {
        const result = await chatRequest<DirectThread>(viewer,{scope:"direct-thread", peer:peer.id, ...(before && {before})}, controller.signal);
        if (!controller.signal.aborted) { setData(result); onMember(result.peer); setError(""); }
      } catch (e) {
        if (!controller.signal.aborted) { setData(undefined); setError(errorText(e)); }
        delay = 60000;
      } finally {
        loading = false;
        if (!before && !controller.signal.aborted && !document.hidden) timer = setTimeout(load,delay);
      }
    }
    void load();
    document.addEventListener("visibilitychange",load);
    return () => { controller.abort(); clearTimeout(timer); document.removeEventListener("visibilitychange",load); };
  },[viewer,peer.id,before,revision,onMember]);
  useEffect(() => {
    if (!before && follow.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  },[data,before]);

  async function send() {
    if (lock.current || !data?.canSend) return;
    const parsed = messageText.safeParse(body);
    if (!parsed.success || !parsed.data) { setSendError(parsed.error?.issues[0]?.message || "Enter a message."); return; }
    lock.current = true; setSending(true); setSendError("");
    const input = pending.current?.body === parsed.data ? pending.current : {peer:peer.id,body:parsed.data,request:crypto.randomUUID()};
    pending.current = input;
    try {
      await chatRequest(viewer,{},undefined,input);
      pending.current = null; setBody(""); follow.current = true; setBefore(""); setRevision(v=>v+1);
    } catch (e) { setSendError(errorText(e)); }
    finally { lock.current = false; setSending(false); }
  }
  function page(cursor: string) { setData(undefined); setError(""); setBefore(cursor); follow.current = !cursor; }
  return <>
    {error && <p role="alert">{error} <button className="button" onClick={()=>setRevision(v=>v+1)}>Retry</button></p>}
    {!data && !error && <p role="status">Loading chat…</p>}
    {data && <>
      {(data.next || before) && <div className={styles.tools}>
        {data.next && <button onClick={()=>page(data.next!)}>Earlier messages</button>}
        {before && <button onClick={()=>page("")}>Latest messages</button>}
      </div>}
      <div className={styles.transcript}><ChatWallpaper />
      <div className={styles.messages} ref={scroller} role="log" aria-label="Private messages" onScroll={e=>{
        const el=e.currentTarget; follow.current = el.scrollHeight-el.scrollTop-el.clientHeight<50;
      }}>
        {!data.messages.length && <p>Start the conversation with @{data.peer.handle}.</p>}
        {data.messages.map((m, index) => {
          const prev = data.messages[index - 1], next = data.messages[index + 1];
          const starts = !sameGroup(m, prev), ends = !sameGroup(m, next);
          const date = new Date(m.sent);
          const name = m.mine ? data.self?.handle || "You" : data.peer.handle;
          return <Fragment key={m.id}>
            {(!prev || new Date(prev.sent).toDateString() !== date.toDateString()) &&
              <time className={styles.day} dateTime={m.sent}>{dayLabel.format(date)}</time>}
            <div data-mine={m.mine} data-start={starts} data-end={ends} className={styles.messageRow}>
              <span className={styles.faceSlot}>{ends &&
                <ChatAvatar name={name} url={m.mine ? data.self?.avatarUrl : data.peer.avatarUrl} size={28} />}</span>
              <div className={styles.bubble} title={date.toLocaleString()}>
                <span className={styles.srOnly}>{m.mine ? "You" : "@" + name} · {timeLabel.format(date)}. </span>{m.body}
              </div>
            </div>
            {ends && <time className={styles.stamp} data-mine={m.mine} dateTime={m.sent} aria-hidden="true">{timeLabel.format(date)}</time>}
          </Fragment>;
        })}
      </div></div>
      {data.canSend ? <form className={styles.compose} onSubmit={e=>{ e.preventDefault(); void send(); }}>
        <textarea aria-label="Message" placeholder="Message…" maxLength={500} rows={1} disabled={sending}
          value={body} onChange={e=>{setBody(e.target.value); setSendError("");}} />
        <button type="submit" className={styles.send} aria-label={sending ? "Sending message" : "Send message"} disabled={!body.trim() || sending}><AppIcon name="arrow" /></button>
      </form> : <p>{data.agreed ? "Sending is unavailable." : <Link href="/fantasy/social?channel=main">Review the Lounge guidelines to send a message</Link>}</p>}
    </>}
    {sendError && <p role="alert">{sendError}</p>}
  </>;
}

function DirectAlerts() {
  const [native,setNative] = useState<boolean | null>(null);
  useEffect(() => setNative(Capacitor.isNativePlatform()), []);
  if (native === null) return null;
  return native ? <NativeLoungeAlerts hasCategories revision={0} topic="direct-chat" />
    : <WebPushSettings lounge direct />;
}

export function DirectChats({viewer,initialPeer}: {viewer: string; initialPeer?: string}) {
  const [picker,setPicker] = useState(false);
  const [linked,setLinked] = useState(!!initialPeer);
  const [peer,setPeer] = useState<ChatMember | null>(initialPeer ? {id:initialPeer,handle:""} : null);
  const [inbox,setInbox] = useState<DirectInbox>();
  const [before,setBefore] = useState("");
  const [revision,setRevision] = useState(0);
  const [error,setError] = useState("");
  useEffect(() => {
    if (peer || picker) return;
    const controller = new AbortController();
    let loading = false;
    async function load() {
      if (document.hidden || loading) return;
      loading = true;
      try {
        const data = await chatRequest<DirectInbox>(viewer,{scope:"direct-inbox",...(before && {before})},controller.signal);
        if (!controller.signal.aborted) {setInbox(data);setError("");}
      } catch(e) { if (!controller.signal.aborted) {setInbox(undefined);setError(errorText(e));} }
      finally { loading = false; }
    }
    void load();
    document.addEventListener("visibilitychange",load);
    return () => { controller.abort(); document.removeEventListener("visibilitychange",load); };
  },[viewer,peer,picker,before,revision]);
  return <section className={styles.direct} aria-label="Direct chats">
    <div className={styles.heading}><h2>Direct chats</h2>
      <button className={lounge.chatAction} aria-label="Start a chat" onClick={()=>setPicker(true)}><span aria-hidden="true">+</span> New chat</button></div>
    {!picker && !peer && <DirectAlerts />}
    {error ? <p role="alert">{error} <button onClick={()=>setRevision(v=>v+1)}>Retry</button></p> :
      !inbox ? <p role="status">Loading chats…</p> : !inbox.rooms.length ? <p>No direct chats yet.</p> : null}
    <div className={styles.list}>{inbox?.rooms.map(p=><button key={p.id} onClick={()=>setPeer(p)}>
      <ChatAvatar name={p.handle} url={p.avatarUrl} /><span className={styles.memberCopy}><strong>@{p.handle}</strong><small>{p.preview}</small></span><span aria-hidden="true">›</span></button>)}</div>
    {inbox?.next && <button onClick={()=>{setBefore(inbox.next!);setInbox(undefined);}}>Older chats</button>}
    {before && <button onClick={()=>{setBefore("");setInbox(undefined);}}>Latest chats</button>}
    {(picker || peer) && <FantasySheet backLabel={peer ? "Back to My chats" : undefined} className={peer ? styles.threadSheet : undefined}
      heading={peer?.handle ? <Link className={styles.contact} href={"/profile/" + peer.handle} aria-label={"View profile for @" + peer.handle}>
        <ChatAvatar name={peer.handle} url={peer.avatarUrl} size={42} /><span>@{peer.handle}</span>
      </Link> : undefined} title={peer ? (peer.handle ? "@" + peer.handle : "Direct chat") : "New chat"} historyEntry={!linked}
      onClose={()=>{
        if (initialPeer && new URLSearchParams(location.search).get("peer") === initialPeer)
          history.replaceState(history.state,"","/fantasy/social?view=chats");
        setLinked(false);setPicker(false);setPeer(null);setBefore("");
      }}>
      {peer ? <Thread key={peer.id} viewer={viewer} peer={peer} onMember={setPeer} /> :
        <MemberPicker viewer={viewer} choose={p=>{setPicker(false);setPeer(p);}} />}
    </FantasySheet>}
  </section>;
}
