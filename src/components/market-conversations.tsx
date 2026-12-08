"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";
import type {
  ConversationView,
  MarketConversation,
} from "@/core/market-conversation";
import { commercialSaleFeePolicy, sellerQuote } from "@/core/credits-policy";
import { FantasySheet } from "./fantasy-sheet";
import { priceSuggestionText } from "@/core/market-conversation";
import { OfferAlertSwitch } from "./offer-alert-switch";

export type MarketChatTarget = { listing: string; name: string; asking: number; suggestPrice?: boolean };
type Props = {
  member: string;
  target?: MarketChatTarget;
  initialRoom?: string;
  close: () => void;
  review: (listing: string, offer: string) => void;
};
export function MarketConversations({ member, target, initialRoom, close, review }: Props) {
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
  }, [room, before, target, fetchResult]);
  useEffect(() => {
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
  }, [refresh]);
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
        setNotice(result.recorded ? "Report sent to Docked moderation." : "You have already reported this member. Docked has your original report.");
      setBody("");
      setPrice("");
      setBefore(undefined);
      if (result.room && result.room !== room) changeRoom(result.room);
      else await refresh();
      if (sentPriceSuggestion) {
        setSuggestion("");
        setShowSuggestion(false);
        setNotice("Offer sent to the seller. If they confirm a private price, you can review and accept it here.");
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
  return (
    <FantasySheet
      title={conversation?.name ?? target?.name ?? "Marketplace messages"}
      onClose={close}
      className="market-purchase-sheet"
    >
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
          <OfferAlertSwitch />
          {!view.rooms.length && (
            <p>
              Your conversations will appear here when someone messages about a
              listing.
            </p>
          )}
          {view.rooms.map((c: MarketConversation) => (
            <button
              key={c.id}
              className="button market-thread-link"
              onClick={() => changeRoom(c.id)}
            >
              {c.name} · #{c.serial}{" "}
              <span>
                {c.otherName} · {c.open ? "Open listing" : "Closed listing"}
              </span>
            </button>
          ))}
          {view.more && (
            <p>Showing your 100 most recently active conversations.</p>
          )}
        </>
      )}
      {(conversation || (target && !room && view)) && (
        <>
          <p>
            {conversation
              ? `Copy #${conversation.serial} · ${conversation.otherName}`
              : "Private message to the seller"}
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
              {before && (
                <button className="button" onClick={() => setBefore(undefined)}>
                  Latest messages
                </button>
              )}
              {view?.messages.map((m) => (
                <article
                  key={m.id}
                  className="market-chat-note"
                  data-mine={m.mine}
                >
                  <small>
                    {m.mine ? "You" : conversation.otherName} ·{" "}
                    {new Date(m.sent).toLocaleString("en-AU")}
                  </small>
                  {m.kind === "message" ? (
                    <p>{m.body}</p>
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
                    <details>
                      <summary>Report or block</summary>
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
                        Report to Docked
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
                  View card and trade options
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
                      Your offer in Docked Credits
                      <input type="number" inputMode="numeric" min={1} max={asking - 1} step={1}
                        value={suggestion} onChange={(event) => setSuggestion(event.target.value)} />
                    </label>
                    <p>Asking price {asking.toLocaleString("en-AU")} credits. Only the seller sees your offer. You pay after you both confirm.</p>
                    <button className="button primary" disabled={busy || !validSuggestion}>Send price offer</button>
                  </form>
                ) : (
                  <button className="button" onClick={() => setShowSuggestion(true)}>Suggest a lower price</button>
                )
              )}
              <form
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
                <label>
                  Message
                  <textarea
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    maxLength={500}
                    placeholder="Ask about a price or suggest a player"
                  />
                </label>
                <button
                  className="button primary"
                  disabled={busy || !body.trim()}
                >
                  Send message
                </button>
              </form>
              {conversation?.selling && conversation.asking > 0 && (
                <details>
                  <summary>Offer this buyer a private price</summary>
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
                    Valid for 24 hours while this listing is available. The
                    buyer must confirm the purchase.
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
    </FantasySheet>
  );
}
