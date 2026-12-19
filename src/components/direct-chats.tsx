"use client";
import { ChatWallpaper } from "./chat-wallpaper";
import { ChatAvatar } from "./chat-avatar";
import { Capacitor } from "@capacitor/core";
import { NativeLoungeAlerts } from "./native-lounge-alerts";
import { WebPushSettings } from "./web-push-settings";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import { topModal } from "@/core/modal-lifecycle";
import { boundedFetch } from "@/core/bounded-request";
import type { ChatMember, DirectInbox, DirectMessage, DirectThread } from "@/core/direct-chats";
import { messageText } from "@/core/locker-room";
import { AppIcon } from "./app-icon";
import { FantasySheet } from "./fantasy-sheet";
import styles from "./direct-chats.module.css";
import lounge from "./locker-room.module.css";

type Send = { peer: string; body: string; request: string };

type Write = { action: "direct-message"; input: Send } | { action: "direct-seen"; input: { peer: string; ids: string[] } };
type LocalSend = { input: Send; sent: string; id?: string; state: "sending" | "sent" | "failed" };
type Bubble = DirectMessage & { local?: LocalSend };
const receipt = (m: Bubble) => !m.mine ? "" : m.seen ? "Seen" : m.local?.state === "sending" ? "Sending…" :
  m.local?.state === "failed" ? "Unconfirmed" : "Sent";

async function chatRequest<T>(viewer: string, query: Record<string,string>, signal?: AbortSignal, write?: Write): Promise<T> {
  const res = await boundedFetch("/api/locker-room?" + new URLSearchParams(query), {
    cache: "no-store", signal, ...(write && { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(write) }),
  });
  const data = await res.json();
  if (!res.ok || data.viewer !== viewer) throw Error(data.error || "Chat unavailable.");
  return data;
}

