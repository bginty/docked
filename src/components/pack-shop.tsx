"use client";
import { creditName, productName } from "../brand/customer-brand";
import { sportDisplayName, sportDisplayText } from "@/core/customer-sports";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { NavigationShortcut } from "./navigation-shortcut";
import { useSearchParams } from "next/navigation";
import type { PackShopState } from "@/core/pack-shop-state";
import { rarities, rarityRule } from "@/core/card-rarity";
import {
  newestPacks,
  packBalance,
  packTab,
  packTitle as title,
  type PackTab,
} from "@/core/pack-presentation";
import { FantasySheet } from "./fantasy-player-sheet";
import { PackArtwork } from "./pack-artwork";
import { GoogleCommercialCredits } from "./google-test-credits";
import { AppleCommercialCredits } from "./apple-test-credits";
import { RollingCoreReward } from "./rolling-core-reward";
import { WeeklyCorePanel } from "./weekly-core-panel";
import { StarterPackHistory } from "./starter-pack-history";
import { PackResumeNotice } from "./pack-resume-notice";
import { PurchaseTransition } from "./purchase-transition";
import { preloadPackOpening } from "./pack-opening-lazy";
import { purchaseTiming } from "@/core/purchase-performance";
import { boundedFetch } from "@/core/bounded-request";
import type { CouponQuote } from "@/core/pack-coupons";
import type { memberCoupon } from "@/server/pack-coupons";
import "./member-pack-shop.css";
type Product = PackShopState["products"][number];

function offerName(product: Product) {
  if (product.tier === "STANDARD") return `Standard ${product.cards}-card pack`;
  if (product.tier === "PREMIUM") return `Premium ${product.cards}-card pack`;
  return title(product);
}

// Match only the actual starter entitlement. Daily, referral and staff
// awards can also be free and must not be counted as starter packs.
function isStarter(pack: PackShopState["packs"][number]) {
  return pack.product === "starter-core-9" && pack.type === "CORE" &&
    pack.cardCount === 9 && pack.paidCredits === 0;
}

