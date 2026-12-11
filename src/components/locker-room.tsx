"use client";
import type { CustomerSport } from "@/core/customer-sports";
import { canStoreLoungeDraft, discardLoungeCard, isLoungeDraftStorageKey, loungeCardHref, pendingLoungeCard } from "@/core/lounge-card-link";
import { directChatHref } from "@/core/direct-chat-link";
import Link from "next/link";
import { memo, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  channels,
  emojis,
  loungeGuidelines,
  type LoungeChannel,
  type LoungeMessage,
} from "@/core/locker-room";
import type { AwardedCard } from "@/core/pack-opening";
import { AppIcon } from "./app-icon";
import { boundedFetch } from "@/core/bounded-request";
import { LoungeReactors } from "./lounge-reactors";
import { PresenceList, useLoungePresence } from "./lounge-presence";
import { WebPushSettings } from "./web-push-settings";
import { LoungeNotificationSwitch } from "./lounge-notification-switch";
import { enableNativeLoungeAlerts, NativeLoungeAlerts } from "./native-lounge-alerts";
import { Capacitor } from "@capacitor/core";
import { CollectibleViewer } from "./collectible-viewer";
import { FantasyCardArtwork } from "./fantasy-card-artwork";
import styles from "./locker-room.module.css";

// In-memory drafts last only in the current signed-in workspace. A different
// viewer always starts with an empty draft store.
let draftOwner = "";
const channelDrafts = new Map<LoungeChannel, string>();
const clock = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Australia/Sydney",
  timeZoneName: "short",
});
// One shared clock. A time label only rerenders when its displayed age changes.
const listeners = new Set<() => void>();
let tick: ReturnType<typeof setInterval> | undefined;
function subscribeClock(listener: () => void) {
  listeners.add(listener);
  if (!tick)
    tick = setInterval(() => {
      if (!document.hidden) listeners.forEach((notify) => notify());
    }, 1000);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      clearInterval(tick);
      tick = undefined;
    }
  };
}
function MessageAge({ created }: { created: string }) {
  const stamp = Date.parse(created);
  const exact = clock.format(stamp);
  const label = useSyncExternalStore(
    subscribeClock,
    () => {
      const seconds = Math.max(0, Math.floor((Date.now() - stamp) / 1000));
      if (seconds < 60) return seconds + "s";
      if (seconds < 3600) return Math.floor(seconds / 60) + "m";
      if (seconds < 86400) return Math.floor(seconds / 3600) + "h";
      return Math.floor(seconds / 86400) + "d";
    },
    () => exact,
  );
  return (
    <time dateTime={created} title={exact} aria-label={exact}>
      {label}
    </time>
  );
}
const shortTime = new Intl.DateTimeFormat("en-AU", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Australia/Sydney",
});
const chatDate = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Australia/Sydney",
});

