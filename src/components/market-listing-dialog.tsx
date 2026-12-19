"use client";
import { creditName } from "../brand/customer-brand";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useEnvironmentPresentation } from "./environment-context";
import { boundedFetch } from "@/core/bounded-request";
import type { sellerQuote } from "@/core/credits-policy";
import { cardIdentity } from "@/core/card-display";
import { rarityLabel } from "@/core/card-rarity";
import type { MarketplaceView } from "@/core/marketplace";
import { FantasySheet } from "./fantasy-sheet";
import { FantasyCardArtwork } from "./fantasy-card-artwork";
import type { ViewerCard } from "./collectible-viewer";

export const marketChanged = () => {
  // Let the submitting component leave its busy state before refreshing.
  window.setTimeout(() => {
    window.dispatchEvent(new Event("docked-market-changed"));
    window.dispatchEvent(new Event("docked-app-resume"));
  }, 0);
};
export function useMarketCommand(
  member: string,
  onSuccess: (
    result: Record<string, unknown>,
    command: Record<string, unknown>,
    state: MarketplaceView,
  ) => void,
  { refreshOnClose = false }: { refreshOnClose?: boolean } = {},
) {
  const { commercialSurface } = useEnvironmentPresentation();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [pending, setPending] = useState<{
      request: string;
      command: Record<string, unknown>;
    } | null>(null);
  const lock = useRef(false),
    refreshDue = useRef(false),
    alive = useRef(true),
    success = useRef(onSuccess);
  success.current = onSuccess;
  const key = `docked:market:pending:${member}`;
  useEffect(() => {
    alive.current = true;
    try {
      const value = localStorage.getItem(key);
      if (value) setPending(JSON.parse(value));
    } catch {
      setError(
        "Device storage is unavailable. Please enable it before selling or buying.",
      );
    }
    return () => {
      alive.current = false;
      if (refreshDue.current) {
        refreshDue.current = false;
        marketChanged();
      }
    };
  }, [key]);
  function refreshMarket() {
    // Refreshing the collection closes its viewer. Let this sheet show the
    // outcome first, including when the server has rejected a stale choice.
    if (refreshOnClose && alive.current) refreshDue.current = true;
    else marketChanged();
  }
  const send = async (command: Record<string, unknown>, retry = false) => {
    if (lock.current || (pending && !retry)) return;
    lock.current = true;
    setBusy(true);
    setError("");
    const envelope =
      retry && pending ? pending : { request: crypto.randomUUID(), command };
    try {
      localStorage.setItem(key, JSON.stringify(envelope));
      setPending(envelope);
      if (retry && pending && commercialSurface) {
        const status = await boundedFetch(
          "/api/marketplace?request=" + encodeURIComponent(pending.request),
          { cache: "no-store" },
        );
        if (!status.ok)
          throw Error("Could not check the saved request. Try checking again.");
        const saved = await status.json();
        if (!saved || saved.member !== member || !("result" in saved))
          throw Error("Could not verify the saved request for this account.");
        if (saved.result) {
          const read = await boundedFetch("/api/marketplace", {
            cache: "no-store",
          });
          if (!read.ok)
            throw Error(
              "Your receipt is saved. Check again to load your balance.",
            );
          const { state } = await read.json();
          if (state?.member !== member) throw Error("Account changed.");
          localStorage.removeItem(key);
          if (alive.current) {
            setPending(null);
            success.current(saved.result, envelope.command, state);
          }
          refreshMarket();
          return;
        }
      }
      const r = await boundedFetch("/api/marketplace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(envelope),
      });
      const d = await r.json();
      if (!r.ok) {
        if (d.outcome === "rejected") {
          localStorage.removeItem(key);
          setPending(null);
          refreshMarket();
        }
        throw Error(d.error || "Unable to confirm this request.");
      }
      if (d.state?.member !== member)
        throw Error("Account changed. Sign in again.");
      localStorage.removeItem(key);
      if (alive.current) {
        setPending(null);
        success.current(d.result, envelope.command, d.state);
      }
      refreshMarket();
    } catch (e) {
      if (alive.current)
        setError(
          e instanceof Error
            ? e.message
            : "Connection interrupted. Check the original request.",
        );
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  };
  return { busy, error, pending, send };
}
export function FeeBreakdown({ price, onQuote }: { price: number; onQuote?: (q: ReturnType<typeof sellerQuote>) => void }) {
  const { commercialSurface } = useEnvironmentPresentation();
  const [quote, setQuote] = useState<ReturnType<typeof sellerQuote> | null>(
    null,
  );
  const [error, setError] = useState(false),
    [retry, setRetry] = useState(0);
  const valid =
    Number.isSafeInteger(price) && price >= 1 && price <= 1_000_000_000;
  const q = quote?.price === price ? quote : null;
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    if (!valid) return;
    const timer = setTimeout(() => {
      void boundedFetch(`/api/marketplace/quote?price=${price}`, {
        cache: "no-store",
        signal: controller.signal,
      })
        .then(async (r) => {
          if (!r.ok) throw Error();
          const next = await r.json();
          if (!controller.signal.aborted) { setQuote(next); onQuote?.(next); }
        })
        .catch(() => {
          if (!controller.signal.aborted) setError(true);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [price, valid, retry, onQuote]);
  return (
    <>
      <dl className="market-fees">
        <div>
          <dt>Asking price</dt>
          <dd>{q ? `${q.price.toLocaleString()} credits` : "—"}</dd>
        </div>
        <div>
          <dt>Estimated selling fee</dt>
          <dd>{q ? `${q.fee.toLocaleString()} credits` : "—"}</dd>
        </div>
        <div>
          <dt>You receive</dt>
          <dd>{q ? `${q.net.toLocaleString()} credits` : "—"}</dd>
        </div>
      </dl>
      <p className="market-fee-note">
        {commercialSurface ? "5% seller fee, rounded to the nearest whole credit." : "No minimum fee · capped at 2,000 credits"}
      </p>
      {valid && !q && !error && <p role="status">Updating estimate…</p>}
      {error && (
        <p role="alert">
          Fee estimate unavailable.{" "}
          <button
            type="button"
            className="button"
            onClick={() => setRetry((n) => n + 1)}
          >
            Retry estimate
          </button>
        </p>
      )}
    </>
  );
}
export function MarketListingDialog({
  card,
  listing,
  swapOnly = false,
  onClose,
  onSaved,
}: {
  card: ViewerCard;
  listing?: MarketplaceView["rows"][number];
  swapOnly?: boolean;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const [state, setState] = useState<MarketplaceView | null>(null),
    [loadError, setLoadError] = useState(""),
    [price, setPrice] = useState(String(listing?.price ?? 1000)),
    [remove, setRemove] = useState(false),
    [receipt, setReceipt] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void boundedFetch(
      `/api/marketplace?tab=listings&sell=${encodeURIComponent(card.id)}&sport=${card.sport ?? "nfl"}`,
      { cache: "no-store", signal: controller.signal },
    )
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.error);
        if (!controller.signal.aborted) setState(d.state);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setLoadError(e.message);
      });
    return () => controller.abort();
  }, [card.id, card.sport]);
  return (
    <FantasySheet
      title={listing ? "Manage listing" : swapOnly ? "List for swaps" : "Confirm listing"}
      className="market-listing-sheet"
      historyEntry
      onClose={onClose}
    >
      {!state ? (
        <p role={loadError ? "alert" : "status"}>
          {loadError || "Checking card…"}
        </p>
      ) : (
        <ListingForm
          key={state.member}
          member={state.member}
          card={card}
          listing={listing}
          swapOnly={swapOnly || listing?.price === 0}
          own={state.inventory.find((c) => c.id === card.id)}
          trading={state.tradingEnabled}
          swapListingAllowed={!!state.seasonalSwaps && state.tradingEnabled && state.offersEnabled && !!state.swapCards?.some((c) => c.id === card.id)}
          price={price}
          setPrice={setPrice}
          remove={remove}
          setRemove={setRemove}
          receipt={receipt}
          setReceipt={setReceipt}
          onSaved={onSaved}
          onClose={onClose}
        />
      )}
    </FantasySheet>
  );
}
function ListingForm({
  member,
  card,
  listing,
  swapOnly,
  own,
  trading,
  swapListingAllowed,
  price,
  setPrice,
  remove,
  setRemove,
  receipt,
  setReceipt,
  onSaved,
  onClose,
}: {
  member: string;
  card: ViewerCard;
  listing?: MarketplaceView["rows"][number];
  swapOnly: boolean;
  own: MarketplaceView["inventory"][number] | undefined;
  trading: boolean;
  swapListingAllowed: boolean;
  price: string;
  setPrice: (s: string) => void;
  remove: boolean;
  setRemove: (v: boolean) => void;
  receipt: Record<string, unknown> | null;
  setReceipt: (v: Record<string, unknown>) => void;
  onSaved?: () => void;
  onClose: () => void;
}) {
  const { busy, error, pending, send } = useMarketCommand(member, (r, c) => {
    setReceipt({
      ...r,
      confirmedKind: c.kind,
      matchesCard:
        c.card === card.id || (!!listing && c.listing === listing.id),
    });
    onSaved?.();
    if ((c.kind === "list-core-swap" || c.kind === "list-for-swaps") && c.card === card.id && r.status === "OPEN") {
      window.dispatchEvent(new Event("docked-card-listed-for-swaps"));
    }
  });
  const { commercialSurface } = useEnvironmentPresentation();
  const swapListing = commercialSurface && (swapOnly || card.tier === "CORE");
  const [estimate, setEstimate] = useState<ReturnType<typeof sellerQuote> | null>(null);
  const value = /^\d+$/.test(price) ? Number(price) : NaN,
    valid = Number.isSafeInteger(value) && value >= 1 && value <= 1_000_000_000;
  const confirmed = !!estimate && estimate.price === value;
  const policy = commercialSurface && confirmed ? { policy: estimate.policy } : {};
  const restriction = !own
    ? "Only the current owner can sell this card."
    : !listing && own.listed
      ? "This card is already listed."
      : own.transferReason ||
        (!trading ? "Card sales are temporarily unavailable." : "");
  if (receipt)
    return (
      <div className="market-confirmed" role="status">
        <h3>
          {!receipt.matchesCard
            ? "Original request confirmed"
            : receipt.status === "CANCELLED"
              ? "Listing removed"
              : receipt.confirmedKind === "reprice-listing"
                ? "Price saved"
                : "Card listed"}
        </h3>
        {!!receipt.matchesCard && <p>{card.name}</p>}
        <div className="actions">
          {!!receipt.listing && receipt.status !== "CANCELLED" && (
            <Link
              className="button primary"
              href={`/fantasy/market?listing=${encodeURIComponent(String(receipt.listing))}&sport=${card.sport ?? "nfl"}`}
            >
              View listing
            </Link>
          )}
          <Link
            className="button"
            href={`/fantasy/market?tab=listings&sport=${card.sport ?? "nfl"}`}
          >
            My Listings
          </Link>
          <button className="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    );
  return (
    <>
      <p>{swapListing ? "Show this card in the Marketplace for other members to offer a card in return. You choose which offer to accept." : `Sell for ${creditName}`}</p>
      <div className={listing ? "market-manage-card" : "market-confirm-card"}>
        <div className="market-listing-artwork">
          <FantasyCardArtwork card={card} faceOnly />
        </div>
        <div>
          <strong>{card.name}</strong>
          <p>
            {rarityLabel(card.tier)} · {cardIdentity(card)}
          </p>
          {listing && <p className="market-seller">Seller: {listing.seller}</p>}
        </div>
      </div>
      {swapListing ? (
        <>
          {!listing && <button className="button primary" disabled={busy || !!pending || !!restriction || !swapListingAllowed}
            onClick={() => void send({kind: "list-for-swaps", card: card.id})}>List for swaps only</button>}
          {restriction && !listing && <p role="status">{restriction}</p>}
          {error && <p role="alert">{error}</p>}
          {pending && !busy && <button className="button" onClick={() => void send(pending.command, true)}>{["list", "reprice-listing", "cancel-listing", "list-for-swaps"].includes(String(pending.command.kind)) ? "Check listing status" : "Check original request"}</button>}
        </>
      ) : <form
        onSubmit={(e) => {
          e.preventDefault();
          if (confirmed && valid && !restriction)
            void send(
              listing
                ? {
                    kind: "reprice-listing",
                    listing: listing.id,
                    price: value,
                    ...policy,
                    expectedRevision: listing.revision,
                  }
                : {
                    kind: "list",
                    card: card.id,
                    price: value,
                    ...policy,
                    preference: "sell",
                  },
            );
        }}
      >
        <label htmlFor="market-asking">
          {listing ? "New asking price" : "Your asking price"}
        </label>
        <div className="market-price-input">
          <input
            id="market-asking"
            inputMode="numeric"
            pattern="[0-9]+"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            disabled={busy || !!pending}
            required
          />
          <span>credits</span>
        </div>
        {!valid && (
          <p role="alert">
            Enter a whole-credit price from 1 to 1,000,000,000.
          </p>
        )}
        <FeeBreakdown price={value} onQuote={setEstimate} />
        {restriction && <p role="alert">{restriction}</p>}
        {error && <p role="alert">{error}</p>}
        {pending && !busy ? (
          <button
            type="button"
            className="button"
            onClick={() => void send(pending.command, true)}
          >
            {["list", "reprice-listing", "cancel-listing", "list-for-swaps"].includes(String(pending.command.kind)) ? "Check listing status" : "Check original request"}
          </button>
        ) : (
          <div className="actions">
            <button
              type="button"
              className="button"
              onClick={onClose}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              className="button primary"
              disabled={busy || !confirmed || !valid || !!restriction}
            >
              {busy ? "Confirming…" : listing ? "Save price" : "List card"}
            </button>
          </div>
        )}
      </form>}
      {listing && (
        <div className="market-remove">
          {remove ? (
            <>
              <p>Remove this listing from the marketplace?</p>
              <button
                className="button danger"
                disabled={busy || !!pending}
                onClick={() =>
                  void send({
                    kind: "cancel-listing",
                    listing: listing.id,
                    expectedRevision: listing.revision,
                  })
                }
              >
                Confirm removal
              </button>
              <button
                className="button"
                onClick={() => setRemove(false)}
                disabled={busy}
              >
                Keep listing
              </button>
            </>
          ) : (
            <button
              className="button danger"
              onClick={() => setRemove(true)}
              disabled={busy || !!pending}
            >
              Remove listing
            </button>
          )}
        </div>
      )}
    </>
  );
}