function FamilyDisclosures({
  p,
  expanded = false,
  compare = false,
}: {
  p: Product;
  expanded?: boolean;
  compare?: boolean;
}) {
  return (
    <div className="pack-disclosures">
      {p.weights && (
        <details open={expanded || undefined}>
          <summary>{compare ? "Odds per card" : "Rarity Chances"}</summary>
          <table>
            <caption>Per card · before supply checks</caption>
            <thead>
              <tr>
                <th>Rarity</th>
                <th>Chance</th>
              </tr>
            </thead>
            <tbody>
              {rarities
                .filter((r) => p.weights![r] > 0)
                .map((r) => (
                  <tr key={r}>
                    <td>{rarityRule(r).label}</td>
                    <td>{p.weights![r] / 100}%</td>
                  </tr>
                ))}
            </tbody>
          </table>
          {!!p.odds?.excluded.length && (
            <p>{p.odds.excluded.join(", ")}: not included.</p>
          )}
        </details>
      )}
      <details>
        <summary>{compare ? "What’s in this pack" : "Pack Details"}</summary>
        <p>
          {expanded || compare
            ? `${p.cards} ${p.cards === 1 ? "card" : "cards"}`
            : "1 / 3 / 9-card options"}{" "}
          · {p.eligiblePlayers} eligible players
          {p.positions.length ? ` · ${p.positions.join(", ")}` : ""}.
        </p>
        <p>
          {p.odds?.guarantee ??
            (Object.keys(p.guaranteedSlots).length
              ? `Guaranteed slots: ${Object.entries(p.guaranteedSlots)
                  .map(([slot, r]) => `${Number(slot) + 1}: ${r}`)
                  .join(", ")}`
              : "No guaranteed rarity.")}
        </p>
        <p>
          {p.duplicatePlayers === "n/a"
            ? "Single-card pack."
            : p.duplicatePlayers === "deny"
              ? "Different players in each pack."
              : "Player selection follows the pack’s saved duplicate policy."}
        </p>
        <p>
          Rarity chances apply before supply checks. If the pack cannot be
          fulfilled, the purchase fails without charge or substitution.
          Completed-pack frequencies may differ near exhaustion.
        </p>
      </details>
    </div>
  );
}
export function PackShop({
  creditStore = "default",
  sport = "nfl",
  state: s,
  busy,
  recovery,
  recover,
  purchase,
  refresh,
  open,
  repeatRequest,
  repeatStatus,
}: {
  state: PackShopState;
  sport?: "nfl" | "basketball" | "afl" | "nrl";
  busy: boolean;
  recovery: boolean;
  recover?: () => Promise<unknown>;
  creditStore?: "apple" | "default" | null;
  purchase: (product: Product, coupon?: CouponQuote) => Promise<unknown>;
  refresh: () => Promise<PackShopState>;
  open: (id: string, replay: boolean) => void;
  repeatRequest?: { product: string; nonce: number } | null;
  repeatStatus?: (busy: boolean, error: string) => void;
}) {
  const commercial = s.environment === "commercial";
  const [size, setSize] = useState<number | null>(null);
  const creditLabel = commercial ? creditName : "test credits";
  const search = useSearchParams().toString();
  // Share the server-visible query on the first render. Rendering the shop
  // on a My Packs link would load paid artwork and an unused daily status.
  const [tab, setTab] = useState<PackTab>(() => commercial ? packTab(search) : "buy"),
    [review, setReview] = useState<Product | null>(null);
  const [error, setError] = useState(""),
    [submitting, setSubmitting] = useState(false);
  const flight = useRef(false);
  const reviewPointer = useRef<{ x: number; y: number; at: number } | null>(null);
  const [code, setCode] = useState(""),
    [coupon, setCoupon] = useState<Awaited<
      ReturnType<typeof memberCoupon>
    > | null>(null),
    [couponBusy, setCouponBusy] = useState(false),
    [couponError, setCouponError] = useState("");
  const [reviewCoupon, setReviewCoupon] = useState<CouponQuote | undefined>();
  const couponFlight = useRef(false);
  const repeatSeen = useRef(0);
  const refreshRef = useRef(refresh);
  const statusRef = useRef(repeatStatus);
  useEffect(() => {
    if (!review) return;
    const timing = purchaseTiming(
      commercial ? "commercial-credit" : "test-credit",
      "assets",
    );
    void preloadPackOpening().then(
      () => timing("confirmed"),
      () => timing("failed"),
    );
  }, [review, commercial]);
  refreshRef.current = refresh;
  statusRef.current = repeatStatus;
  useEffect(() => {
    if (!repeatRequest || repeatSeen.current === repeatRequest.nonce) return;
    repeatSeen.current = repeatRequest.nonce;
    let stopped = false;
    statusRef.current?.(true, "");
    setCoupon(null);
    setCode("");
    setReviewCoupon(undefined);
    setError("");
    void refreshRef
      .current()
      .then((fresh) => {
        if (stopped) return;
        const product = fresh.products.find(
          (p) => p.id === repeatRequest.product && p.sport === sport,
        );
        if (!product?.available)
          throw Error(
            product?.availabilityReason ||
              "The original product is unavailable. No replacement has been selected.",
          );
        reviewPointer.current = null;
        setReview(product);
        statusRef.current?.(false, "");
      })
      .catch((e) => {
        if (!stopped)
          statusRef.current?.(
            false,
            e instanceof Error
              ? e.message
              : "Could not refresh pack availability. Please retry.",
          );
      });
    return () => {
      stopped = true;
    };
  }, [repeatRequest, sport]);
  const quoteFor = (p: Product) =>
    coupon?.quotes.find((q) => q.product === p.id)?.quote ?? undefined;
  const priceFor = (p: Product) => quoteFor(p)?.charge ?? p.price;
  async function applyCoupon() {
    if (couponFlight.current) return;
    couponFlight.current = true;
    setCouponBusy(true);
    setCouponError("");
    setCoupon(null);
    try {
      const r = await boundedFetch("/api/pack-coupons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const v = await r.json();
      if (!r.ok)
        throw Error(v.error ?? "Coupon validation failed. Please retry.");
      setCoupon(v);
      setCode(v.code);
    } catch (e) {
      setCouponError(
        e instanceof Error
          ? e.message
          : "Coupon validation failed. Please retry.",
      );
    } finally {
      couponFlight.current = false;
      setCouponBusy(false);
    }
  }
  useEffect(() => {
    const read = () => setTab(packTab(location.search, location.hash));
    read();
    window.addEventListener("popstate", read);
    window.addEventListener("hashchange", read);
    return () => {
      window.removeEventListener("popstate", read);
      window.removeEventListener("hashchange", read);
    };
  }, [search]);
  function choose(next: PackTab) {
    setTab(next);
    const url = new URL(location.href);
    url.searchParams.set("packs", next);
    url.hash = next === "history" ? "pack-history" : "packs";
    history.pushState(null, "", url);
  }
  const shortfall = review
    ? Math.max(0, (reviewCoupon?.charge ?? review.price) - s.wallet.spendable)
    : 0;
  const reviewAvailable =
    review &&
    !s.wallet.reviewRequired &&
    s.products.some(
      (product) =>
        product.id === review.id &&
        product.available &&
        product.version === review.version,
    );
  const needsTopUp =
    commercial && reviewAvailable && shortfall > 0 && !submitting && !recovery;
  // The sheet can put Spend or its backdrop under Buy. Ignore repeats
  // there while allowing a separate pointer or keyboard action immediately.
  function repeatedBuyTap(event: MouseEvent) {
    const tap = reviewPointer.current;
    if (
      !tap || event.detail === 0 ||
      event.timeStamp - tap.at >= 500 ||
      Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 22
    ) return false;
    tap.at = event.timeStamp;
    return true;
  }
  async function confirm() {
    if (
      !review ||
      !reviewAvailable ||
      shortfall > 0 ||
      busy ||
      flight.current ||
      recovery
    )
      return;
    flight.current = true;
    setSubmitting(true);
    setError("");
    try {
      await purchase(review, reviewCoupon);
      setCoupon(null);
      setReview(null);
    } catch (e) {
      if (
        e instanceof Error &&
        /coupon|offer changed/i.test(e.message) &&
        !recovery
      ) {
        setCoupon(null);
        setReviewCoupon(undefined);
        setReview(null);
        setCouponError(
          `${e.message} Apply the code again and review the updated price.`,
        );
      }
      setError(
        e instanceof Error ? e.message : "Purchase could not be confirmed.",
      );
    } finally {
      flight.current = false;
      setSubmitting(false);
    }
  }
  const sportProducts = s.products.filter((p) => (p.sport ?? "nfl") === sport);
  const sizes = [...new Set(sportProducts
    .filter(p => p.tier === "STANDARD" || p.tier === "PREMIUM")
    .map(p => p.cards))].sort((a,b) => b - a);
  const selectedSize = sizes.find(value => value === size)
    ?? (sizes.includes(9) ? 9 : sizes.at(-1));
  const historyPacks = newestPacks(
    s.packs.filter((p) => (p.sport ?? "nfl") === sport),
  );
  const unopened = historyPacks.filter((p) => p.status === "SEALED");
  const starters = commercial ? unopened.filter(isStarter) : [];
  const library = starters.length ? [...starters, ...unopened.filter(p => !isStarter(p))] : unopened;
  const hasMore = commercial && "next" in s && typeof s.next === "number";
  const credits = (n: number) => n.toLocaleString("en-AU");
  return (
    <section
      className="pack-shop" data-compare={commercial || undefined} id="packs" aria-label={`${productName} packs`}
      onClickCapture={(event) => {
        if (
          review && event.target instanceof HTMLDialogElement &&
          event.target.classList.contains("pack-purchase-sheet") &&
          repeatedBuyTap(event)
        ) event.stopPropagation();
      }}
    >
      <header className="pack-shop-heading">
        <div>
          {!commercial && <p className="eyebrow">CARDS / PACKS</p>}
          <h1>
            {s.economyEnabled
              ? `${sport === "basketball" ? "NBA" : sportDisplayName(sport)} Packs`
              : "Your packs"}
          </h1>
        </div>
        <p className="pack-shop-balance">
          <strong>{credits(s.wallet.spendable)}</strong>
          <span>{commercial ? creditName : `test ${creditName}`}</span>
        </p>
      </header>
      <nav className="pack-tabs" aria-label="Pack navigation">
        {(
          [
            ["buy", commercial ? "Free & paid packs" : "Buy Packs"],
            ["mine", "My Packs"],
            ["history", "History"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            className="pack-control"
            aria-current={tab === id ? "page" : undefined}
            onClick={() => choose(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      {sport !== "basketball" && (
        <PackResumeNotice
          member={s.member}
          packs={historyPacks}
          disabled={busy || recovery}
          onResume={(id) => open(id, false)}
        />
      )}
      {tab === "buy" && (
        <div className="pack-families">
          {commercial && library.length > 0 && (
            <div className="pack-owned-first">
              <PackArtwork
                sport={sport}
                count={library[0].cardCount ?? undefined}
                name={title(library[0])}
                premium={library[0].type === "PREMIUM"}
                core={library[0].type === "CORE"}
                compact
              />
              <div>
                <h2>{starters.length ? "Free starter packs" : "Ready to open"}</h2>
                <p>{title(library[0])} · {sportDisplayName(sport)}</p>
                <button type="button" className="pack-control primary"
                  disabled={busy || recovery} onClick={() => open(library[0].id, false)}>
                  {starters.length
                    ? `Open my free packs (${starters.length})`
                    : "Open owned pack"}
                </button>
                {library.length > 1 && (
                  <button className="pack-control secondary" onClick={() => choose("mine")}>
                    My Packs ({library.length}{hasMore ? "+" : ""})
                  </button>
                )}
              </div>
            </div>
          )}
          {commercial && ["afl","nrl","nfl"].includes(sport) && (
            <RollingCoreReward key={s.member + sport} member={s.member} sport={sport} onOpen={open} onClaimed={refresh} />
          )}
          {!commercial && ["nfl", "afl", "nrl"].includes(sport) && (
            <form
              className="pack-coupon-panel"
              onSubmit={(e) => {
                e.preventDefault();
                void applyCoupon();
              }}
            >
              <label>
                Have a coupon?
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  maxLength={32}
                  autoCapitalize="characters"
                  autoComplete="off"
                  disabled={couponBusy || !!coupon}
                />
              </label>
              <div className="actions">
                <button
                  className="pack-control primary"
                  disabled={couponBusy || !code.trim() || !!coupon}
                >
                  {couponBusy ? "Checking…" : "Apply"}
                </button>
                {coupon && (
                  <button
                    type="button"
                    className="pack-control secondary"
                    onClick={() => {
                      setCoupon(null);
                      setCode("");
                      setCouponError("");
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
              {couponError && <p role="alert">{couponError}</p>}
              {coupon && (
                <p role="status">
                  <strong>{coupon.code} applied</strong> ·{" "}
                  {coupon.terms.type === "percent"
                    ? `${coupon.terms.value}%`
                    : `${coupon.terms.value.toLocaleString("en-AU")} credits`}{" "}
                  off eligible packs, up to{" "}
                  {coupon.terms.maximumDiscount.toLocaleString("en-AU")} credits
                  · {coupon.terms.accountLimit} use(s) per account
                  {coupon.terms.firstPurchaseOnly
                    ? " · First pack purchase only"
                    : ""}
                  . Expires{" "}
                  {new Date(coupon.terms.expiresAt).toLocaleString("en-AU", {
                    timeZone: "Australia/Sydney",
                  })}{" "}
                  Sydney. Used only when purchase succeeds.
                </p>
              )}
            </form>
          )}
          {commercial && sizes.length > 0 && (
            <div className="pack-comparison-header">
              <h2>Compare packs</h2>
              <div role="group" aria-label="Cards in each pack">
                {sizes.map(n => (
                  <button key={n} type="button" className="pack-control"
                    aria-pressed={selectedSize === n} onClick={() => setSize(n)}>
                    {n} {n === 1 ? "card" : "cards"}
                  </button>
                ))}
              </div>
            </div>
          )}
          {["PREMIUM", "STANDARD", "OTHER"].map((family) => {
            const products = sportProducts
              .filter((p) =>
                family === "OTHER"
                  ? !["PREMIUM", "STANDARD"].includes(p.tier)
                  : p.tier === family && (!commercial || p.cards === selectedSize),
              )
              .sort((a, b) => b.cards - a.cards);
            if (!products.length) return null;
            return (
              <section
                className="pack-family"
                data-family={family}
                key={family}
              >
                {!commercial && <header>
                  <h2>
                    {family === "PREMIUM"
                      ? "Premium"
                      : family === "STANDARD"
                        ? "Standard"
                        : "Packs"}
                  </h2>
                  <p>
                    {family === "PREMIUM"
                      ? "Ultra Rare, Legendary or Icon on every card."
                      : family === "STANDARD"
                        ? "Rare, Elite, Ultra Rare, Legendary or Icon."
                        : "Choose your pack."}
                  </p>
                </header>}
                <div className="pack-product-grid">
                  {products.map((p) => (
                    <article className="pack-product" key={p.id}>
                      <PackArtwork
                        presentation="catalogue"
                        sport={sport}
                        count={p.cards}
                        name={title(p)}
                        premium={p.tier === "PREMIUM"}
                      />
                      <h3>{commercial && family !== "OTHER" ? (
                        <>{family === "STANDARD" ? "Standard" : "Premium"} <span>{p.cards}-card pack</span></>
                      ) : title(p)}</h3>
                      <p className="pack-product-guarantee">
                        {commercial && p.weights
                          ? rarities.filter(r => p.weights![r] > 0).map(r => rarityRule(r).label).join(" · ")
                          : `${p.cards} ${p.cards === 1 ? "card" : "cards"}`}
                      </p>
                      <p className="pack-price">
                        {quoteFor(p) && (
                          <>
                            <s>{credits(p.price)}</s>{" "}
                          </>
                        )}
                        <strong>{credits(priceFor(p))}</strong> {creditLabel}
                      </p>
                      {commercial && (
                        <p className="pack-balance-preview">
                          {priceFor(p) <= s.wallet.spendable
                            ? `${credits(s.wallet.spendable - priceFor(p))} credits left after purchase`
                            : `Short by ${credits(priceFor(p) - s.wallet.spendable)} credits`}
                        </p>
                      )}
                      {coupon && (
                        <p className="small-note">
                          {quoteFor(p)
                            ? `${coupon.code} · Save ${credits(quoteFor(p)!.saving)} credits`
                            : "Coupon not eligible · regular price"}
                        </p>
                      )}
                      <button
                        className="pack-control primary"
                        aria-label={`Buy ${commercial ? offerName(p) : title(p)}`}
                        aria-haspopup={commercial ? "dialog" : undefined}
                        disabled={
                          busy ||
                          recovery ||
                          couponBusy ||
                          !p.available ||
                          !!s.wallet.reviewRequired ||
                          (!commercial && s.wallet.spendable < priceFor(p))
                        }
                        onClick={(event) => {
                          setError("");
                          reviewPointer.current = event.detail > 0
                            ? { x: event.clientX, y: event.clientY, at: event.timeStamp }
                            : null;
                          setReview(p);
                          setReviewCoupon(quoteFor(p));
                        }}
                      >
                        {commercial ? "Buy" : <>Buy{" "}{p.tier === "PREMIUM"
                          ? "Premium"
                          : p.tier === "STANDARD"
                            ? "Standard"
                            : sportDisplayText(p.name)}</>}
                      </button>
                      {s.wallet.reviewRequired ? (
                        <p className="small-note">
                          Purchases are paused while your wallet is under
                          review.
                        </p>
                      ) : !p.available ? (
                        <p className="small-note">
                          {p.availabilityReason ??
                            "This pack is currently unavailable."}
                        </p>
                      ) : (
                        !commercial &&
                        s.wallet.spendable < priceFor(p) && (
                          <p className="small-note">
                            Insufficient available {creditLabel}
                          </p>
                        )
                      )}
                      {commercial && <FamilyDisclosures p={p} compare />}
                    </article>
                  ))}
                </div>
                {!commercial && <FamilyDisclosures p={products[0]} />}
                {!commercial &&
                  family === "STANDARD" &&
                  ["nfl", "afl", "nrl"].includes(sport) && (
                    <WeeklyCorePanel
                      key={sport}
                      member={s.member}
                      sport={sport as "nfl" | "afl" | "nrl"}
                    />
                  )}
              </section>
            );
          })}
          {!commercial &&
            !sportProducts.some((p) => p.tier === "STANDARD") &&
            ["nfl", "afl", "nrl"].includes(sport) && (
              <WeeklyCorePanel
                key={sport}
                member={s.member}
                sport={sport as "nfl" | "afl" | "nrl"}
              />
            )}
          {s.economyEnabled && (
            <p className="small-note">
              {!commercial && sport === "nfl"
                ? "Core cards are exclusive to weekly starter packs."
                : "Core cards are free and are never included in paid packs."}
            </p>
          )}
          {sportProducts.some((p) => p.availabilityRetryable) && (
            <button
              className="pack-control secondary"
              disabled={busy || submitting}
              onClick={async () => {
                setSubmitting(true);
                setError("");
                try {
                  await refresh();
                } catch {
                  setError(
                    "Pack availability could not be refreshed. Please retry.",
                  );
                } finally {
                  setSubmitting(false);
                }
              }}
            >
              Retry availability
            </button>
          )}
          {!review && error && <p role="alert">{error}</p>}
        </div>
      )}
      {tab !== "buy" && (
        <section
          id="pack-history"
          className="pack-library"
          aria-label={tab === "mine" ? "My Packs" : "Pack history"}
        >
          {tab === "history" && <h2>Pack history</h2>}
          {commercial && tab === "mine" && library.length > 0 && (
            <h2 className="pack-library-count">
              Unopened ({library.length}{hasMore ? "+" : ""}){starters.length > 0 && ` · ${starters.length} free starter${starters.length === 1 ? "" : "s"}`}
            </h2>
          )}
          {!commercial && ["nfl", "afl", "nrl"].includes(sport) && (
            <WeeklyCorePanel
              key={sport}
              member={s.member}
              sport={sport as "nfl" | "afl" | "nrl"}
              history={tab === "history"}
            />
          )}
          {!commercial && sport === "nfl" && tab === "history" && (
            <StarterPackHistory member={s.member} />
          )}
          {(tab === "mine" ? unopened : historyPacks).length === 0 && (
            <p>
              {tab === "mine"
                ? hasMore ? "No unopened packs in this batch. Load more packs below to check earlier orders." : "No unopened packs."
                : "Your pack history will appear here."}
            </p>
          )}
          {tab === "mine" && unopened.length > 0 && (
            <div className="sealed-pack-grid">
              {library.map((p) => (
                <article
                  className="sealed-pack-tile"
                  key={p.id}
                  data-pack-id={p.id}
                >
                  <PackArtwork
                    sport={sport}
                    count={p.cardCount ?? p.receipt?.cards.length}
                    name={title(p)}
                    premium={p.type === "PREMIUM"}
                    core={p.type === "CORE"}
                    presentation="catalogue"
                  />
                  <button
                    type="button"
                    className="pack-control primary"
                    aria-label={`Open ${title(p)} · ${sportDisplayName(sport)}`}
                    disabled={busy || recovery}
                    onClick={() => open(p.id, false)}
                  >
                    {commercial ? `Open ${title(p)}` : "Open"}
                  </button>
                </article>
              ))}
            </div>
          )}
          {tab === "history" && historyPacks.map((p) => (
            <article
              className="pack-history-row"
              key={p.id}
              data-pack-id={p.id}
            >
              <PackArtwork
                sport={sport}
                count={p.cardCount ?? p.receipt?.cards.length}
                name={title(p)}
                premium={p.type === "PREMIUM"}
                core={p.type === "CORE"}
                compact
              />
              <div>
                <h3>{title(p)}</h3>
                <p>
                  {p.status === "SEALED" ? "Ready to open" : "Opened"} ·{" "}
                  {p.cardCount ?? p.receipt?.cards.length ?? "—"}{" "}
                  {(p.cardCount ?? p.receipt?.cards.length) === 1
                    ? "card"
                    : "cards"}
                </p>
                <p className="small-note">
                  {p.purchasedAt
                    ? new Date(p.purchasedAt).toLocaleString("en-AU", {
                        timeZone: "Australia/Sydney",
                        dateStyle: "medium",
                        timeStyle: "short",
                      })
                    : "Date unavailable"}
                  {p.award
                    ? ` · ${p.award.reason === "PROMOTION" ? "Promotion" : "Prize"} · Free`
                    : p.referralReward
                      ? " · Referral reward · Free"
                      : p.paidCredits !== null
                      ? ` · ${credits(p.paidCredits)} ${creditLabel}`
                      : ""}
                </p>
                {p.award && (
                  <p className="small-note">Award receipt: {p.award.id}</p>
                )}
                {p.coupon && (
                  <p className="small-note">
                    {p.coupon.code} · Original {credits(p.coupon.original)} ·
                    Saved {credits(p.coupon.saving)} credits
                  </p>
                )}
              </div>
              <button
                className="pack-control secondary"
                disabled={busy || recovery}
                onClick={() => open(p.id, p.status === "OPENED")}
              >
                {p.status === "SEALED" ? "Open Pack" : commercial ? "Replay – same cards" : "Replay"}
              </button>
            </article>
          ))}
          {tab === "history" && (
            <p className="small-note">
              Replays show your original result. No credits spent and no new
              cards awarded.
            </p>
          )}
        </section>
      )}
      {!commercial && <p className="pack-no-cash">Test {creditName} · No cash value</p>}
      <NavigationShortcut
        compact
        icon="save"
        href={`/fantasy/cards?sport=${sport}`}
      >
        {commercial ? "View My Cards" : "View Collection"}
      </NavigationShortcut>
      {review && (
        <FantasySheet
          title={needsTopUp ? "Add credits for this pack" : "Confirm purchase"}
          className="pack-purchase-sheet"
          dismissOnBackdrop={!submitting && !recovery}
          onClose={() => setReview(null)}
        >
          <div className="pack-purchase-review" data-quote={commercial || undefined}>
            {needsTopUp ? (
              <>
                <h3>{offerName(review)} · {sportDisplayName(sport)}</h3>
                <p>
                  Price {credits(reviewCoupon?.charge ?? review.price)} {creditLabel}.{" "}
                  You have {credits(s.wallet.spendable)} credits and need{" "}
                  {credits(shortfall)} more. After topping up, confirm the pack
                  separately.
                </p>
                {creditStore === "apple" ? (
                  <AppleCommercialCredits
                    member={s.member}
                    spendable={s.wallet.spendable}
                    packQuote={{
                      name: title(review),
                      price: reviewCoupon?.charge ?? review.price,
                    }}
                    onSettled={async () => {
                      await refresh();
                    }}
                  />
                ) : creditStore === "default" ? (
                  <GoogleCommercialCredits
                    member={s.member}
                    spendable={s.wallet.spendable}
                    creditPack={
                      reviewCoupon ? undefined : `${review.tier}-${review.cards}`
                    }
                    onSettled={async () => {
                      await refresh();
                    }}
                  />
                ) : <p role="status">Loading store prices…</p>}
              </>
            ) : submitting ? (
              <PurchaseTransition state="processing" />
            ) : recovery ? (
              <PurchaseTransition state="pending" />
            ) : (
              <>
                <div className="pack-quote-title">
                  <PackArtwork
                    sport={sport}
                    count={review.cards}
                    name={title(review)}
                    premium={review.tier === "PREMIUM"}
                    compact={commercial}
                  />
                  <div>
                    <h3>{commercial ? offerName(review) : title(review)}</h3>
                    <p>{commercial && `${sportDisplayName(sport)} · `}
                      {review.odds?.headline ?? `${review.cards} ${review.cards === 1 ? "card" : "cards"}`}
                    </p>
                  </div>
                </div>
                <dl>
                  {(!commercial || reviewCoupon) && <div>
                    <dt>Pack price</dt>
                    <dd>
                      {credits(review.price)} {creditLabel}
                    </dd>
                  </div>}
                  {reviewCoupon && (
                    <div>
                      <dt>{reviewCoupon.code} saving</dt>
                      <dd>−{credits(reviewCoupon.saving)} credits</dd>
                    </div>
                  )}
                  <div>
                    <dt>You pay</dt>
                    <dd>
                      {credits(reviewCoupon?.charge ?? review.price)}{" "}
                      {creditLabel}
                    </dd>
                  </div>
                  <div>
                    <dt>Available</dt>
                    <dd>
                      {credits(s.wallet.spendable)} {creditLabel}
                    </dd>
                  </div>
                  <div>
                    <dt>After purchase</dt>
                    <dd>
                      {credits(
                        packBalance(
                          s.wallet.spendable,
                          reviewCoupon?.charge ?? review.price,
                        ),
                      )}{" "}
                      {creditLabel}
                    </dd>
                  </div>
                </dl>
                {review.odds?.guarantee && (
                  <p className="small-note">{review.odds.guarantee}</p>
                )}
                <FamilyDisclosures p={review} expanded compare={commercial} />
              </>
            )}
            {error && <p role="alert">{error}</p>}
            {recovery && !submitting && (
              <div role="status">
                <p>
                  Your purchase is awaiting confirmation. Checking it again uses
                  the same request and cannot charge you twice.
                </p>
                {recover ? (
                  <button
                    type="button"
                    className="pack-control primary"
                    disabled={busy}
                    onClick={async () => {
                      if (flight.current) return;
                      flight.current = true;
                      setSubmitting(true);
                      setError("");
                      try {
                        await recover();
                        setReview(null);
                      } catch (e) {
                        setError(
                          e instanceof Error
                            ? e.message
                            : "Still awaiting confirmation. Try checking again.",
                        );
                      } finally {
                        flight.current = false;
                        setSubmitting(false);
                      }
                    }}
                  >
                    Check pending purchase
                  </button>
                ) : (
                  <p>Close this review and use “Retry pending transaction”.</p>
                )}
              </div>
            )}
            {error && !recovery && (
              <button
                className="pack-control secondary"
                disabled={busy}
                onClick={async () => {
                  try {
                    await refresh();
                    setReview(null);
                  } catch {
                    setError(
                      "Could not refresh pack details. Please try again.",
                    );
                  }
                }}
              >
                Refresh packs and review again
              </button>
            )}
            <div className="pack-review-actions">
              <button
                className="pack-control secondary"
                onClick={() => setReview(null)}
              >
                {recovery || submitting ? "Close review" : "Cancel"}
              </button>
              {!needsTopUp && (
                <button
                  className="pack-control primary"
                  disabled={
                    busy ||
                    submitting ||
                    recovery ||
                    !reviewAvailable ||
                    !!error ||
                    packBalance(
                      s.wallet.spendable,
                      reviewCoupon?.charge ?? review.price,
                    ) < 0
                  }
                  onClick={(event) => {
                    if (!repeatedBuyTap(event)) void confirm();
                  }}
                >
                  {submitting ? "Confirming…" : commercial
                    ? `Spend ${credits(reviewCoupon?.charge ?? review.price)} credits`
                    : "Confirm Purchase"}
                </button>
              )}
            </div>
            <p className="pack-no-cash">
              {submitting || recovery
                ? "Closing this review does not cancel a submitted request. Your request is saved for recovery, including after a refresh."
                : commercial
                  ? "No credits deducted until you confirm."
                  : "No credits deducted until you confirm. Test credits have no cash value."}
            </p>
          </div>
        </FantasySheet>
      )}
    </section>
  );
}
