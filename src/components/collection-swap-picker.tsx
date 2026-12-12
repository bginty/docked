"use client";
import { sportDisplayName } from "@/core/customer-sports";
import { useEffect, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";
import { rarityLabel } from "@/core/card-rarity";
import type { MarketplaceView } from "@/core/marketplace";
import { CollectibleFace } from "./collectible-face";
import type { ViewerCard } from "./collectible-viewer";
import { FantasySheet } from "./fantasy-sheet";
import { useMarketCommand } from "./market-listing-dialog";

export function CollectionSwapPicker({
  card,
  member,
  onClose,
}: {
  card: ViewerCard;
  member: string;
  onClose: () => void;
}) {
  const [pages, setPages] = useState([""]);
  const [sport, setSport] = useState(card.sport);
  const [selectedId, setSelectedId] = useState("");
  const [view, setView] = useState<MarketplaceView | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [sent, setSent] = useState(false);
  const cursor = pages[pages.length - 1];
  const { busy, pending, error, send } = useMarketCommand(
    member,
    (result, command) => {
      if (
        command.kind === "offer-swap" &&
        command.offered === card.id &&
        result.status === "OPEN"
      )
        setSent(true);
    },
    { refreshOnClose: true },
  );
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      tab: "browse",
      sport,
      own: "exclude",
      give: card.id,
      cursor,
    });
    async function load() {
      try {
        const response = await boundedFetch(`/api/marketplace?${query}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw Error();
        const { state }: { state: MarketplaceView } = await response.json();
        if (state.member !== member) throw Error();
        if (!controller.signal.aborted) setView(state);
      } catch {
        if (!controller.signal.aborted) setLoadError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [member, card.id, sport, cursor, retry]);

  function clearPage() {
    setView(null);
    setSelectedId("");
    setLoadError(false);
  }
  const rows =
    view?.rows.filter(
      (row) =>
        row.status === "OPEN" &&
        !row.own &&
        row.card.id !== card.id &&
        !row.card.transferReason,
    ) ?? [];
  const selected = rows.find((row) => row.card.id === selectedId);
  const fee = view?.swapFee;
  const eligible =
    view?.offersEnabled && view.swapCards?.some((copy) => copy.id === card.id);
  const canSend =
    eligible &&
    typeof fee === "number" &&
    Number.isSafeInteger(fee) &&
    fee >= 0 &&
    !!selected;
  const original =
    pending?.command.kind === "offer-swap" &&
    pending.command.offered === card.id;
  return (
    <FantasySheet
      title="Choose a card to receive"
      className="market-listing-sheet"
      historyEntry
      onClose={onClose}
    >
      {sent ? (
        <div role="status">
          <h3>Swap offer sent</h3>
          <p>
            Waiting for the other member to accept. Only you and the recipient can see this proposal.
          </p>
          <a className="button primary" href={`/fantasy/market?sport=${card.sport}&tab=swaps`}>View outgoing offer</a>
          <button type="button" className="button" onClick={onClose}>
            Done
          </button>
        </div>
      ) : (
        <>
          <p>
            You give <strong>{card.name}</strong> · {rarityLabel(card.tier)} ·
            Copy #{card.serial}
          </p>
          <label>
            Sport{" "}
            <select
              aria-label="Sport"
              value={sport}
              disabled={busy || !!pending}
              onChange={(event) => {
                clearPage();
                setPages([""]);
                setSport(event.target.value as typeof sport);
              }}
            >
              {["nfl", "afl", "nrl"].map((s) => (
                <option key={s} value={s}>
                  {sportDisplayName(s)}
                </option>
              ))}
            </select>
          </label>
          {loadError ? (
            <p role="alert">
              Couldn’t load cards for this swap.{" "}
              <button
                type="button"
                className="button"
                onClick={() => {
                  clearPage();
                  setRetry((n) => n + 1);
                }}
              >
                Try again
              </button>
            </p>
          ) : !view ? (
            <p role="status">Loading available cards…</p>
          ) : !view.offersEnabled ? (
            <p role="status">
              Swaps are currently unavailable for your account.
            </p>
          ) : !eligible ? (
            <p role="status">This copy is no longer available to offer.</p>
          ) : (
            <>
              <fieldset className="swap-choices" disabled={busy || !!pending}>
                <legend>Cards from other members</legend>
                {rows.length === 0 && (
                  <p role="status">
                    No {sportDisplayName(sport)} cards are available to request on
                    this page. Check another sport or come back later.
                  </p>
                )}
                <div className="swap-card-grid">
                  {rows.map(({ card: target, seller }) => (
                    <button
                      key={target.id}
                      type="button"
                      className="swap-card-option"
                      data-card-id={target.id}
                      aria-label={`${target.name}, ${rarityLabel(target.tier)}, copy #${target.serial}, listed by ${seller}`}
                      aria-pressed={selectedId === target.id}
                      onClick={() => setSelectedId(target.id)}
                    >
                      <span className="swap-card-face">
                        <CollectibleFace card={target} variant="compact" />
                        {target.tier === "CORE" && <span className="swap-copy">Copy #{target.serial}</span>}
                        <span className="market-seller">Listed by {seller}</span>
                      </span>
                      {selectedId === target.id && (
                        <span className="swap-check" aria-hidden="true">
                          ✓
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                {(pages.length > 1 || view.next) && (
                  <div className="swap-pages">
                    <button
                      type="button"
                      className="button"
                      disabled={pages.length === 1}
                      onClick={() => {
                        clearPage();
                        setPages((p) => p.slice(0, -1));
                      }}
                    >
                      Previous
                    </button>
                    <span>Page {pages.length}</span>
                    <button
                      type="button"
                      className="button"
                      disabled={!view.next}
                      onClick={() => {
                        if (view.next) {
                          clearPage();
                          setPages([...pages, view.next]);
                        }
                      }}
                    >
                      Next
                    </button>
                  </div>
                )}
              </fieldset>
              {selected && (
                <p role="status">
                  You receive <strong>{selected.card.name}</strong> · Copy #
                  {selected.card.serial} from {selected.seller}.{" "}
                  {fee === 0
                    ? "This swap is free."
                    : typeof fee === "number"
                      ? `You pay ${fee} credits on completion.`
                      : "Fee unavailable."}{" "}
                  The other member must accept before either card moves.
                </p>
              )}
              <button
                type="button"
                className="button primary"
                disabled={!canSend || busy || !!pending}
                onClick={() => {
                  if (canSend && selected)
                    void send({
                      kind: "offer-swap",
                      offered: card.id,
                      requested: selected.card.id,
                      fee,
                    });
                }}
              >
                {busy ? "Sending…" : "Send swap offer"}
              </button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          {pending &&
            !busy &&
            (original ? (
              <button
                type="button"
                className="button"
                onClick={() => void send(pending.command, true)}
              >
                Check original request
              </button>
            ) : (
              <p role="status">
                Check your previous request in the Marketplace before sending
                another offer.
              </p>
            ))}
        </>
      )}
    </FantasySheet>
  );
}
