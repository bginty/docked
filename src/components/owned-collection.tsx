"use client";
import { productName } from "../brand/customer-brand";
import { AppIcon, CustomerLightIcon } from "./app-icon";
import { collectiblePresentation } from "@/core/card-presentation";
import "./member-card-grid.css";
import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AverageScoreFilter } from "./average-score-filter";
import { averageLabel, type AverageFilter } from "@/core/average-score";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSport } from "./sport-context";
import { FantasyCardArtwork } from "./fantasy-card-artwork";
import { FantasySheet } from "./fantasy-sheet";
import { LightSweep, StartupReady } from "./startup-loading";
import { boundedFetch } from "@/core/bounded-request";
import {
  collectionRarities,
  collectionSports,
  rarityLabel,
  type CollectionCard,
  type CollectionPage,
  type CollectionQuery,
} from "@/core/owned-collection";
import { rarityStyle } from "@/core/rarity-theme";
const Viewer = lazy(() =>
  import("./collectible-viewer").then((m) => ({
    default: m.CollectibleViewer,
  })),
);
const Packs = lazy(() =>
  import("./collection-packs").then((m) => ({ default: m.CollectionPacks })),
);
// Memory only, scoped to the authenticated member. No persistent private inventory.
const cache = new Map<string, { page: CollectionPage; at: number }>();
let cacheMember = "";
function remember(key: string, page: CollectionPage) {
  cache.delete(key);
  cache.set(key, { page, at: Date.now() });
  if (cache.size > 24) cache.delete(cache.keys().next().value!);
}
const Tile = memo(function Tile({
  card,
  onOpen,
  disabled,
  showAverage,
  list,
}: {
  card: CollectionCard;
  onOpen: (card: CollectionCard) => void;
  disabled: boolean;
  showAverage: boolean;
  list: boolean;
}) {
  const { location, serial } = collectiblePresentation(card);
  const role = card.eligible_positions?.join("/") || card.position;
  const edition = rarityLabel(card.tier);
  const label = [`View ${card.name} card details`, role, location, edition, serial, card.inventory === "beta" && "Beta inventory"]
    .filter(Boolean).join(", ");
  if (list) return (
    <button
      type="button"
      className="owned-row"
      data-card-id={card.id}
      style={rarityStyle(card.tier)}
      disabled={disabled}
      onClick={() => onOpen(card)}
    >
      <span>
        <strong>{card.name}</strong>
        <span>{[role, location].filter(Boolean).join(" · ")}</span>
        {showAverage && <span>{averageLabel(card.averageScore)}</span>}
      </span>
      <span>
        <strong>{edition}</strong>
        <span>{serial}</span>
        {card.inventory === "beta" && <span>Beta inventory</span>}
      </span>
    </button>
  );
  return (
    <div className="owned-tile" data-card-id={card.id}>
      <FantasyCardArtwork
        card={card}
        faceOnly
        inspectLabel={label}
        onInspect={disabled ? undefined : () => onOpen(card)}
      />
      {showAverage && (
        <span className="owned-kind">{averageLabel(card.averageScore)}</span>
      )}
      {card.inventory === "beta" && <span className="owned-kind">Beta inventory</span>}
    </div>
  );
});