const timeLabel = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dayLabel = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
function sameGroup(a: Bubble, b?: Bubble) {
  if (!b || a.mine !== b.mine || receipt(a) !== receipt(b) || a.local?.state === "failed") return false;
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

function useReadReceipts(viewer: string, peer: string, page: DirectThread | undefined, scroller: React.RefObject<HTMLDivElement | null>) {
  const acknowledged = useRef(new Set<string>());
  useEffect(() => {
    const root = scroller.current;
    if (!page || !root || typeof IntersectionObserver === "undefined") return;
    const unread = new Set(page.messages.filter(m => !m.mine && !m.seen).map(m => m.id));
    for (const id of acknowledged.current) if (!unread.has(id)) acknowledged.current.delete(id);
    const nodes = Array.from(root.querySelectorAll<HTMLElement>("[data-unread-direct]"))
      .filter(node => !acknowledged.current.has(node.dataset.unreadDirect!));
    if (!nodes.length) return;
    const controller = new AbortController();
    const visible = new Set<HTMLElement>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    const foreground = () => !document.hidden && document.hasFocus() && topModal() === root.closest("dialog");
    function schedule() {
      if (!foreground()) { clearTimeout(timer); timer = undefined; return; }
      if (visible.size && !timer && !busy && !controller.signal.aborted) timer = setTimeout(flush, 450);
    }
    async function flush() {
      timer = undefined;
      if (!foreground() || controller.signal.aborted) return;
      const bounds = root!.getBoundingClientRect();
      const ids = Array.from(visible).filter(node => {
        const rect = node.getBoundingClientRect();
        return rect.height > 0 && Math.min(bounds.bottom, rect.bottom) - Math.max(bounds.top, rect.top) >= rect.height / 2;
      }).map(node => node.dataset.unreadDirect!).filter(id => !acknowledged.current.has(id));
      if (!ids.length) return;
      busy = true;
      try {
        await chatRequest(viewer, {}, controller.signal, { action: "direct-seen", input: { peer, ids } });
        if (!controller.signal.aborted) ids.forEach(id => acknowledged.current.add(id));
      } catch { /* The next thread refresh can retry. Reading the conversation still works. */ return; }
      finally { busy = false; }
      schedule();
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const node = entry.target as HTMLElement;
        if (entry.isIntersecting && entry.intersectionRatio >= .5) visible.add(node);
        else visible.delete(node);
      }
      schedule();
    }, { root, threshold: [0, .5, 1] });
    nodes.forEach(node => observer.observe(node));
    window.addEventListener("focus", schedule);
    window.addEventListener("blur", schedule);
    document.addEventListener("visibilitychange", schedule);
    return () => {
      controller.abort(); observer.disconnect(); clearTimeout(timer);
      window.removeEventListener("focus", schedule); window.removeEventListener("blur", schedule);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [viewer, peer, page, scroller]);
}

function DirectComposer({ available, sending, error, clearError, send }: {
  available: boolean;
  sending: boolean;
  error: string;
  clearError: () => void;
  send: (body: string) => boolean;
}) {
  const [body, setBody] = useState("");
  if (!available) return null;
  return <form className={styles.compose} onSubmit={event => {
    event.preventDefault();
    if (send(body)) setBody("");
  }}>
    <textarea aria-label="Message" placeholder="Message…" maxLength={500} rows={1}
      value={body} onChange={event => {
        setBody(event.target.value);
        if (error) clearError();
      }} />
    <button type="submit" className={styles.send} aria-label={sending ? "Sending message" : "Send message"} disabled={!body.trim() || sending}><AppIcon name="arrow" /></button>
  </form>;
}

function Thread({viewer, peer, onMember}: { viewer: string; peer: Pick<ChatMember,"id">; onMember: (p: ChatMember) => void }) {
  const [data,setData] = useState<DirectThread>();
  const [before,setBefore] = useState("");
  const [revision,setRevision] = useState(0);
  const [error,setError] = useState("");
  const [sendError,setSendError] = useState("");
  const [sending,setSending] = useState(false);
  const lock = useRef(false);
  const [outbox,setOutbox] = useState<LocalSend[]>([]);
  const scroller = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useReadReceipts(viewer, peer.id, data, scroller);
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
        if (!controller.signal.aborted) {
          setData(result); onMember(result.peer); setError("");
          setOutbox(current => current.filter(local => !result.messages.some(m =>
            m.mine && (m.requestId === local.input.request || m.id === local.id))));
        }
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
  },[data,before,outbox]);

  async function submit(input: Send) {
    lock.current = true; setSending(true); setSendError("");
    try {
      const saved = await chatRequest<{id: string; sent?: string}>(viewer,{},undefined,{ action:"direct-message", input });
      setOutbox(current => current.map(m => m.input.request === input.request ?
        { ...m, id: saved.id, sent: saved.sent || m.sent, state: "sent" } : m));
    } catch {
      setOutbox(current => current.map(m => m.input.request === input.request ? { ...m, state: "failed" } : m));
    } finally { lock.current = false; setSending(false); }
  }
  function send(body: string) {
    if (lock.current || !data?.canSend) return false;
    const parsed = messageText.safeParse(body);
    if (!parsed.success || !parsed.data) { setSendError(parsed.error?.issues[0]?.message || "Enter a message."); return false; }
    const input = {peer:peer.id,body:parsed.data,request:crypto.randomUUID()};
    follow.current = true;
    if (before) { setData(undefined); setBefore(""); }
    setOutbox(current => [...current, {input, sent: new Date().toISOString(), state:"sending"}]);
    void submit(input);
    return true;
  }
  function retry(local: LocalSend) {
    if (lock.current || !data?.canSend) return;
    setOutbox(current => current.map(m => m.input.request === local.input.request ? { ...m, state: "sending" } : m));
    void submit(local.input);
  }
  const messages: Bubble[] = [...(data?.messages ?? [])];
  if (!before) {
    for (const local of outbox) messages.push({
      id: local.id ?? local.input.request, requestId: local.input.request, mine: true,
      body: local.input.body, sent: local.sent, seen: false, local,
    });
    if (outbox.length) messages.sort((a,b) => Date.parse(a.sent) - Date.parse(b.sent));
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
        {!messages.length && <p>Start the conversation with @{data.peer.handle}.</p>}
        {messages.map((m, index) => {
          const prev = messages[index - 1], next = messages[index + 1];
          const starts = !sameGroup(m, prev), ends = !sameGroup(m, next);
          const date = new Date(m.sent);
          const name = m.mine ? data.self?.handle || "You" : data.peer.handle;
          return <Fragment key={m.requestId || m.id}>
            {(!prev || new Date(prev.sent).toDateString() !== date.toDateString()) &&
              <time className={styles.day} dateTime={m.sent}>{dayLabel.format(date)}</time>}
            <div data-unread-direct={!m.mine && !m.seen ? m.id : undefined} data-mine={m.mine} data-start={starts} data-end={ends} className={styles.messageRow}>
              <span className={styles.faceSlot}>{ends &&
                <ChatAvatar name={name} url={m.mine ? data.self?.avatarUrl : data.peer.avatarUrl} size={28} />}</span>
              <div className={styles.bubble} title={date.toLocaleString()}>
                <span className={styles.srOnly}>{m.mine ? "You" : "@" + name} · {timeLabel.format(date)}. </span>{m.body}
              </div>
            </div>
            {ends && <div className={styles.stamp} data-mine={m.mine}>
              <time dateTime={m.sent}>{timeLabel.format(date)}</time>{m.mine && <> · {receipt(m)}</>}
              {m.local?.state === "failed" && data.canSend &&
                <button type="button" disabled={sending} onClick={() => retry(m.local!)}>Retry send</button>}
            </div>}
          </Fragment>;
        })}
      </div></div>
      {!data.canSend && <p>{data.agreed ? "Sending is unavailable." : <Link href="/fantasy/social?channel=main">Review the Lounge guidelines to send a message</Link>}</p>}
    </>}
    <DirectComposer available={!!data?.canSend} sending={sending} send={send} error={sendError} clearError={() => setSendError("")} />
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
      !inbox ? <p role="status">Loading chats…</p> : !inbox.rooms.length ? <p>No direct chats yet. Choose New chat to find a member.</p> : null}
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
      {peer ? <Thread key={viewer + peer.id} viewer={viewer} peer={peer} onMember={setPeer} /> :
        <MemberPicker viewer={viewer} choose={p=>{setPicker(false);setPeer(p);}} />}
    </FantasySheet>}
  </section>;
}
