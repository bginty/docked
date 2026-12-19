"use client";
import {
  customerSports,
  isCustomerSport,
  sportDisplayName,
} from "@/core/customer-sports";
import { useEffect, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";
import { rarities, rarityLabel } from "@/core/card-rarity";
import type { SwapInventory, SwapChoice } from "@/core/marketplace";
import { AppIcon } from "./app-icon";
import { CollectibleFace } from "./collectible-face";

export function SwapCardFace({ card }: { card: SwapChoice }) {
  return (
    <span className="swap-card-face">
      <CollectibleFace
        card={{ ...card, tier: card.rarity }}
        variant="compact"
      />
      <span className="swap-copy">
        {sportDisplayName(card.sport)}
        {card.rarity === "CORE" && <> · Copy #{card.serial}</>}
      </span>
    </span>
  );
}

export function MarketSwapOffer({
  cards,
  member,
  sport,
  fee,
  requested,
  name,
  copy,
  parent,
  initialCard,
  busy,
  send,
}: {
  cards: SwapChoice[];
  member: string;
  sport: string;
  fee?: number;
  copy: string;
  requested: string;
  name: string;
  parent?: string;
  initialCard?: string;
  busy: boolean;
  send: (input: Record<string, unknown>) => void;
}) {
  const [give, setGive] = useState(
    () => cards.find((c) => c.id === initialCard)?.id ?? "",
  );
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState(
    () => cards.find((c) => c.id === initialCard)?.sport ?? sport,
  );
  const [search, setSearch] = useState("");
  const [rarity, setRarity] = useState("");
  const [position, setPosition] = useState("");
  const [positions, setPositions] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    data: SwapInventory;
  } | null>(null);
  const [error, setError] = useState(false);
  const query = new URLSearchParams({
    sport,
    view: "swap-cards",
    swapPage: String(page),
  });
  if (isCustomerSport(filter)) query.set("swapSport", filter);
  if (initialCard) query.set("give", initialCard);
  if (search.trim()) query.set("swapSearch", search.trim());
  if (rarity) query.set("swapRarity", rarity);
  if (position) query.set("swapPosition", position);
  const key = query.toString();
  const searching = !!search.trim();
  const filtered = searching || !!rarity || !!position || filter !== sport;
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const response = await boundedFetch(`/api/marketplace?${key}`, {
            cache: "no-store",
            signal: controller.signal,
          });
          if (!response.ok) throw Error();
          const { state }: { state: SwapInventory } = await response.json();
          if (state.member !== member || !state.offersEnabled) throw Error();
          if (!controller.signal.aborted) {
            setPositions(state.swapPositions ?? []);
            setResult({ key, data: state });
          }
        } catch {
          if (!controller.signal.aborted) setError(true);
        }
      },
      searching && !page ? 250 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, key, retry, member, searching, page]);
  const current =
    result?.key === key && result.data.member === member ? result.data : null;
  const visible = current?.swapCards ?? [];
  const more = current?.moreSwapCards;
  const loading = !error && !current;
  const selected = visible.find((card) => card.id === give);
  function turnPage(next: number) {
    setGive("");
    setError(false);
    setResult(null);
    setPage(next);
  }
  return (
    <section className="swap-picker">
      <button
        type="button"
        className="button primary swap-offer-button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setError(false);
          setResult(null);
        }}
      >
        {parent ? "Make counteroffer" : "Choose a card to offer"}
      </button>
      {open && (
        <>
          <p>Offer a card swap for <strong>{name} · {copy}</strong>. Both cards must stay eligible until acceptance.</p>
          <fieldset className="swap-choices" disabled={busy}>
            <legend>Choose the card you give</legend>
            <div className="swap-filters">
              <label className="swap-search">
                <AppIcon name="search" size={17} />
                <input
                  type="search"
                  aria-label="Search your cards"
                  placeholder="Player, team or serial #"
                  maxLength={100}
                  autoComplete="off"
                  value={search}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value.trim() !== search.trim()) turnPage(0);
                    setSearch(value);
                  }}
                />
              </label>
              <select
                aria-label="Sport"
                className="swap-sport"
                value={filter}
                onChange={(event) => {
                  setFilter(event.target.value);
                  setPosition("");
                  setPositions([]);
                  turnPage(0);
                }}
              >
                {customerSports.map((value) => (
                  <option key={value} value={value}>
                    {sportDisplayName(value)}
                  </option>
                ))}
                <option value="all">All sports</option>
              </select>
              <select
                aria-label="Rarity"
                value={rarity}
                onChange={(event) => {
                  setRarity(event.target.value);
                  turnPage(0);
                }}
              >
                <option value="">All rarities</option>
                {rarities.map((value) => (
                  <option key={value} value={value}>
                    {rarityLabel(value)}
                  </option>
                ))}
              </select>
              <select
                aria-label="Position"
                value={position}
                onChange={(event) => {
                  setPosition(event.target.value);
                  turnPage(0);
                }}
              >
                <option value="">All positions</option>
                {[...new Set([...positions, position])]
                  .filter(Boolean)
                  .map((value) => (
                    <option key={value}>{value}</option>
                  ))}
              </select>
              {filtered && (
                <button
                  className="button swap-clear"
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setRarity("");
                    setPosition("");
                    setFilter(sport);
                    setPositions([]);
                    turnPage(0);
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
            <div className="swap-card-grid" aria-busy={loading}>
              {visible.map((card) => (
                <button
                  type="button"
                  className="swap-card-option"
                  key={card.id}
                  data-card-id={card.id}
                  aria-pressed={selected?.id === card.id}
                  aria-label={`${card.name}, ${rarityLabel(card.rarity)}, ${sportDisplayName(card.sport)}, copy #${card.serial}`}
                  onClick={() => setGive(card.id)}
                >
                  <SwapCardFace card={card} />
                  {selected?.id === card.id && (
                    <span className="swap-check" aria-hidden="true">
                      ✓
                    </span>
                  )}
                </button>
              ))}
            </div>
            {loading && <p role="status">Loading your cards…</p>}
            {error && (
              <p role="alert">
                Couldn’t load your cards.{" "}
                <button
                  type="button"
                  onClick={() => {
                    setError(false);
                    setRetry(retry + 1);
                  }}
                >
                  Try again
                </button>
              </p>
            )}
            {!loading && !error && !visible.length && (
              <p role="status">
                {page
                  ? "No more available cards."
                  : filtered
                    ? "No available cards match these filters."
                    : "No eligible cards to offer. Check the trade rules below."}
              </p>
            )}
            {(page > 0 || more) && (
              <div className="swap-pages">
                <button
                  type="button"
                  className="button"
                  disabled={page === 0}
                  onClick={() => turnPage(page - 1)}
                >
                  Previous
                </button>
                <span>Page {page + 1}</span>
                <button
                  type="button"
                  className="button"
                  disabled={!more}
                  onClick={() => turnPage(page + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </fieldset>
          <details className="dd-swap-guide">
            <summary>Trade rules</summary>
            <p>Choose an available card you own. Held cards and cards already committed to another offer may be unavailable. Offers expire after 48 hours and can only be accepted while trading is open.</p>
          </details>
          <div className="dd-swap-summary" role="status">
            {selected && (
              <dl>
                <div><dt>You receive</dt><dd>{name} · {copy}</dd></div>
                <div><dt>You give</dt><dd>{selected.name} · {rarityLabel(selected.rarity)} #{selected.serial}</dd></div>
              </dl>
            )}
            <span>{fee === undefined
              ? "Swap fee unavailable. Refresh the listing before sending."
              : fee === 0 ? "No swap fee." : `You pay ${fee} credits on completion.`}</span>
            {selected && <p>Expires in 48 hours. Acceptance transfers both cards immediately.</p>}
          </div>
          <button
            type="button"
            className="button primary"
            disabled={busy || !selected || error || fee === undefined}
            onClick={() =>
              send({
                kind: "offer-swap",
                offered: give,
                requested,
                fee,
                ...(parent ? { parent } : {}),
              })
            }
          >
            {parent ? "Send counteroffer" : "Send swap offer"}
          </button>
        </>
      )}
    </section>
  );
}
