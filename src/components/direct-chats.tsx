"use client";
import { Capacitor } from "@capacitor/core";
import { NativeLoungeAlerts } from "./native-lounge-alerts";
import { WebPushSettings } from "./web-push-settings";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";
import type { ChatMember, DirectInbox, DirectThread } from "@/core/direct-chats";
import { messageText } from "@/core/locker-room";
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
      <strong>@{p.handle}</strong><span aria-hidden="true">›</span></button>)}</div>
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
      <div className={styles.tools}>
        <Link href={"/profile/" + data.peer.handle}>View profile</Link>
        {data.next && <button onClick={()=>page(data.next!)}>Earlier messages</button>}
        {before && <button onClick={()=>page("")}>Latest messages</button>}
      </div>
      <div className={styles.messages} ref={scroller} role="log" aria-label="Private messages" onScroll={e=>{
        const el=e.currentTarget; follow.current = el.scrollHeight-el.scrollTop-el.clientHeight<50;
      }}>
        {!data.messages.length && <p>Start the conversation with @{data.peer.handle}.</p>}
        {data.messages.map(m=><div key={m.id} data-mine={m.mine} className={styles.bubble}>
          <span className={styles.by}>{m.mine ? "You" : "@" + data.peer.handle}</span>
          <span>{m.body}</span>
          <time dateTime={m.sent}>{new Date(m.sent).toLocaleString(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})}</time>
        </div>)}
      </div>
      {data.canSend ? <form className={styles.compose} onSubmit={e=>{ e.preventDefault(); void send(); }}>
        <textarea aria-label="Message" placeholder="Message…" maxLength={500} rows={2} disabled={sending}
          value={body} onChange={e=>{setBody(e.target.value); setSendError("");}} />
        <button className={lounge.chatAction} disabled={!body.trim() || sending}>{sending ? "Sending…" : "Send"}</button>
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
      <span><strong>@{p.handle}</strong><small>{p.preview}</small></span><span aria-hidden="true">›</span></button>)}</div>
    {inbox?.next && <button onClick={()=>{setBefore(inbox.next!);setInbox(undefined);}}>Older chats</button>}
    {before && <button onClick={()=>{setBefore("");setInbox(undefined);}}>Latest chats</button>}
    {(picker || peer) && <FantasySheet title={peer ? (peer.handle ? "@" + peer.handle : "Direct chat") : "New chat"} historyEntry={!linked}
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