export function OwnedCollection({ member }: { member: string }) {
  const { sport } = useSport();
  const searchParams = useSearchParams().toString();
  const [tab, setTab] = useState<"cards" | "packs">(() =>
    new URLSearchParams(searchParams).get("tab") === "packs" ? "packs" : "cards",
  );
  useEffect(() => {
    const read = () =>
      setTab(
        new URLSearchParams(location.search).get("tab") === "packs"
          ? "packs"
          : "cards",
      );
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, [searchParams]);
  const selectTab = (value: "cards" | "packs") => {
    setTab(value);
    const url = new URL(location.href);
    if (value === "packs") url.searchParams.set("tab", "packs");
    else url.searchParams.delete("tab");
    history.replaceState(null, "", url);
  };
  if (!collectionSports.includes(sport as CollectionQuery["sport"]))
    return <p>This collection is unavailable.</p>;
  const selected = sport as CollectionQuery["sport"];
  return (
    <section className="owned-collection">
      <StartupReady />
      <nav className="owned-tabs" aria-label="Collection navigation">
        <button
          aria-pressed={tab === "cards"}
          onClick={() => selectTab("cards")}
        >
          <CustomerLightIcon name="cards" />My Cards
        </button>
        <button
          aria-pressed={tab === "packs"}
          onClick={() => selectTab("packs")}
        >
          <CustomerLightIcon name="pack" />Packs
        </button>
      </nav>
      {tab === "cards" ? (
        <CollectionInventory
          key={`${member}:${sport}`}
          member={member}
          sport={selected}
          onOpenPacks={() => selectTab("packs")}
        />
      ) : (
        <Suspense fallback={<LightSweep compact label="Loading your packs…" />}>
          <Packs key={`${member}:${sport}`} member={member} sport={selected} />
        </Suspense>
      )}
    </section>
  );
}
function CollectionInventory({
  member,
  sport,
  onOpenPacks,
}: {
  member: string;
  sport: CollectionQuery["sport"];
  onOpenPacks: () => void;
}) {
  const [search, setSearch] = useState(""),
    [debounced, setDebounced] = useState(""),
    [rarity, setRarity] = useState<CollectionQuery["rarity"]>("ALL");
  const [average, setAverage] = useState<AverageFilter>("any");
  const [list, setList] = useState(false);
  const [team, setTeam] = useState(""),
    [position, setPosition] = useState(""),
    [sort, setSort] = useState<CollectionQuery["sort"]>("recent");
  const [drawer, setDrawer] = useState(false),
    [detail, setDetail] = useState<CollectionCard | null>(null);
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [attempt, setAttempt] = useState(0);
  // Serials print as #003 on cards but are stored as unpadded numbers.
  const term = search.trim().replace(/^#?0*(\d+)$/, "$1");
  const query = new URLSearchParams({
    sport,
    rarity,
    search: debounced,
    team,
    position,
    sort,
  });
  if (average !== "any") query.set("average", average);
  const cursor = cursors.at(-1);
  if (cursor) query.set("cursor", cursor);
  const url = `/api/fantasy/collection?${query}`;
  const key = member + url;
  if (cacheMember !== member) {
    cache.clear();
    cacheMember = member;
  }
  const cached = cache.get(key);
  const [result, setResult] = useState<{
    key: string;
    page: CollectionPage;
  } | null>(cached ? { key, page: cached.page } : null);
  const [verified, setVerified] = useState(""),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [denied, setDenied] = useState(false);
  const [notice, setNotice] = useState<ReactNode>("");
  const current = result?.key === key ? result.page : cached?.page;
  const page = denied ? undefined : current;
  const summary = denied ? undefined : (page ?? result?.page);
  const open = useCallback((card: CollectionCard) => setDetail(card), []);
  const close = useCallback(() => setDetail(null), []);
  const scroller = useRef<HTMLDivElement>(null);
  const backgroundRefresh = useRef(false);
  const collectionRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(term);
      setCursors([undefined]);
    }, 250);
    return () => clearTimeout(t);
  }, [term]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const invalidate = () => {
      backgroundRefresh.current = false;
      cache.clear();
      setVerified("");
      setDetail(null);
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        setCursors([undefined]);
        setAttempt((n) => n + 1);
      }, 120);
    };
    const resume = () => {
      if (document.visibilityState === "visible") invalidate();
    };
    const listedForSwaps = () => setNotice(<>Card listed for swaps. You can manage it in Market → <Link href={`/fantasy/market?sport=${sport}&tab=listings`}>My Listings</Link>.</>);
    window.addEventListener("docked-card-listed-for-swaps", listedForSwaps);
    for (const event of [
      "docked-app-resume",
      "docked-market-changed",
      "docked:offers-updated",
      "focus",
      "online",
    ])
      window.addEventListener(event, resume);
    document.addEventListener("visibilitychange", resume);
    // Cross-device transfers are rechecked while this collection is visible.
    const poll = setInterval(() => {
      if (document.visibilityState !== "visible" || timer !== undefined || collectionRequest.current) return;
      backgroundRefresh.current = true;
      setAttempt((n) => n + 1);
    }, 30000);
    return () => {
      clearTimeout(timer);
      clearInterval(poll);
      for (const event of [
        "docked-app-resume",
        "docked-market-changed",
        "docked:offers-updated",
        "focus",
        "online",
      ])
        window.removeEventListener(event, resume);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("docked-card-listed-for-swaps", listedForSwaps);
    };
  }, [sport]);
  useEffect(() => {
    const controller = new AbortController();
    collectionRequest.current = controller;
    setLoading(true);
    setError("");
    setDenied(false);
    if (!backgroundRefresh.current) setVerified("");
    backgroundRefresh.current = false;
    void boundedFetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          if ([401, 403].includes(response.status)) {
            cache.clear();
            setResult(null);
            setDenied(true);
            setDetail(null);
          }
          throw Error(data.error || "Collection unavailable");
        }
        if (data.member !== member || data.sport !== sport) {
          cache.clear();
          setResult(null);
          setDenied(true);
          setDetail(null);
          throw Error("Your account changed. Sign in again.");
        }
        if (data.changed) {
          cache.clear();
          setResult(null);
          setDetail(null);
          setVerified("");
          setNotice("Your collection changed. Showing the latest cards.");
          setCursors([undefined]);
          setAttempt((n) => n + 1);
          return;
        }
        // A fresh response is still required for ownership. Reuse only
        // identical JSON card props on this member's current page so memo
        // can skip rebuilding each unchanged jersey during background polls.
        const prior = cache.get(key)?.page;
        if (prior) {
          data.cards = (data.cards as CollectionCard[]).map((card, index) => {
            const previous = prior.cards[index];
            return previous?.id === card.id && JSON.stringify(previous) === JSON.stringify(card)
              ? previous
              : card;
          });
        }
        setDetail((previous) =>
          previous
            ? ((data.cards as CollectionCard[]).find(
                (card) => card.id === previous.id,
              ) ?? null)
            : null,
        );
        remember(key, data);
        setResult({ key, page: data });
        setVerified(key);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : "Collection unavailable");
      })
      .finally(() => {
        if (collectionRequest.current === controller) collectionRequest.current = null;
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
      if (collectionRequest.current === controller) collectionRequest.current = null;
    };
  }, [url, key, member, sport, attempt]);
  const reset = () => {
    setSearch("");
    setDebounced("");
    setRarity("ALL");
    setTeam("");
    setPosition("");
    setSort("recent");
    setAverage("any");
    setCursors([undefined]);
  };
  const filtered = !!(
    search ||
    team ||
    position ||
    rarity !== "ALL" ||
    average !== "any" ||
    sort !== "recent"
  );
  const isVerified = verified === key && !error;
  const refinements = [
    team, position,
    average === "known" ? "Published average" : average !== "any" && `Avg ≥ ${average}`,
    { recent: "", name: "Player name", average: "Highest average", serial: "Serial number", rarity: "Highest rarity" }[sort],
  ].filter(Boolean);
  return (
    <>
      <header className="owned-heading">
        <div>
          <h1>My Collection</h1>
          <p>
            {summary
              ? `${summary.total.toLocaleString()} owned ${summary.total === 1 ? "card" : "cards"}`
              : "Your owned cards"}
          </p>
        </div>
        <Link href={`/fantasy/market?sport=${sport}`}>Market ↗</Link>
      </header>
      <div className="owned-search card-browser">
        <input
          aria-label="Search your cards by player, team or serial number"
          placeholder="Player, team or serial"
          type="search"
          maxLength={80}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select aria-label="Filter by rarity" value={rarity}
          style={rarity === "ALL" ? undefined : rarityStyle(rarity)}
          onChange={(e) => {
            setRarity(e.target.value as CollectionQuery["rarity"]);
            setCursors([undefined]);
          }}
        >
          {(["ALL", ...collectionRarities] as const).map((r) => (
            <option key={r} value={r}>
              {r === "ALL" ? "All rarities" : rarityLabel(r)}
              {summary ? ` (${(r === "ALL" ? summary.total : summary.counts[r] ?? 0).toLocaleString()})` : ""}
            </option>
          ))}
        </select>
        <button onClick={() => setDrawer(true)} aria-haspopup="dialog">
          <AppIcon name="settings" size={17} /> Filters
          {refinements.length > 0 && ` (${refinements.length})`}
        </button>
        <button onClick={() => setList(!list)} aria-label={list ? "Grid view" : "List view"}>
          <AppIcon name={list ? "grid" : "list"} size={18} />
          <span>{list ? "Grid" : "List"}</span>
        </button>
      </div>
      {filtered && (
        <div className="owned-refinements">
          <span role="status">
            {page && debounced === term
              ? `${page.filtered.toLocaleString()} ${page.filtered === 1 ? "match" : "matches"}`
              : error ? "Filters applied" : "Filtering…"}
            {refinements.length ? ` · ${refinements.join(" · ")}` : ""}
          </span>
          <button className="owned-reset" onClick={reset}>Clear filters</button>
        </div>
      )}
      {drawer && (
        <FantasySheet
          title="Collection filters"
          onClose={() => setDrawer(false)}
          className="owned-filter-sheet"
        >
          <div className="owned-filter-fields">
            <label>
              Position
              <select
                value={position}
                onChange={(e) => {
                  setPosition(e.target.value);
                  setCursors([undefined]);
                }}
              >
                <option value="">All positions</option>
                {summary?.positions.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <label>
              Team
              <select
                value={team}
                onChange={(e) => {
                  setTeam(e.target.value);
                  setCursors([undefined]);
                }}
              >
                <option value="">All teams</option>
                {summary?.teams.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            {summary?.supportsAverages && (
              <AverageScoreFilter
                value={average}
                onChange={(value) => {
                  setAverage(value);
                  if (value !== "any") setSort("average");
                  setCursors([undefined]);
                }}
              />
            )}
            <label>
              Sort by
              <select
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as CollectionQuery["sort"]);
                  setCursors([undefined]);
                }}
              >
                <option value="recent">Recently acquired</option>
                {summary?.supportsAverages && (
                  <option value="average">Highest average score</option>
                )}
                <option value="rarity">Highest rarity</option>
                <option value="name">Player name</option>
                <option value="serial">Serial number</option>
              </select>
            </label>
            <div className="actions">
              <button onClick={reset}>Reset filters</button>
              <button className="button" onClick={() => setDrawer(false)}>
                Show cards
              </button>
            </div>
          </div>
        </FantasySheet>
      )}
      {notice && (
        <p className="small-note" role="status">
          {notice}
        </p>
      )}
      {error && (
        <div className="owned-error" role="alert">
          <p>{error}</p>
          {denied ? (
            <Link href="/app/login">Sign in</Link>
          ) : (
            <button onClick={() => setAttempt((n) => n + 1)}>Retry</button>
          )}
        </div>
      )}
      {!page && !error && (
        <LightSweep compact label="Loading your collection…" />
      )}
      {page && (
        <>
          {loading && !isVerified && (
            <p className="owned-refresh" role="status">
              Updating ownership…
            </p>
          )}
          {page.cards.length ? (
            <div
              ref={scroller}
              className={list ? "owned-rows" : "owned-grid"}
              aria-label="Owned cards"
              aria-busy={loading}
            >
              {page.cards.map((card) => (
                <Tile
                  key={card.id}
                  card={card}
                  list={list}
                  onOpen={open}
                  showAverage={summary?.supportsAverages === true}
                  disabled={!isVerified}
                />
              ))}
            </div>
          ) : (
            <div className="owned-empty">
              <h2>
                {page.total
                  ? "No matching cards"
                  : "No cards in this sport yet"}
              </h2>
              <p>
                {page.total
                  ? average !== "any"
                    ? "No owned cards match that published average. Try a lower minimum or choose Any average."
                    : "Try another player, team or rarity."
                  : "Open a pack, then choose a player in Play."}
              </p>
              {page.total ? (
                <button onClick={reset}>Reset filters</button>
              ) : (
                <div className="actions">
                  <button className="button" onClick={onOpenPacks}>
                    Find free and owned packs
                  </button>
                  <Link href={`/fantasy/play?sport=${sport}`}>Go to Play</Link>
                </div>
              )}
            </div>
          )}
          {(cursors.length > 1 || page.next) && (
            <nav className="owned-pagination" aria-label="Collection pages">
              <button
                disabled={cursors.length === 1}
                aria-disabled={loading || cursors.length === 1}
                onClick={() => {
                  if (loading) return;
                  setCursors((c) => c.slice(0, -1));
                  scroller.current?.scrollIntoView({ block: "start" });
                }}
              >
                Previous
              </button>
              <span>
                {(cursors.length - 1) * 18 + 1}–
                {(cursors.length - 1) * 18 + page.cards.length} of{" "}
                {page.filtered}
              </span>
              <button
                disabled={!page.next}
                aria-disabled={loading || !page.next}
                onClick={() => {
                  if (loading) return;
                  setCursors((c) => [...c, page.next!]);
                  scroller.current?.scrollIntoView({ block: "start" });
                }}
              >
                Next cards
              </button>
            </nav>
          )}
          {page.cards.some((c) => c.inventory === "beta") && (
            <details className="owned-disclosure">
              <summary>About beta inventory</summary>
              <p>
                Beta cards are non-permanent testing inventory. {productName} test
                credits have no cash value.
              </p>
            </details>
          )}
        </>
      )}
      {detail && isVerified && (
        <Suspense
          fallback={
            <FantasySheet
              title={detail.name}
              onClose={close}
              className="collectible-viewer"
            >
              <LightSweep compact label="Opening card…" />
            </FantasySheet>
          }
        >
          <Viewer
            card={detail}
            inCollection
            shareOwner={member}
            owned={
              detail.inventory === "collectible" && !detail.preserveArtwork
            }
            onClose={close}
          />
        </Suspense>
      )}
    </>
  );
}
