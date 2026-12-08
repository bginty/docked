"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { NavigationShortcut } from "./navigation-shortcut";
import { MarketFilters, MarketListings, useMarketLayout } from "./market-browse";
import { DealAlertSettings } from "./offer-alert-switch";
import { AppIcon } from "./app-icon";
import { MarketSwapOffer, SwapCardFace } from "./market-swap-offer";
import { MarketConversations, type MarketChatTarget } from "./market-conversations";
import type { MarketplaceView } from "@/core/marketplace";
import { boundedFetch } from "@/core/bounded-request";
import { rarityLabel } from "@/core/card-rarity";
import { cardIdentity } from "@/core/card-display";
import { CollectibleViewer, type ViewerCard } from "./collectible-viewer";
import { FantasyCardArtwork } from "./fantasy-card-artwork";
import { FantasySheet } from "./fantasy-sheet";
import { useEnvironmentPresentation } from "./environment-context";
import { MarketListingDialog, useMarketCommand } from "./market-listing-dialog";
import { useSport } from "./sport-context";
import {
  completedAcquisition,
  type CompletedAcquisition,
} from "@/core/purchase-celebration";
import { PurchaseCelebration } from "./purchase-celebration";
import { CompactCollectible } from "./compact-collectible";
type Row = MarketplaceView["rows"][number];
type Review = {
  review: string;
  listing: string;
  price: number;
  fee: number;
  net: number;
  policy: string;
  expires: number;
  privateOffer?: string;
  availableCredits?: number;
  cardSnapshot?: { name: string; serial: number };
};
const tabs = [
  ["browse", "Browse"],
  ["listings", "My Listings"],
  ["activity", "Activity"],
  ["swaps", "Deals"],
] as const;
export function Marketplace({ member }: { member: string }) {
  // An account change must clear every private result and nested view before
  // the new account's read completes, even when its query string is unchanged.
  return <MemberMarketplace key={member} member={member} />;
}
function MemberMarketplace({ member }: { member: string }) {
  const marketLayout = useMarketLayout();
  const { commercialSurface } = useEnvironmentPresentation();
  const [chat, setChat] = useState<{ target?: MarketChatTarget; initialRoom?: string; focus?: string } | null>(null);
  const [openingSwapChat, setOpeningSwapChat] = useState<string | null>(null);
  const [swapChatError, setSwapChatError] = useState("");
  const swapChatRequest = useRef(0);
  const [acquisition, setAcquisition] = useState<CompletedAcquisition | null>(
    null,
  );
  const { sport } = useSport();
  const [routeParams, setParams] = useState<URLSearchParams | null>(null),
    [response, setResponse] = useState<{
      key: string;
      state: MarketplaceView;
    } | null>(null),
    [failure, setFailure] = useState<{ key: string; message: string } | null>(
      null,
    ),
    [loading, setLoading] = useState(true);
  const [card, setCard] = useState<ViewerCard | null>(null),
    [manage, setManage] = useState<Row | null>(null),
    [detail, setDetail] = useState<Row | null>(null),
    [review, setReview] = useState<Review | null>(null),
    [receipt, setReceipt] = useState<Record<string, unknown> | null>(null);
  const params = routeParams ?? new URLSearchParams();
  const routeReady = routeParams !== null;
  const previousChatOpen = useRef(false);
  const generation = useRef(0),
    busyRef = useRef(false);
  const activeRead = useRef<AbortController | null>(null);
  const invalidateRead = useCallback(() => {
    generation.current++;
    activeRead.current?.abort();
    activeRead.current = null;
  }, []);
  const tab = ["browse", "listings", "activity", "swaps"].includes(
    params.get("tab") ?? "",
  )
    ? params.get("tab")!
    : "browse";
  function closeConversation() {
    setChat(null);
    const url = new URL(location.href);
    if (url.searchParams.has("offerRoom")) {
      url.searchParams.delete("offerRoom");
      url.searchParams.delete("focus");
      history.replaceState(history.state, "", url);
      setParams(new URLSearchParams(url.search));
    }
  }
  const query = new URLSearchParams(params);
  query.delete("offerRoom");
  query.delete("focus");
  query.set("tab", tab);
  query.set("sport", sport);
  if (
    sport === "nfl" &&
    ["K", "KICKER"].includes((query.get("position") ?? "").toUpperCase())
  ) {
    query.delete("position");
    query.delete("cursor");
  }
  const queryString = query.toString();
  const data = response?.key === queryString ? response.state : null;
  const chatOpen = chat !== null && data?.conversationsEnabled === true;
  const error = failure?.key === queryString ? failure.message : "";
  const {
    busy,
    error: commandError,
    pending,
    send,
  } = useMarketCommand(member, (r, c, confirmed) => {
    // A pre-command read must not overwrite the confirmed command's state.
    // marketChanged schedules the fresh read after the busy state has settled.
    invalidateRead();
    // A confirmed sale/cancellation is final even if the background refresh is
    // delayed or this page is hidden. Do not leave a completed listing actionable.
    // The POST's default query differs from this page, so keep its filters and
    // remove only the exact confirmed listing; use its authoritative wallet.
    if (r.status === "SOLD" || r.status === "CANCELLED") {
      setResponse((current) => {
        if (!current || current.state.query.tab === "activity") return current;
        const rows = current.state.rows.filter((row) => row.id !== r.listing);
        return {
          ...current,
          state: {
            ...current.state,
            rows,
            total: Math.max(
              0,
              current.state.total - (current.state.rows.length - rows.length),
            ),
            wallet: confirmed.wallet,
          },
        };
      });
    }
    if (
      typeof r.offer === "string" &&
      typeof r.status === "string" &&
      ["COMPLETED", "DECLINED", "CANCELLED"].includes(r.status)
    ) {
      const status = r.status;
      setResponse(
        (current) =>
          current && {
            ...current,
            state: {
              ...current.state,
              wallet: confirmed.wallet,
              swaps: current.state.swaps?.map((s) =>
                s.id === r.offer ? { ...s, status } : s,
              ),
            },
          },
      );
    }
    if (c.kind === "review-buy") setReview({ ...r, availableCredits: confirmed.wallet.spendable } as Review);
    else {
      if (c.kind === "offer-swap" && r.status === "OPEN") {
        const inbox = new URLSearchParams({ sport, tab: "swaps" });
        history.replaceState({}, "", `?${inbox}`);
        setParams(inbox);
      }
      setAcquisition(completedAcquisition(r, c));
      setReceipt(r);
      setReview(null);
      setDetail(null);
    }
  });
  busyRef.current = busy;
  useEffect(() => {
    if (commandError && !pending) setReview(null);
  }, [commandError, pending]);
  const refresh = useCallback(
    async (background = false) => {
      // Poll/resume signals join the current read. Superseding a 10–15s read
      // every 10s would discard every response before it could be displayed.
      if (busyRef.current || activeRead.current) return;
      const controller = new AbortController();
      activeRead.current = controller;
      const token = ++generation.current;
      if (!background) setLoading(true);
      try {
        const r = await boundedFetch(`/api/marketplace?${queryString}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const d = await r.json();
        if (!r.ok) throw Error(d.error || "Marketplace unavailable.");
        if (d.state.member !== member)
          throw Error("Account changed. Sign in again.");
        if (token === generation.current) {
          setResponse({ key: queryString, state: d.state });
          setFailure(null);
        }
      } catch (e) {
        if (token === generation.current)
          setFailure({
            key: queryString,
            message:
              e instanceof Error ? e.message : "Marketplace unavailable.",
          });
      } finally {
        if (activeRead.current === controller) activeRead.current = null;
        if (token === generation.current) setLoading(false);
      }
    },
    [queryString, member],
  );
  useEffect(() => {
    const back = () => {
      const url = new URL(location.href);
      const id = url.searchParams.get("offerRoom");
      if (id && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
        url.searchParams.set("tab", "swaps");
        url.searchParams.delete("listing");
        if (url.href !== location.href) history.replaceState(history.state, "", url);
        const focus = url.searchParams.get("focus") ?? "";
        setChat({ initialRoom: id, focus: /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(focus) ? focus : undefined });
      } else {
        // Opening chat from a listing releases the listing sheet's history entry.
        // That popstate must keep the new composer open.
        setChat(current => current?.initialRoom ? null : current);
      }
      setParams(url.searchParams);
    };
    back();
    window.addEventListener("popstate", back);
    return () => {
      window.removeEventListener("popstate", back);
    };
  }, []);
  useEffect(() => {
    if (!routeReady) return;
    void refresh();
    const update = () => {
      if (!document.hidden) void refresh(true);
    };
    const changed = () => {
      // Mutation signals are different from polling: invalidate even while
      // hidden so a later resume never joins a read started before the write.
      invalidateRead();
      update();
    };
    for (const event of ["focus", "online", "docked-app-resume"])
      window.addEventListener(event, update);
    window.addEventListener("docked-market-changed", changed);
    document.addEventListener("visibilitychange", update);
    return () => {
      invalidateRead();
      for (const event of ["focus", "online", "docked-app-resume"])
        window.removeEventListener(event, update);
      window.removeEventListener("docked-market-changed", changed);
      document.removeEventListener("visibilitychange", update);
    };
  }, [refresh, invalidateRead, routeReady]);
  useEffect(() => {
    const returningToListings = previousChatOpen.current && !chatOpen;
    previousChatOpen.current = chatOpen;
    if (!routeReady || chatOpen) return;
    if (returningToListings && !document.hidden) void refresh(true);
    const timer = setInterval(() => {
      if (!document.hidden) void refresh(true);
    }, 10_000);
    return () => clearInterval(timer);
  }, [refresh, routeReady, chatOpen]);
  const navigate = (changes: Record<string, string>, cursor = false) => {
    if (busy) return;
    const p = new URLSearchParams(params);
    if (!cursor) p.delete("cursor");
    for (const [k, v] of Object.entries(changes)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    p.set("sport", sport);
    history.pushState({}, "", `?${p}`);
    setParams(p);
    setDetail(null);
    setReview(null);
    setReceipt(null);
  };
  const selected = detail
    ? (data?.rows.find((r) => r.id === detail.id) ?? detail)
    : data?.rows.find((r) => r.id === params.get("listing"));
  const close = () => {
    setDetail(null);
    setReview(null);
    if (params.has("listing")) navigate({ listing: "" });
  };
  function reviewPrivate(listing: string, privateOffer: string) {
    closeConversation();
    close();
    void send({ kind: "review-buy", listing, privateOffer });
  }
  function openDealRoom(id: string) {
    navigate({ tab: "swaps", offerRoom: id, listing: "" });
    setChat({ initialRoom: id });
  }
  async function openSwapChat(offer: string) {
    const request = ++swapChatRequest.current;
    setOpeningSwapChat(offer);
    setSwapChatError("");
    try {
      const response = await boundedFetch("/api/marketplace/conversations", {
        method: "POST", headers: {"Content-Type":"application/json"},
        body: JSON.stringify({kind:"swap-chat", offer}),
      });
      const reply = await response.json();
      if (!response.ok || reply.member !== member || typeof reply.result?.room !== "string")
        throw Error(reply.error || "Conversation unavailable.");
      if (request === swapChatRequest.current && new URLSearchParams(location.search).get("tab") === "swaps")
        openDealRoom(reply.result.room);
    } catch (e) {
      if (request === swapChatRequest.current) setSwapChatError(e instanceof Error ? e.message : "Could not open trade chat.");
    } finally {
      if (request === swapChatRequest.current) setOpeningSwapChat(null);
    }
  }
  return (
    <main className="marketplace fixed-market" data-market-ready={!!data}>
      <header className="market-heading market-banner">
        <div className="market-card-fan" aria-hidden="true"><i/><i/><i/></div>
        <h1>{tab === "swaps" ? "Deals" : "Marketplace"}</h1>
        {tab !== "swaps" && <p>
          {commercialSurface
            ? data?.offersEnabled
              ? "Buy, sell and swap cards using Docked Credits."
              : "Buy and sell cards using Docked Credits."
            : "Docked Credits · Test credits have no cash value."}
        </p>}
      </header>
      {response?.state.conversationsEnabled && <DealAlertSettings />}
      {data?.purchaseRequired && <p role="status">To sell or trade cards, first buy Docked Credits in the app. Both members need a verified purchase.</p>}
      <nav
        className="period-tabs market-tabs"
        aria-label="Marketplace sections"
      >
        {tabs
          .filter(
            ([id]) =>
              id !== "swaps" ||
              data?.conversationsEnabled || (commercialSurface &&
                (data?.swapInboxAvailable ||
                  data?.offersEnabled ||
                  tab === "swaps" ||
                  data?.swaps?.length)),
          )
          .map(([id, label]) => (
            <button
              className="button"
              key={id}
              aria-current={tab === id ? "page" : undefined}
              onClick={() =>
                navigate({
                  tab: id,
                  listing: "",
                  cursor: "",
                  listingType: "",
                  min: "",
                  max: "",
                  sort: "",
                  q: "",
                  rarity: "",
                  position: "",
                  own: "",
                  status: "",
                })
              }
            >
              <AppIcon name={({browse:"grid", listings:"save", activity:"edge", swaps:"comment"} as const)[id]} size={16} />{label}
              {id === "swaps" && !!data?.pendingIncomingSwaps && <span className="market-deal-count" aria-label={data.pendingIncomingSwaps + " incoming swap offers"}>{data.pendingIncomingSwaps}</span>}
            </button>
          ))}
      </nav>
      {!selected && commandError && !pending && (
        <p role="alert">{commandError}</p>
      )}
      {data?.marketUpdate && tab === "activity" && (
        <p role="status" className="market-private-update">
          {data.marketUpdate.kind === "sale"
            ? "Your sale or purchase receipt is available in Activity."
            : data.marketUpdate.kind === "swap"
              ? "Your completed exchange is in Deals."
              : "You have an offer update in Deals."}{" "}
          <time dateTime={data.marketUpdate.at}>
            {new Date(data.marketUpdate.at).toLocaleString("en-AU")}
          </time>
        </p>
      )}
      {error && (
        <div className="market-error" role="alert">
          <p>{error}</p>
          <button className="button" onClick={() => void refresh()}>
            Retry
          </button>
        </div>
      )}
      {pending && !selected && (
        <section role="status">
          <p>A previous request needs confirmation.</p>
          {commandError && <p role="alert">{commandError}</p>}
          <button
            className="button"
            disabled={busy}
            onClick={() => void send(pending.command, true)}
          >
            Check original request
          </button>
        </section>
      )}
      {acquisition && (
        <PurchaseCelebration
          receipt={acquisition}
          member={member}
          onClose={() => setAcquisition(null)}
        />
      )}
      {receipt && !acquisition && (
        <section className="market-confirmed" role="status">
          <h2>{receipt.offer && receipt.status === "OPEN" ? "Swap offer sent" : "Request confirmed"}</h2>
          {receipt.offer && receipt.status === "OPEN" ? (
            <p>Waiting for the other member to accept. Both cards stay with their current owners until then.</p>
          ) : <>
          {receipt.price !== undefined && (
            <p>{Number(receipt.price).toLocaleString()} Docked Credits</p>
          )}
          <NavigationShortcut
            compact
            icon="save"
            href={`/fantasy/cards?sport=${sport}`}
          >
            View collection
          </NavigationShortcut>
          <button
            className="button"
            onClick={() => navigate({ tab: "activity" })}
          >
            View activity
          </button>
          </>}
        </section>
      )}
      {tab === "browse" && params.has("give") && data && (
        <p role="status">
          {data.swapCards?.some((c) => c.id === params.get("give"))
            ? "Choose the listed card you want in return."
            : "The card you selected is unavailable for a swap."}
        </p>
      )}
      {tab === "browse" && <MarketFilters params={params} positions={data?.positions ?? []} navigate={navigate} />}
      {!data && !error && (
        <div
          className="market-list-loading"
          role="status"
          aria-label="Loading marketplace"
          aria-busy="true"
        >
          <span>Loading {tab === "activity" ? "activity" : "listings"}…</span>
          {[0, 1, 2].map((n) => (
            <div key={n} className="market-row-skeleton" aria-hidden="true" />
          ))}
        </div>
      )}
      {loading && data && (
        <p className="small-note" role="status">
          Updating marketplace…
        </p>
      )}
      {tab === "swaps" && data && (
        <section className="deal-directory" aria-label="Deals inbox">
          {data.conversationsEnabled && (
            <MarketConversations member={member} close={closeConversation} review={reviewPrivate} paused={!!chat}
              openFromInbox={openDealRoom} />
          )}
          <div className="deal-inbox-swaps">
          {data.swapInboxAvailable && <h2>Card swaps</h2>}
          {swapChatError && <p role="alert">{swapChatError}</p>}
          {data.swaps?.length === 0 && <p>No incoming or outgoing card swaps.</p>}
          {data.swaps?.map((s) => (
            <article key={s.id} className="market-tile deal-swap">
              <h3>
                {s.incoming ? "Incoming" : "Outgoing"} · {s.status}
              </h3>
              {s.counter && <p>Counteroffer</p>}
              {s.status === "OPEN" ? <div className="swap-review-pair">
                <div><strong>You give</strong><SwapCardFace card={s.given} /></div>
                <div><strong>You receive</strong><SwapCardFace card={s.received} /></div>
              </div> : <p>
                {s.given.name} #{s.given.serial} <span aria-label="for">⇄</span>{" "}
                {s.received.name} #{s.received.serial}
              </p>}
              {s.status === "OPEN" && <p>
                {s.fee === 0 ? "No swap fee." : `${s.incoming ? "The other member pays" : "You pay"} ${s.fee} credits on completion.`}
              </p>}
              {s.status === "OPEN" && (
                <>
                  <p>{s.incoming ? "Your turn" : "Awaiting reply"} · Expires {new Date(s.expires).toLocaleString("en-AU", { day:"numeric",month:"short",hour:"numeric",minute:"2-digit" })}</p>
                  {data.conversationsEnabled && data.offersEnabled && (
                    <button className="button" disabled={busy || !!openingSwapChat} onClick={() => void openSwapChat(s.id)}>
                      {openingSwapChat === s.id ? "Opening chat…" : "Trade chat"}
                    </button>
                  )}
                  {s.incoming && data.offersEnabled && (
                    <>
                      <button
                        className="button"
                        disabled={busy}
                        onClick={() =>
                          void send({
                            kind: "accept-swap",
                            offer: s.id,
                            fee: s.fee,
                          })
                        }
                      >
                        Accept this exchange
                      </button>
                      <MarketSwapOffer
                        cards={data.swapCards ?? []}
                        moreCards={!!data.moreSwapCards}
                        member={member}
                        sport={sport}
                        fee={data.swapFee ?? 50}
                        requested={s.received.id}
                        name={s.received.name}
                        parent={s.id}
                        busy={busy}
                        send={send}
                      />
                    </>
                  )}
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() =>
                      void send({
                        kind: s.incoming ? "decline-swap" : "cancel-swap",
                        offer: s.id,
                      })
                    }
                  >
                    {s.incoming ? "Decline" : "Cancel offer"}
                  </button>
                </>
              )}
              {s.status === "COMPLETED" && <details><summary>Receipt</summary>
                <p>{s.fee === 0 ? "No swap fee." : `${s.incoming ? "The other member" : "You"} paid the ${s.fee}-credit swap fee.`}</p>
                <small>Receipt · swap:{s.id}</small>
              </details>}
            </article>
          ))}
          </div>
        </section>
      )}
      {tab !== "activity" && tab !== "swaps" && data && (
        <section
          aria-label={tab === "listings" ? "My Listings" : "Browse listings"}
        >
          <MarketListings data={data} member={member} {...marketLayout} mine={tab === "listings"} commercial={!!commercialSurface}
            inspect={row => setCard(row.card)} manage={setManage}
            open={row => {
              if (data.offersEnabled) navigate({listing: row.id});
              setDetail(row);
              setReview(null);
            }}
            message={row => setChat({target: {listing: row.id, name: row.card.name, asking: row.card.tier === "CORE" ? 0 : row.price}})}
          />
          {!data.rows.length && !error && (
            <div className="market-empty">
              <h3>
                {tab === "listings"
                  ? "No active listings"
                  : "No listings found"}
              </h3>
              {tab === "listings" ? (
                <NavigationShortcut
                  compact
                  icon="save"
                  href={`/fantasy/cards?sport=${sport}`}
                >
                  Go to collection
                </NavigationShortcut>
              ) : (
                <p>Try another filter or check back soon.</p>
              )}
            </div>
          )}
          <Pagination
            next={data.next}
            cursor={params.get("cursor")}
            navigate={navigate}
          />
          {commercialSurface && <details className="market-trading-period"><summary>Trading rules</summary>
            <p>Core cards can only be swapped during open trade periods.</p>
            {data.seasonalSwaps && <p>{data.freePeriodEnd ? `Free trade through ${data.freePeriodEnd} (Sydney). Eligible members can trade without a prior purchase.` : "Card swaps are closed until the next trade period."}</p>}
          </details>}
        </section>
      )}
      {tab === "activity" && data && (
        <section>
          <h2>Market activity</h2>
          {data.query.sale && (
            <button
              className="button ghost"
              onClick={() => navigate({ sale: "", cursor: "" })}
            >
              View all activity
            </button>
          )}
          <div className="period-tabs" aria-label="Activity filter">
            {[
              ["all", "All"],
              ["purchase", "Bought"],
              ["sale", "Sold"],
              ["cancellation", "Cancelled"],
            ].map(([value, label]) => (
              <button
                className="button"
                key={value}
                aria-pressed={data.query.activityType === value}
                onClick={() => navigate({ activityType: value })}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="market-activity">
            {data.activity.map((a) => (
              <article key={a.id}>
                <div className="market-thumbnail">
                  <CompactCollectible
                    card={a.card}
                    onInspect={() => setCard(a.card)}
                  />
                </div>
                <div className="market-activity-name">
                  <h3>{a.card.name}</h3>
                  <p>
                    {rarityLabel(a.card.tier)} · {cardIdentity(a.card)}
                  </p>
                  <time>
                    {a.at
                      ? new Date(a.at).toLocaleDateString("en-AU")
                      : "Date unavailable"}
                  </time>
                </div>
                <div className="market-activity-amount">
                  <span className={`market-badge ${a.kind}`}>
                    {a.kind === "cancellation"
                      ? "Cancelled"
                      : a.kind === "sale"
                        ? "Sold"
                        : "Bought"}
                  </span>
                  {a.kind === "cancellation" ? (
                    <span>No credits exchanged</span>
                  ) : (
                    <>
                      <strong>
                        {(a.kind === "sale"
                          ? a.net
                          : a.price
                        )?.toLocaleString()}{" "}
                        credits
                      </strong>
                      <span>{a.kind === "sale" ? "You received" : "Paid"}</span>
                    </>
                  )}
                  {a.kind === "sale" && (
                    <small>
                      Sale price {a.price?.toLocaleString()} · Fee{" "}
                      {a.fee?.toLocaleString()}
                    </small>
                  )}
                  {a.status !== "SOLD" && a.kind !== "cancellation" && (
                    <span>{a.status}</span>
                  )}
                  <button
                    className="button"
                    onClick={() =>
                      navigate({ sale: a.listing ?? a.id, cursor: "" })
                    }
                  >
                    Transaction details
                  </button>
                </div>
              </article>
            ))}
          </div>
          {!data.activity.length && !error && (
            <p>No matching marketplace activity yet.</p>
          )}
          <Pagination
            next={data.activityNext}
            cursor={params.get("cursor")}
            navigate={navigate}
          />
        </section>
      )}
      <details className="market-help">
        <summary>Fees & selling</summary>
        <p>
          {commercialSurface ? "Docked charges 5% when your card sells." : "A 5% selling fee is deducted when your card sells, capped at 2,000 credits per sale."} There’s no minimum fee. {data?.conversationsEnabled ? "Buyers pay the public asking price or the private price both members confirm." : "Buyers pay the listed price."}
        </p>
        <p>
          Sell a card for 1,000 credits: the fee is 50 credits and you receive
          950 credits.
        </p>
        <p>
          Fees are rounded to the nearest whole credit. Half a credit rounds up.
        </p>
      </details>
      {manage && (
        <MarketListingDialog
          card={manage.card}
          listing={manage}
          onClose={() => setManage(null)}
          onSaved={() => {
            invalidateRead();
            void refresh(true);
          }}
        />
      )}
      {selected && !chat && !review?.privateOffer && (
        <FantasySheet
          title={selected.card.name}
          historyEntry
          onClose={close}
          className="market-purchase-sheet"
        >
          <div className="market-confirm-card">
            <FantasyCardArtwork
              card={selected.card}
              faceOnly
              onInspect={() => setCard(selected.card)}
            />
          </div>
          <p>
            {rarityLabel(selected.card.tier)} · {cardIdentity(selected.card)}
          </p>
          <p className="market-seller">Seller: {selected.seller}</p>
          {!selected.own && data?.conversationsEnabled && (
            <button
              className="button"
              onClick={() =>
                setChat({
                  target: { listing: selected.id, name: selected.card.name, asking: selected.card.tier === "CORE" ? 0 : selected.price },
                })
              }
            >
              Message seller
            </button>
          )}
          {!selected.own && data?.conversationsEnabled && !review && selected.price > 1 && selected.card.tier !== "CORE" && (
            <button className="button" onClick={() => setChat({ target: {
              listing: selected.id, name: selected.card.name, asking: selected.price, suggestPrice: true,
            } })}>Make a lower offer</button>
          )}
          {commercialSurface && (selected.price === 0 || selected.card.tier === "CORE") ? <p>Swap only</p> : <><strong className="market-price">
            {(review?.price ?? selected.price).toLocaleString()} Docked Credits
          </strong>
          <p>No buyer commission.</p></>}
          {!selected.own && data?.offersEnabled && (
            <MarketSwapOffer
              cards={data.swapCards ?? []}
              moreCards={!!data.moreSwapCards}
              member={member}
              sport={sport}
              fee={data.swapFee ?? 50}
              key={selected.card.id + (params.get("give") ?? "")}
              initialCard={params.get("give") ?? undefined}
              requested={selected.card.id}
              name={selected.card.name}
              busy={busy}
              send={send}
            />
          )}

          {selected.own ? (
            <>
              <p>Your listing</p>
              <button
                className="button"
                onClick={() => navigate({ tab: "listings", listing: "" })}
              >
                My Listings
              </button>
            </>
          ) : commercialSurface && (selected.price === 0 || selected.card.tier === "CORE") ? (
            commandError && <p role="alert">{commandError}</p>
          ) : (
            <>
              {selected.card.transferReason && (
                <p>{selected.card.transferReason}</p>
              )}
              {commandError && <p role="alert">{commandError}</p>}
              {pending && !busy ? (
                <button
                  className="button"
                  onClick={() => void send(pending.command, true)}
                >
                  Check original request
                </button>
              ) : review ? (
                <>
                  <p>You pay {review.price.toLocaleString()} credits.</p>
                  {data && (
                    <p>
                      {data.wallet.spendable >= review.price
                        ? (
                            data.wallet.spendable - review.price
                          ).toLocaleString() + " eligible credits remaining."
                        : "Insufficient eligible credits."}
                    </p>
                  )}
                  <button
                    className="button primary"
                    disabled={busy}
                    onClick={() =>
                      void send({
                        kind: "buy",
                        listing: review.listing,
                        review: review.review,
                        expectedPrice: review.price,
                        policy: review.policy,
                        confirmed: true,
                      })
                    }
                  >
                    {busy ? "Confirming…" : "Confirm purchase"}
                  </button>
                </>
              ) : (
                <button
                  className="button primary"
                  disabled={
                    busy ||
                    !!selected.card.transferReason ||
                    !(data?.purchaseEnabled ?? data?.tradingEnabled)
                  }
                  onClick={() =>
                    void send({ kind: "review-buy", listing: selected.id })
                  }
                >
                  {busy ? "Checking…" : "Review purchase"}
                </button>
              )}
            </>
          )}
        </FantasySheet>
      )}
      {chat && data?.conversationsEnabled && (
        <MarketConversations
          key={chat.initialRoom ? chat.initialRoom + (chat.focus ?? "") : "browse"}
          member={member}
          initialRoom={chat.initialRoom}
          initialFocus={chat.focus}
          target={chat.target}
          close={closeConversation}
          review={reviewPrivate}
        />
      )}
      {review?.privateOffer && (
        <FantasySheet
          title="Confirm private purchase"
          onClose={() => setReview(null)}
        >
          <h3>
            {review.cardSnapshot?.name} · Copy #{review.cardSnapshot?.serial}
          </h3>
          <p>You pay {review.price.toLocaleString()} Docked Credits.</p>
          <p>
            Available at review: {review.availableCredits?.toLocaleString()}{" "}
            credits
          </p>
          <button
            className="button primary"
            disabled={
              busy || !!pending || (review.availableCredits ?? 0) < review.price
            }
            onClick={() =>
              void send({
                kind: "buy",
                listing: review.listing,
                review: review.review,
                privateOffer: review.privateOffer,
                expectedPrice: review.price,
                policy: review.policy,
                confirmed: true,
              })
            }
          >
            Confirm purchase
          </button>
        </FantasySheet>
      )}
      {card && <CollectibleViewer card={card} onClose={() => setCard(null)} />}
    </main>
  );
}
function Pagination({
  next,
  cursor,
  navigate,
}: {
  next: string | null;
  cursor: string | null;
  navigate: (v: Record<string, string>, cursor?: boolean) => void;
}) {
  return (
    <div className="actions market-pagination">
      <button
        className="button"
        disabled={!cursor}
        onClick={() => navigate({ cursor: "" })}
      >
        First page
      </button>
      <button
        className="button"
        disabled={!next}
        onClick={() => navigate({ cursor: next! }, true)}
      >
        Next page
      </button>
    </div>
  );
}
