"use client";
import { useEffect, useState } from "react";
import type { MarketplaceView } from "@/core/marketplace";
import { rarities, rarityLabel } from "@/core/card-rarity";
import { AppIcon } from "./app-icon";
import { CompactCollectible } from "./compact-collectible";

type Listing = MarketplaceView["rows"][number];
type Layout = "list" | "grid";
type Navigate = (changes: Record<string, string>) => void;

export function useMarketLayout() {
  const [layout, setLayout] = useState<Layout>("list");
  useEffect(() => {
    try {
      if (localStorage.getItem("docked:market-layout") === "grid")
        setLayout("grid");
    } catch {}
  }, []);
  function choose(next: Layout) {
    setLayout(next);
    try {
      localStorage.setItem("docked:market-layout", next);
    } catch {}
  }
  return { layout, choose };
}

export function MarketFilters({
  params,
  positions,
  navigate,
}: {
  params: URLSearchParams;
  positions: string[];
  navigate: Navigate;
}) {
  const [extra, setExtra] = useState(false);
  const [search, setSearch] = useState(params.get("q") ?? "");
  const applied = params.get("q") ?? "";
  useEffect(() => setSearch(applied), [applied]);
  const hasPrice = params.has("min") || params.has("max");
  const hasExtra = hasPrice || !!params.get("listingType");
  function applyFilter(key: string, value: string) {
    navigate({ [key]: value, q: search.trim(), listing: "" });
  }
  return (
    <form
      className="market-search-tools"
      aria-label="Listing filters"
      onSubmit={(e) => {
        e.preventDefault();
        const values = new FormData(e.currentTarget);
        navigate({
          q: search.trim(),
          listing: "",
          ...(extra
            ? {
                min: String(values.get("min") ?? ""),
                max: String(values.get("max") ?? ""),
                listingType: String(values.get("listingType") ?? ""),
              }
            : {}),
        });
      }}
    >
      <div className="market-search-line">
        <label>
          <AppIcon name="search" size={17} />
          <input
            type="search"
            name="q"
            aria-label="Search players"
            placeholder="Search players…"
            maxLength={100}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <button type="submit" className="button" aria-label="Apply search">
          <AppIcon name="arrow" size={16} />
        </button>
        <button
          type="button"
          className="button"
          aria-label="More filters"
          aria-expanded={extra}
          onClick={() => setExtra(!extra)}
        >
          <AppIcon name="settings" size={17} />
          {hasExtra && <span aria-label="Filter applied">•</span>}
        </button>
      </div>
      <div className="market-facets">
        <select
          aria-label="Rarity"
          name="rarity"
          value={params.get("rarity") ?? ""}
          onChange={(e) => applyFilter("rarity", e.target.value)}
        >
          <option value="">All rarities</option>
          {rarities.map((r) => (
            <option key={r} value={r}>
              {rarityLabel(r)}
            </option>
          ))}
        </select>
        <select
          aria-label="Position"
          name="position"
          value={params.get("position") ?? ""}
          onChange={(e) => applyFilter("position", e.target.value)}
        >
          <option value="">Positions</option>
          {Array.from(
            new Set(
              [...positions, params.get("position")].filter(
                (p): p is string => !!p,
              ),
            ),
          ).map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <select
          aria-label="Sort"
          name="sort"
          value={params.get("sort") ?? "newest"}
          onChange={(e) => applyFilter("sort", e.target.value)}
        >
          <option value="newest">Newest</option>
          <option value="best-value">Best value</option>
          <option value="price-asc">Cheapest first</option>
          <option value="price-desc">Highest price</option>
          <option value="rarity">Rarity</option>
        </select>
      </div>
      {extra && (
        <div
          className="market-extra-filters"
          key={[
            params.get("min"),
            params.get("max"),
            params.get("listingType"),
          ].join("-")}
        >
          <label>
            Listing type
            <select
              name="listingType"
              defaultValue={params.get("listingType") ?? ""}
            >
              <option value="">All listings</option>
              <option value="sale">For sale</option>
              <option value="swap">Swap only</option>
            </select>
          </label>
          <label>
            Min credits
            <input
              type="number"
              name="min"
              min="0"
              max="1000000000"
              defaultValue={params.get("min") ?? ""}
            />
          </label>
          <label>
            Max credits
            <input
              type="number"
              name="max"
              min="0"
              max="1000000000"
              defaultValue={params.get("max") ?? ""}
            />
          </label>
          <button className="button" type="submit">
            Apply
          </button>
        </div>
      )}
      {(applied ||
        hasExtra ||
        params.get("position") ||
        params.get("rarity") ||
        (params.get("sort") && params.get("sort") !== "newest")) && (
        <button
          className="market-filter-clear"
          type="button"
          onClick={() => {
            setSearch("");
            navigate({
              q: "",
              min: "",
              max: "",
              listingType: "",
              rarity: "",
              position: "",
              sort: "",
              listing: "",
            });
          }}
        >
          Clear filters
        </button>
      )}
      {params.get("sort") === "best-value" && (
        <small>
          Highest season average per 100 asking credits. Unranked listings
          follow.
        </small>
      )}
    </form>
  );
}

export function MarketListings({
  data,
  member,
  layout,
  choose,
  mine,
  commercial,
  inspect,
  manage,
  open,
  message,
}: {
  data: MarketplaceView;
  member: string;
  layout: Layout;
  choose: (layout: Layout) => void;
  mine: boolean;
  commercial: boolean;
  inspect: (row: Listing) => void;
  manage: (row: Listing) => void;
  open: (row: Listing) => void;
  message: (row: Listing) => void;
}) {
  const storageKey = "docked:market-favourites:" + member;
  const [saved, setSaved] = useState<string[]>([]);
  useEffect(() => {
    try {
      const ids: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      if (Array.isArray(ids))
        setSaved(ids.filter((id): id is string => typeof id === "string"));
    } catch {}
  }, [storageKey]);
  function favourite(id: string) {
    const next = saved.includes(id)
      ? saved.filter((value) => value !== id)
      : [...saved, id];
    setSaved(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {}
  }
  return (
    <>
      <div className="market-results-bar">
        {mine && <h2>My Listings</h2>}
        <strong>
          {data.total.toLocaleString()} active{" "}
          {data.total === 1 ? "listing" : "listings"}
        </strong>
        <div
          className="market-view-options"
          role="group"
          aria-label="Listing layout"
        >
          {(["grid", "list"] as const).map((view) => (
            <button
              type="button"
              aria-label={view === "list" ? "List view" : "Grid view"}
              key={view}
              aria-pressed={layout === view}
              onClick={() => choose(view)}
            >
              <AppIcon name={view} size={17} />
            </button>
          ))}
        </div>
      </div>
      <div className="market-results" data-layout={layout}>
        {data.rows.map((row) => {
          const { card, price } = row;
          const swap = commercial && price === 0;
          const blockedSale = commercial && price > 0 && card.tier === "CORE";
          const value =
            price > 0 && row.averageScore != null
              ? (row.averageScore * 100) / price
              : null;
          return (
            <article className="market-result" key={row.id}>
              <div className="market-result-art">
                <CompactCollectible
                  card={card}
                  onInspect={() => inspect(row)}
                />
              </div>
              <div className="market-result-copy">
                <h3>{card.name}</h3>
                <span>
                  {rarityLabel(card.tier)} ·{" "}
                  {card.tier === "CORE"
                    ? "Unlimited"
                    : "#" +
                      card.serial +
                      " / " +
                      card.max_supply.toLocaleString()}
                </span>
                <span>
                  {card.team} · {card.position}
                </span>
                <strong className="market-result-price" data-swap={swap}>
                  {swap
                    ? "Swap only"
                    : blockedSale
                      ? "Sale unavailable"
                      : price.toLocaleString() + " credits"}
                </strong>
                {data.query.sort === "best-value" && (
                  <small>
                    {value === null
                      ? "Unranked"
                      : value.toLocaleString("en-AU", {
                          maximumFractionDigits: 2,
                        }) + " pts / 100 credits"}
                  </small>
                )}
              </div>
              <button
                type="button"
                className="market-favourite"
                aria-label={"Favourite " + card.name}
                aria-pressed={saved.includes(row.id)}
                onClick={() => favourite(row.id)}
              >
                <AppIcon name="heart" size={17} />
              </button>
              <div className="market-result-actions">
                <button
                  className="button market-primary-action"
                  data-swap={swap}
                  onClick={() => (mine ? manage(row) : open(row))}
                  aria-label={
                    mine
                      ? "Manage listing"
                      : row.own
                        ? "View listing"
                        : swap || blockedSale
                          ? "Offer a swap"
                          : "Buy card"
                  }
                >
                  {mine
                    ? "Manage"
                    : row.own
                      ? "View listing"
                      : swap || blockedSale
                        ? "Swap"
                        : "Buy"}
                </button>
                {!mine && !row.own && data.conversationsEnabled && (
                  <button
                    className="button"
                    onClick={() => message(row)}
                    aria-label={"Message seller about " + card.name}
                  >
                    <AppIcon name="comment" size={15} />
                    Message
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