function ChatWallpaper() {
  const logo = "/brand/docked/logos/docked-wordmark-compact-400w.webp";
  return (
    <svg className={styles.wallpaper} aria-hidden="true" focusable="false">
      <defs>
        <pattern
          id="lounge-marks"
          width="174"
          height="76"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-14)"
        >
          <image href={logo} x="4" y="13" width="65" height="11" />
          <svg
            x="105"
            y="47"
            width="24"
            height="18"
            viewBox="0 0 80 63"
            overflow="hidden"
          >
            <image href={logo} width="400" height="63" />
          </svg>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#lounge-marks)" />
    </svg>
  );
}
type Preferences = {
  guidelines: string;
  announcement: "anonymous" | "off" | "named";
  replies: boolean;
  rare_pulls: boolean;
  community: boolean;
  company_alerts?: boolean;
  giveaways?: boolean;
};
type Page = {
  viewer: string;
  personalNameForOfficial?: string | null;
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
  shareIntent,
  shareMember,
  cardSport,
  focus,
  deviceSettings = false,
}: {
  channel: LoungeChannel;
  initial: Page;
  sharedCard?: string;
  shareIntent?: string;
  shareMember?: string;
  cardSport?: CustomerSport;
  focus?: string;
  deviceSettings?: boolean;
}) {
  const [rows, setRows] = useState(initial.messages),
    [more, setMore] = useState(initial.more),
    [error, setError] = useState(""),
    [pending, setPending] = useState(false);
  const [reply, setReply] = useState<LoungeMessage | null>(null),
    [body, setBody] = useState(""),
    [cardId, setCardId] = useState(sharedCard);
  const [unread, setUnread] = useState(initial.unread);
  const [asDocked, setAsDocked] = useState(false);
  const presence = useLoungePresence(initial.viewer, channel);
  const [personalName, setPersonalName] = useState(initial.personalNameForOfficial);
  const [native, setNative] = useState<boolean | null>(null);
  useEffect(() => setNative(Capacitor.isNativePlatform()), []);
  const pageAnchor = useRef(focus ? "&focus=" + encodeURIComponent(focus) : "");
  const acknowledged = useRef("");
  const [selectedId, setSelectedId] = useState<string | null>(null),
    [reactionList, setReactionList] = useState<(typeof emojis)[number] | null>(null),
    [action, setAction] = useState<
      "report-message" | "report-member" | "block" | null
    >(null),
    [reason, setReason] = useState("spam"),
    [warning, setWarning] = useState(initial.warning);
  const [viewer, setViewer] = useState<AwardedCard | null>(null),
    [newMessages, setNew] = useState(false),
    [connected, setConnected] = useState(false);
  const [agreed, setAgreed] = useState(
    initial.preferences?.guidelines === loungeGuidelines,
  );
  const [prefs, setPrefs] = useState(initial.preferences),
    [options, setOptions] = useState(deviceSettings || initial.preferences?.guidelines !== loungeGuidelines);
  const joined = prefs?.guidelines === loungeGuidelines;
  const preferencesDialog = useRef<HTMLDialogElement>(null);
  const [deviceRevision, setDeviceRevision] = useState(0);
  useEffect(() => {
    const dialog = preferencesDialog.current;
    if (!options || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [options]);
  const hasAlertCategories = !!(prefs?.replies || prefs?.company_alerts || prefs?.giveaways ||
    (native === false && (prefs?.rare_pulls || prefs?.community)));
  async function ensureAlertCategories() {
    if (!joined || !prefs) throw Error("Join the Lounge to turn on notifications.");
    if (hasAlertCategories) return;
    await command("preferences", {
      guidelines: prefs.guidelines, announcement: prefs.announcement,
      replies: true, companyAlerts: !!prefs.company_alerts,
      rarePulls: prefs.rare_pulls, community: prefs.community,
    });
    setPrefs({ ...prefs, replies: true });
  }
  const guidelinesField = useRef<HTMLInputElement>(null);
  const returnToMessage = useRef<string | null>(null);
  const [giveawayChange, setGiveawayChange] = useState<boolean | null>(null);
  const [announcement, setAnnouncement] = useState<Preferences["announcement"]>(
    initial.preferences?.announcement ?? "anonymous",
  );
  const selected = rows.find((m) => m.id === selectedId);
  const sheet = useRef<HTMLDialogElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const tag = /(?:^|\s)@([a-z0-9_]*)$/i.exec(body);
  const recentHandles = tag ? [...new Set([
    ...(presence?.members.filter(m => m.room === channel).map(m => m.handle) ?? []),
    ...rows.filter(m => m.profileId !== initial.viewer).map(m => m.handle),
  ].filter((h): h is string => !!h && h.startsWith(tag[1].toLowerCase())))].slice(0, 5) : [];
  useEffect(() => {
    if (selected && !sheet.current?.open) sheet.current?.showModal();
    if (!selected && sheet.current?.open) sheet.current.close();
  }, [selected]);
  const openActions = (id: string, emoji: (typeof emojis)[number] | null = null) => {
    setReactionList(emoji);
    setAction(null);
    setReason("spam");
    setSelectedId(id);
  };
  const dismiss = () => sheet.current?.close();
  function reviewGuidelines() {
    returnToMessage.current = selectedId;
    dismiss();
    setOptions(true);
    requestAnimationFrame(() => guidelinesField.current?.focus());
  }
  const box = useRef<HTMLDivElement>(null),
    key = useRef<string | null>(null),
    latest = useRef(rows.at(-1)?.id),
    refresh = useRef<() => void>(() => {}),
    bottom = useRef(true);
  useEffect(() => {
    const timeline = box.current;
    if (!timeline) return;
    const resize = new ResizeObserver(() => {
      if (bottom.current && !pageAnchor.current) timeline.scrollTop = timeline.scrollHeight;
    });
    resize.observe(timeline);
    return () => resize.disconnect();
  }, []);
  useEffect(() => {
    if (draftOwner !== initial.viewer) {
      channelDrafts.clear();
      draftOwner = initial.viewer;
    }
    setBody(channelDrafts.get(channel) ?? "");
  }, [channel, initial.viewer]);
  useEffect(() => {
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined,
      events: EventSource | undefined,
      running = false,
      queued = false,
      needHistory = false;
    const sync = async () => {
      if (stop.signal.aborted || document.hidden) return;
      if (running) {
        queued = true;
        return;
      }
      running = true;
      const history = needHistory;
      needHistory = false;
      const anchor = pageAnchor.current;
      try {
        const r = await boundedFetch(
          "/api/locker-room?channel=" +
            channel +
            (history ? anchor : "&scope=unread"),
          { signal: stop.signal, cache: "no-store" },
        );
        if (!r.ok) {
          if ([401, 403, 404].includes(r.status)) {
            setAsDocked(false);
            setPersonalName(null);
            setRows([]);
            setReply(null);
            setViewer(null);
            setPrefs(null);
            channelDrafts.clear();
            setBody("");
            setCardId(undefined);
            setSelectedId(null);
            setUnread([]);
          }
          throw Error("Lounge access unavailable.");
        }
        const page: Page = await r.json();
        if (stop.signal.aborted) return;
        if (page.viewer && page.viewer !== initial.viewer) {
          setAsDocked(false);
          setPersonalName(null);
          setRows([]);
          setPrefs(null);
          setViewer(null);
          channelDrafts.clear();
          setBody("");
          setCardId(undefined);
          setReply(null);
          setError("Your account changed. Reopen the Lounge.");
          return;
        }
        setUnread(page.unread);
        if (!history || anchor !== pageAnchor.current) return;
        if ("personalNameForOfficial" in page) {
          setPersonalName(page.personalNameForOfficial);
          if (!page.personalNameForOfficial) setAsDocked(false);
        }
        const end = page.messages.at(-1)?.id;
        // Replace the visible page to apply blocks/removals, including while reconnecting.
        setRows(page.messages);
        setMore(page.more);
        setWarning(page.warning);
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
          schedule(false);
        }
      }
    };
    const schedule = (history = true) => {
      needHistory ||= history;
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        void sync();
      }, 160);
    };
    let stopFallback = () => {};
    const start = () => {
      stopFallback();
      events?.close();
      clearTimeout(timer);
      timer = undefined;
      if (document.hidden) return;
      let streamReady = false;
      const fallback = setInterval(() => {
        if (!streamReady && !document.hidden) schedule(true);
      }, 8000);
      stopFallback = () => clearInterval(fallback);
      events = new EventSource("/api/locker-room/events?channel=" + channel);
      events.onmessage = (e) => {
        streamReady = true;
        setConnected(true);
        if (pageAnchor.current && e.data === "changed") setNew(true);
        schedule(e.data !== "unread");
      };
      events.onerror = () => {
        streamReady = false;
        setConnected(false);
      };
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
      stopFallback();
      clearTimeout(timer);
      events?.close();
      document.removeEventListener("visibilitychange", start);
      window.removeEventListener("online", start);
    };
  }, [channel, initial.viewer]);
  const runningAction = useRef(false);
  const trackedShare = useRef(false);
  async function run(action: () => Promise<void>) {
    if (runningAction.current) return;
    runningAction.current = true;
    setPending(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      runningAction.current = false;
      setPending(false);
    }
  }
  const clearDraftKey = () => {
    key.current = null;
  };
  function removeAttachment() {
    if (cardId && shareMember && shareIntent) discardLoungeCard(shareMember, shareIntent);
    setCardId(undefined);
    const url = new URL(location.href);
    if (!url.searchParams.has("shareCard")) return;
    url.searchParams.delete("shareCard");
    url.searchParams.delete("shareIntent");
    history.replaceState(history.state, "", url);
  }
  useEffect(() => {
    if (!sharedCard || !shareMember || !shareIntent) return;
    const ended = () => {
      const url = new URL(location.href);
      if (url.searchParams.get("shareIntent") !== shareIntent) return;
      setCardId(undefined);
      url.searchParams.delete("shareCard");
      url.searchParams.delete("shareIntent");
      history.replaceState(history.state, "", url);
      refresh.current();
    };
    const saved = pendingLoungeCard(shareMember);
    if (saved?.requestId !== shareIntent) {
      if (canStoreLoungeDraft()) ended();
      return;
    }
    trackedShare.current = true;
    const onStorage = (event: StorageEvent) => {
      if (isLoungeDraftStorageKey(event.key) && pendingLoungeCard(shareMember)?.requestId !== shareIntent) ended();
    };
    const onVisible = () => {
      if (!document.hidden && pendingLoungeCard(shareMember)?.requestId !== shareIntent) ended();
    };
    const timer = setTimeout(() => {
      discardLoungeCard(shareMember, shareIntent);
      ended();
    }, Math.max(0, saved.expires - Date.now()));
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [sharedCard, shareMember, shareIntent]);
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
      <div className={styles.heading}>
        <Link prefetch={false} className={styles.back} aria-label="Choose a Lounge"
          href={cardId ? loungeCardHref(cardId, cardSport ?? (channel === "main" ? undefined : channel), undefined, shareIntent) : "/fantasy/social"}>
          <span aria-hidden="true">‹</span>{unread.some(id => id !== channel) && <i aria-label="Unread rooms" />}
        </Link>
        <div className={styles.roomTitle}>
          <h1>{channels[channel]}</h1>
          {personalName && <small className={styles.typingIdentity}> · as {asDocked ? "Docked" : personalName}</small>}
        </div>
        {personalName && <label className={styles.identity}>
          <span className={styles.srOnly}>Post and react as</span>
          <select title="Post and react as" value={asDocked ? "docked" : "personal"} disabled={pending}
            onChange={(e) => { setAsDocked(e.target.value === "docked"); clearDraftKey(); }}>
            <option value="personal">{personalName}</option><option value="docked">Docked</option>
          </select>
        </label>}
        <button className={styles.doneTyping} type="button" onMouseDown={(event) => event.preventDefault()}
          onClick={() => composer.current?.blur()}>Done</button>
        <button onClick={() => {
          setAgreed(joined);
          setAnnouncement(prefs?.announcement ?? "anonymous");
          setGiveawayChange(null);
          setOptions(true);
        }} aria-haspopup="dialog" aria-expanded={options}>
          <AppIcon name="settings" />
          <span className={styles.srOnly}>Preferences</span>
        </button>
      </div>
      <div className={styles.roomTools}>
        <PresenceList presence={presence} room={channel} mention={joined ? handle => {
          const value = (body.trimEnd() ? body.trimEnd() + " " : "") + "@" + handle + " ";
          if (value.length > 500) { setError("Make room in your message for this mention."); return; }
          setBody(value); channelDrafts.set(channel, value); clearDraftKey(); composer.current?.focus();
        } : undefined} />
      {!joined || native === null ? (
        <LoungeNotificationSwitch enabled={false} busy={native === null} onToggle={reviewGuidelines} />
      ) : native ? (
        <NativeLoungeAlerts hasCategories={hasAlertCategories} ensureCategories={ensureAlertCategories} revision={deviceRevision} />
      ) : (
        <WebPushSettings lounge allowEnable={hasAlertCategories} ensureCategories={ensureAlertCategories} />
      )}
      </div>
      {warning && <p role="status">Message from a moderator: {warning}</p>}
      {!joined && !options && (
        <button className={styles.join} onClick={reviewGuidelines}>
          Accept the guidelines to post and react
        </button>
      )}
      {options && (
        <dialog ref={preferencesDialog} className={styles.options} aria-label="Lounge preferences"
          onCancel={(event) => { event.preventDefault(); setOptions(false); returnToMessage.current = null; }}>
          <header className={styles.optionsHeader}>
            <h2>{joined ? "Lounge preferences" : "Join the conversation"}</h2>
            <button type="button" onClick={() => { setOptions(false); returnToMessage.current = null; }}>Close</button>
          </header>
          <div className={styles.optionsBody}>
          {!joined && <p>Accept the community guidelines to post, reply and react.</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const replies = new FormData(e.currentTarget).has("replies");
              const companyAlerts = new FormData(e.currentTarget).has("companyAlerts");
              const giveaways = giveawayChange ?? prefs?.giveaways ?? false;
              void run(async () => {
                await command("preferences", {
                  guidelines: loungeGuidelines,
                  announcement,
                  replies,
                  companyAlerts,
                  rarePulls: prefs?.rare_pulls ?? false,
                  community: prefs?.community ?? false,
                  ...(giveawayChange === null ? {} : { giveaways }),
                });
                setPrefs({
                  guidelines: loungeGuidelines,
                  announcement,
                  replies,
                  company_alerts: companyAlerts,
                  rare_pulls: prefs?.rare_pulls ?? false,
                  community: prefs?.community ?? false,
                  giveaways,
                });
                setGiveawayChange(null);
                refresh.current();
                if (!joined && native && (replies || companyAlerts || giveaways)) {
                  try {
                    await enableNativeLoungeAlerts();
                    setDeviceRevision((count) => count + 1);
                  } catch (error) {
                    setOptions(true);
                    throw error;
                  }
                }
                setOptions(false);
                if (returnToMessage.current) {
                  setSelectedId(returnToMessage.current);
                  returnToMessage.current = null;
                }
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
                ref={guidelinesField}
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
                name="replies"
                defaultChecked={prefs?.replies ?? true}
              />
              Notify me when someone replies to my message or @mentions me
            </label>
            <label>
              <input type="checkbox" name="companyAlerts" defaultChecked={prefs?.company_alerts ?? true} />
              Send me push alerts for company announcements
            </label>
            <label>
              <input type="checkbox" checked={giveawayChange ?? prefs?.giveaways ?? false}
                onChange={(e) => setGiveawayChange(e.target.checked)} />
              Notify me about giveaways and promotional offers from Docked by push notification
            </label>
            {error && <p role="alert">{error}</p>}
            <button className={styles.join} disabled={pending || !agreed}>{joined ? "Save preferences" : "Join the Lounge"}</button>
          </form>
          </div>
        </dialog>
      )}
      <div className={styles.transcript}>
        <ChatWallpaper />
        <div
          className={styles.timeline}
          ref={box}
          onScroll={() => {
            const n = box.current;
            if (n) {
              bottom.current =
                n.scrollHeight - n.scrollTop - n.clientHeight < 80;
              if (!bottom.current && !pageAnchor.current && latest.current)
                pageAnchor.current =
                  "&focus=" + encodeURIComponent(latest.current);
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
          {rows.map((m, index) => {
            const contact = m.handle && m.profileId !== initial.viewer && !m.ownOfficialPost && !m.important && !m.announcement
              ? directChatHref(m.profileId) : null;
            const initials = m.displayName.trim().slice(0, 2).toLocaleUpperCase();
            const day = chatDate.format(Date.parse(m.created));
            const startsDay =
              !index ||
              day !== chatDate.format(Date.parse(rows[index - 1].created));
            const parent = m.replyTo
              ? rows.find((r) => r.id === m.replyTo)
              : undefined;
            return (
              <article
                data-pull={m.announcement || undefined}
                data-notice={m.important || undefined}
                data-own={m.ownOfficialPost || m.profileId === initial.viewer || undefined}
                id={"message-" + m.id}
                key={m.id}
              >
                {startsDay && <span className={styles.dateLabel}>{day}</span>}
                <div className={styles.messageRow}>
                  {!m.ownOfficialPost && m.profileId !== initial.viewer && (
                    contact ? <Link href={contact} prefetch={false} className={styles.avatar} aria-label={"Chat with @" + m.handle}>{initials}</Link>
                      : <span className={styles.avatar} aria-hidden="true">{initials}</span>
                  )}
                  <div className={styles.messageContent}>
                    <div className={styles.byline}>
                      <strong>
                        {contact ? <Link prefetch={false} href={contact} className={styles.authorLink}
                          aria-label={"Message @" + m.handle}>{m.displayName}</Link>
                          : m.important ? "Community announcement" : m.displayName}
                      </strong>
                      <span aria-hidden="true">·</span>
                      <MessageAge created={m.created} />
                    </div>
                    <button
                      type="button"
                      className={styles.bubble}
                      aria-haspopup="dialog"
                      onClick={() => openActions(m.id)}
                    >
                      {m.replyTo && (
                        <span className={styles.quote}>
                          <strong>
                            ↳ {parent?.displayName ?? "Earlier message"}
                          </strong>
                          {parent?.body && <span>{parent.body}</span>}
                        </span>
                      )}
                      {m.body || (m.card ? "Shared a card" : "Message actions")}
                      <span aria-hidden="true" className={styles.sentTime}>
                        {shortTime.format(Date.parse(m.created))}
                      </span>
                    </button>
                    {m.card && <SharedCard card={m.card} onView={setViewer} />}
                      <div className={styles.counts}>
                        {m.reactions
                          .filter((r) => r.total > 0)
                          .map((r) => (
                            <button
                              key={r.emoji}
                              data-mine={(r.mine && Boolean(r.mineAsDocked) === asDocked) || undefined}
                              aria-label={
                                r.emoji + " " + r.total + ", see who reacted"
                              }
                              aria-haspopup="dialog"
                              onClick={() => openActions(m.id, r.emoji)}
                            >
                              {r.emoji} {r.total}
                            </button>
                          ))}
                        <button type="button" className={styles.addReaction} aria-label={"React to " + m.displayName + "’s message"}
                          aria-haspopup="dialog" onClick={() => openActions(m.id)}>☺ +</button>
                      </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
        {(newMessages || pageAnchor.current) && (
          <button type="button" className={styles.jumpLatest} onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              pageAnchor.current = "";
              bottom.current = true;
              setNew(false);
              if (box.current) box.current.scrollTop = box.current.scrollHeight;
              refresh.current();
            }}>
            {newMessages ? "New messages ↓" : "Latest messages ↓"}
          </button>
        )}
      </div>
      <dialog
        ref={sheet}
        className={styles.sheet}
        aria-label="Message actions"
        onClose={() => {
          setSelectedId(null);
          setAction(null);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            const rect = e.currentTarget.getBoundingClientRect();
            if (
              e.clientX < rect.left ||
              e.clientX > rect.right ||
              e.clientY < rect.top ||
              e.clientY > rect.bottom
            )
              dismiss();
          }
        }}
      >
        {selected && (
          <>
            <div className={styles.sheetHead}>
              <strong>{selected.displayName}</strong>
              <button aria-label="Close message actions" onClick={dismiss}>
                ×
              </button>
            </div>
            <p className={styles.excerpt}>
              {selected.body || selected.card?.name}
            </p>
            {action ? (
              <>
                {action === "block" ? (
                  <p>Hide messages from {selected.displayName}?</p>
                ) : (
                  <label>
                    Reason{" "}
                    <select
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    >
                      {["spam", "harassment", "scam", "privacy", "other"].map(
                        (r) => (
                          <option key={r}>{r}</option>
                        ),
                      )}
                    </select>
                  </label>
                )}
                <div className={styles.actions}>
                  <button onClick={dismiss}>Cancel</button>
                  <button
                    disabled={pending}
                    onClick={() =>
                      void run(async () => {
                        await command("safety", {
                          message: selected.id,
                          action,
                          reason,
                        });
                        dismiss();
                        refresh.current();
                      })
                    }
                  >
                    {action === "block" ? "Confirm block" : "Send report"}
                  </button>
                </div>
              </>
            ) : (
              <>
                {!joined && <button className={styles.join} onClick={reviewGuidelines}>Review guidelines to react</button>}
                <div className={styles.emojis} aria-label="Reactions">
                  {emojis.map((emoji) => {
                    const reaction = selected.reactions.find((r) => r.emoji === emoji);
                    const mine = !!reaction?.mine && Boolean(reaction.mineAsDocked) === asDocked;
                    return (
                      <button
                        key={emoji}
                        aria-pressed={mine}
                        disabled={pending}
                        onClick={() =>
                          !joined ? reviewGuidelines() : void run(async () => {
                            await command("reaction", {
                              messageId: selected.id,
                              emoji,
                              selected: !mine,
                              ...(asDocked && { asDocked }),
                            });
                            dismiss();
                            refresh.current();
                          })
                        }
                      >
                        {emoji}
                      </button>
                    );
                  })}
                </div>
                {reactionList && <LoungeReactors key={selected.id + reactionList} message={selected.id} emoji={reactionList} />}
                <div className={styles.actions}>
                  <button
                    onClick={() => {
                      setReply(selected);
                      clearDraftKey();
                      dismiss();
                      requestAnimationFrame(() => composer.current?.focus());
                    }}
                  >
                    Reply
                  </button>
                  {!selected.ownOfficialPost && selected.profileId !== initial.viewer && (
                    <>
                      <button onClick={() => setAction("report-message")}>
                        Report message
                      </button>
                      {selected.profileId !==
                        "00000000-0000-4000-8000-000000000001" && (
                        <>
                          <button onClick={() => setAction("report-member")}>
                            Report member
                          </button>
                          <button onClick={() => setAction("block")}>
                            Block member
                          </button>
                        </>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
            {error && <p role="alert">{error}</p>}
          </>
        )}
      </dialog>
      {!connected && <small role="status">Connecting to live messages…</small>}
      {error && !options && !selected && <p role="alert">{error}</p>}
      {joined && recentHandles.length > 0 && <div className={styles.mentionChoices} aria-label="Suggested members">
        {recentHandles.map(handle => <button key={handle} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => {
          const value = body.slice(0, body.lastIndexOf("@")) + "@" + handle + " ";
          if (value.length > 500) return;
          channelDrafts.set(channel, value);
          setBody(value);
          clearDraftKey();
          composer.current?.focus();
        }}>@{handle}</button>)}
      </div>}
      <form
        className={styles.composer}
        onSubmit={(e) => {
          e.preventDefault();
          if (!joined) {
            reviewGuidelines();
            return;
          }
          if (cardId && shareMember && shareIntent && trackedShare.current && pendingLoungeCard(shareMember)?.requestId !== shareIntent) {
            removeAttachment();
            setError("This draft has ended. Choose the card again to share it.");
            return;
          }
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
                  ...(asDocked ? ["docked"] : []),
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
            key.current = cardId && shareIntent ? shareIntent : (key.current ?? crypto.randomUUID());
            try {
              sessionStorage.setItem(
                slot,
                JSON.stringify({ fingerprint, id: key.current }),
              );
            } catch {}
            await command("send", {
              channel,
              requestId: key.current,
              ...(cardId && shareIntent && shareMember && { expectedCardOwner: shareMember }),
              ...(asDocked && { asDocked }),
              body,
              replyTo: reply?.id ?? null,
              cardId: cardId ?? null,
            });
            try {
              sessionStorage.removeItem(slot);
            } catch {}
            channelDrafts.delete(channel);
            setBody("");
            setReply(null);
            removeAttachment();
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
              removeAttachment();
              clearDraftKey();
            }}
          >
            Selected Docked card ×
          </button>
        )}
        <Link
          prefetch={false}
          className={styles.share}
          href={
            "/fantasy/cards" + (channel === "main" ? "" : "?sport=" + channel)
          }
        >
          <span aria-hidden="true">＋</span>
          <span className={styles.srOnly}>Share an owned card</span>
        </Link>
        <label>
          <span className={styles.srOnly}>Message {channels[channel]}</span>
          <textarea
            ref={composer}
            placeholder={"Message " + channels[channel] + "…"}
            rows={1}
            value={body}
            maxLength={500}
            onChange={(e) => {
              channelDrafts.set(channel, e.target.value);
              setBody(e.target.value);
              clearDraftKey();
            }}
          />
        </label>
        <button type="submit" className={cardId ? styles.postCard : undefined} disabled={pending || !(body.trim() || cardId)} onMouseDown={(event) => event.preventDefault()}>
          {cardId ? "Post card" : <><AppIcon name="arrow" /><span className={styles.srOnly}>Send</span></>}
        </button>
      </form>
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

const SharedCard = memo(function SharedCard({
  card,
  onView,
}: {
  card: AwardedCard;
  onView: (card: AwardedCard) => void;
}) {
  return (
    <button
      className={styles.card}
      aria-label={"Open shared " + card.name}
      onClick={() => onView(card)}
    >
      <FantasyCardArtwork card={card} faceOnly />
      <span>{card.tier.replaceAll("_", " ")} · View card</span>
    </button>
  );
});
