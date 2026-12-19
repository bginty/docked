"use client";
import { creditName, productName } from "../brand/customer-brand";
import { ChatAvatar } from "./chat-avatar";
import { useCallback, useEffect, useRef, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";
import type {
  ConversationView,
  MarketConversation,
} from "@/core/market-conversation";
import { commercialSaleFeePolicy, sellerQuote } from "@/core/credits-policy";
import { FantasySheet } from "./fantasy-sheet";
import { displayOffer } from "../brand/display-offer";
import { priceSuggestionText } from "@/core/market-conversation";
import { AppIcon } from "./app-icon";

export type MarketChatTarget = { listing: string; name: string; asking: number; suggestPrice?: boolean };
type Props = {
  member: string;
  target?: MarketChatTarget;
  initialRoom?: string;
  initialFocus?: string;
  openFromInbox?: (room: string) => void;
  paused?: boolean;
  close: () => void;
  review: (listing: string, offer: string) => void;
};
export function MarketConversations({ member, target, initialRoom, initialFocus, close, review, openFromInbox, paused = false }: Props) {
  const [focus, setFocus] = useState(initialFocus);
  const highlighted = useRef<HTMLElement>(null);
  const scrolled = useRef(false);
  const [room, setRoom] = useState<string | undefined>(initialRoom),
    [view, setView] = useState<ConversationView>(),
    [body, setBody] = useState(""),
    [price, setPrice] = useState(""),
    [suggestion, setSuggestion] = useState(""),
    [showSuggestion, setShowSuggestion] = useState(target?.suggestPrice === true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [before, setBefore] = useState<string>();
  const lock = useRef(false),
    pending = useRef<{ key: string; request: string } | null>(null);
  const generation = useRef(0);
  const priceForm = useRef<HTMLDetailsElement>(null);
  const priceInput = useRef<HTMLInputElement>(null);
  const fetchResult = useCallback(
    async (path: string, payload?: Record<string, unknown>) => {
      const resp = await boundedFetch(
        "/api/marketplace/conversations" + path,
        payload
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
              cache: "no-store",
            }
          : { cache: "no-store" },
      );
      const data = await resp.json();
      if (!resp.ok || data.member !== member)
        throw Error(data.error || "Conversation unavailable.");
      return data.result;
    },
    [member],
  );
  const refresh = useCallback(async () => {
    const current = ++generation.current;
    try {
      const query = new URLSearchParams();
      if (room) query.set("room", room);
      if (before) query.set("before", before);
      else if (focus) query.set("focus", focus);
      const result: ConversationView = await fetchResult("?" + query);
      if (current !== generation.current) return;
      if (!room && target) {
        const existing = result.rooms.find(
          (r) => !r.selling && r.listing === target.listing,
        );
        if (existing) {
          setView(undefined);
          setRoom(existing.id);
          return;
        }
      }
      setView(result);
      setError("");
    } catch (e) {
      if (current === generation.current) {
        setView(undefined);
        setError(e instanceof Error ? e.message : "Could not load messages.");
      }
    }
  }, [room, before, focus, target, fetchResult]);
  useEffect(() => {
    if (focus && !before && !scrolled.current && highlighted.current) {
      highlighted.current.scrollIntoView({ block: "center" });
      scrolled.current = true;
    }
  }, [view, focus, before]);
  useEffect(() => {
    if (paused) return;
    void refresh();
    const tick = () => {
      if (!document.hidden && !lock.current) void refresh();
    };
    const timer = window.setInterval(tick, 20000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      generation.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh, paused]);
  const conversation = room
    ? view?.rooms.find((c) => c.id === room)
    : undefined;
  const listing = conversation?.listing ?? target?.listing;
  const changeRoom = (next?: string) => {
    generation.current++;
    setView(undefined);
    setRoom(next);
    setBefore(undefined);
    setBody("");
    setPrice("");
    setSuggestion("");
    setError("");
    setNotice("");
  };
  const write = async (command: Record<string, unknown>, sentPriceSuggestion = false) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const key = JSON.stringify(command);
    if (pending.current?.key !== key)
      pending.current = { key, request: crypto.randomUUID() };
    try {
      const safety = command.kind === "report" || command.kind === "block";
      const result = await fetchResult(
        "",
        safety ? command : { ...command, request: pending.current.request },
      );
      pending.current = null;
      if (command.kind === "block") {
        close();
        return;
      }
      if (command.kind === "report")
        setNotice(result.recorded ? `Report sent to ${productName} moderation.` : `You have already reported this member. ${productName} has your original report.`);
      setBody("");
      setPrice("");
      setBefore(undefined);
      setFocus(undefined);
      if (result.room && result.room !== room) changeRoom(result.room);
      else if (!focus && !before) await refresh();
      if (sentPriceSuggestion) {
        setSuggestion("");
        setShowSuggestion(false);
        setNotice("Offer sent. Awaiting seller reply.");
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to confirm. Try again.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const asking = conversation?.asking ?? target?.asking ?? 0;
  const proposedPrice = Number(suggestion);
  const validSuggestion = /^\d+$/.test(suggestion) && Number.isSafeInteger(proposedPrice) && proposedPrice > 0 && proposedPrice < asking;
  const offerPrice = Number(price),
    quote =
      Number.isSafeInteger(offerPrice) &&
      offerPrice > 0 &&
      conversation &&
      offerPrice < conversation.asking
        ? sellerQuote(offerPrice, commercialSaleFeePolicy)
        : null;
  const content = (
    <>
      {error && (
        <p role="alert">
          {error}{" "}
          <button
            type="button"
            className="button"
            onClick={() => void refresh()}
          >
            Retry
          </button>
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!view && !error && <p role="status">Loading conversations…</p>}
      {!room && !target && view && (
        <>
          {!view.rooms.length && (
            <p>No trade chats yet. Start one from a listing.</p>
          )}
          {view.rooms.map((c: MarketConversation) => (
            <button
              key={c.id}
              className="button market-thread-link"
              onClick={() => openFromInbox ? openFromInbox(c.id) : changeRoom(c.id)}
            >
              <ChatAvatar name={c.otherName || "Member"} url={c.avatarUrl} size={38} />
              <span className="deal-thread-copy"><strong>{c.name} · #{c.serial}</strong>
              <span className="deal-thread-member">{c.otherName}{!c.open && " · Closed"}</span>
              {c.lastKind && <small className="deal-thread-preview">
                {c.lastKind === "withdraw" ? "Private price withdrawn"
                  : c.lastPrice != null ? `${c.lastKind === "price" ? "Seller’s private price" : c.lastMine ? "You offered" : "Offered"} · ${c.lastPrice.toLocaleString("en-AU")} credits`
                  : `${c.lastMine ? "You: " : ""}${c.preview ?? "Message"}`}
              </small>}</span>
              <span className="deal-chevron" aria-hidden="true">›</span>
            </button>
          ))}
          {view.more && (
            <p>Showing your 100 most recently active conversations.</p>
          )}
        </>
      )}
      {(conversation || (target && !room && view)) && (
        <>
          <p className="deal-chat-member">
            {conversation
              ? `${conversation.otherName} · Copy #${conversation.serial}`
              : "Private chat with seller"}
          </p>
          {conversation && (
            <div className="market-conversation-log">
              {view?.more && (
                <button
                  className="button"
                  onClick={() => setBefore(view.messages[0].id)}
                >
                  Older messages
                </button>
              )}
              {focus && !before && view && !view.messages.length && <p role="status">This message is unavailable.</p>}
              {(before || view?.focusedHistory) && (
                <button className="button" onClick={() => { setBefore(undefined); setFocus(undefined); }}>
                  Latest messages
                </button>
              )}
              {view?.messages.map((m) => (
                <article
                  key={m.id}
                  ref={m.id === focus ? highlighted : undefined}
                  data-highlighted={m.id === focus || undefined}
                  className="market-chat-note"
                  data-mine={m.mine}
                >
                  <small className="deal-chat-author"><ChatAvatar name={m.mine ? view?.self?.handle || "You" : conversation.otherName || "Member"}
                    url={m.mine ? view?.self?.avatarUrl : conversation.avatarUrl} size={24} />
                    {m.mine ? "You" : conversation.otherName} ·{" "}
                    <time dateTime={m.sent} title={new Date(m.sent).toLocaleString("en-AU")}>
                      {new Date(m.sent).toLocaleString("en-AU", { ...(new Date(m.sent).toDateString() === new Date().toDateString() ? {} : { day:"numeric", month:"short" }), hour:"numeric", minute:"2-digit" })}
                    </time>
                  </small>
                  {m.kind === "message" ? (
                    <>
                      <p>{displayOffer(m.body, m.suggestedPrice)}</p>
                      {!before && !view?.focusedHistory && !m.mine && conversation.open && conversation.selling && m.suggestedPrice != null &&
                        m.suggestedPrice < asking && m.id === view?.messages.at(-1)?.id && (
                        <div className="market-deal-actions">
                          <button type="button" className="button" disabled={busy} onClick={() => {
                            setPrice(String(m.suggestedPrice));
                            if (priceForm.current) priceForm.current.open = true;
                            priceInput.current?.focus();
                          }}>Review or counter offer</button>
                          <button type="button" className="button" disabled={busy} onClick={() =>
                            void write({ kind: "message", room, listing, body: `I decline the ${m.suggestedPrice!.toLocaleString("en-AU")}-credit offer.` })
                          }>Decline proposed price</button>
                        </div>
                      )}
                    </>
                  ) : m.kind === "withdraw" ? (
                    <p>Private price withdrawn.</p>
                  ) : (
                    <>
                      <strong>
                        {m.price?.toLocaleString()} credits · private offer
                      </strong>
                      {m.active ? (
                        <button
                          className="button"
                          disabled={busy}
                          onClick={() =>
                            m.mine
                              ? void write({ kind: "withdraw", room })
                              : review(conversation.listing, m.id)
                          }
                        >
                          {m.mine
                            ? "Withdraw offer"
                            : "Review private purchase"}
                        </button>
                      ) : (
                        <small>Offer closed</small>
                      )}
                    </>
                  )}
                  {!m.mine && (
                    <details className="deal-message-options">
                      <summary aria-label="Report or block" title="Message options">•••</summary>
                      <button
                        className="button"
                        disabled={busy}
                        onClick={() =>
                          void write({
                            kind: "report",
                            message: m.id,
                            reason: "other",
                          })
                        }
                      >
                        Report to {productName}
                      </button>
                      <button
                        className="button"
                        disabled={busy}
                        onClick={() =>
                          void write({
                            kind: "block",
                            message: m.id,
                            reason: "other",
                          })
                        }
                      >
                        Block member
                      </button>
                    </details>
                  )}
                </article>
              ))}
            </div>
          )}
          {(conversation?.open ?? true) && (
            <>
              {conversation && !conversation.selling && (
                <a
                  className="button"
                  href={`/fantasy/market?sport=${conversation.sport}&listing=${conversation.listing}`}
                >
                  View card
                </a>
              )}
              {!conversation?.selling && asking > 1 && (
                showSuggestion ? (
                  <form onSubmit={(event) => {
                    event.preventDefault();
                    if (validSuggestion) void write({
                      kind: "message", listing, ...(room ? { room } : {}),
                      suggestedPrice: proposedPrice, body: priceSuggestionText(proposedPrice),
                    }, true);
                  }}>
                    <label>
                      Your offer in {creditName}
                      <input type="number" inputMode="numeric" min={1} max={asking - 1} step={1}
                        value={suggestion} onChange={(event) => setSuggestion(event.target.value)} />
                    </label>
                    <p>Asking {asking.toLocaleString("en-AU")} credits. You pay when you confirm a purchase.</p>
                    <button className="button primary" disabled={busy || !validSuggestion}>Send price offer</button>
                  </form>
                ) : (
                  <button className="button" onClick={() => setShowSuggestion(true)}>Suggest a lower price</button>
                )
              )}
              <form className="deal-composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (body.trim())
                    void write({
                      kind: "message",
                      listing,
                      ...(room ? { room } : {}),
                      body: body.trim(),
                    });
                }}
              >
                  <textarea aria-label="Message" rows={1}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    maxLength={500}
                    placeholder="Message…"
                  />
                <button
                  className="button primary" aria-label="Send message"
                  disabled={busy || !body.trim()}
                >
                  <AppIcon name="arrow" />
                </button>
              </form>
              {conversation?.selling && conversation.asking > 0 && (
                <details ref={priceForm}>
                  <summary>Offer a private price</summary>
                  <p>
                    Public asking price: {conversation.asking.toLocaleString()}{" "}
                    credits
                  </p>
                  <label>
                    Private price in credits
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={conversation.asking - 1}
                      ref={priceInput}
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                    />
                  </label>
                  {quote && (
                    <p>
                      Seller fee {quote.fee.toLocaleString()} · You receive{" "}
                      {quote.net.toLocaleString()} credits
                    </p>
                  )}
                  <p>
                    Expires in 24 hours or when the listing changes. The buyer confirms before paying.
                  </p>
                  <button
                    className="button primary"
                    disabled={busy || !quote}
                    onClick={() =>
                      void write({
                        kind: "price",
                        room,
                        price: offerPrice,
                        revision: conversation.revision,
                      })
                    }
                  >
                    Confirm private price
                  </button>
                </details>
              )}
            </>
          )}
          {conversation && !conversation.open && <p>This listing is closed.</p>}
        </>
      )}
    </>
  );
  if (openFromInbox) return <section className="deal-inbox-chats" aria-label="Price offers and trade chat"><h2>Trade chats</h2>{content}</section>;
  return <FantasySheet title={conversation?.name ?? target?.name ?? "Trade chat"} onClose={close} className="market-purchase-sheet deal-chat-sheet">{content}</FantasySheet>;
}
