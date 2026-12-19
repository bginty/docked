"use client";
import { creditName, supportAddress } from "../brand/customer-brand";
import { sportDisplayText } from "@/core/customer-sports";
import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import Link from "next/link";
import type { CommercialSport } from "@/core/commercial-billing";
import type { PackShopState } from "@/core/pack-shop-state";
import type { AwardedCard, PackReceipt } from "@/core/pack-opening";
import { boundedFetch } from "@/core/bounded-request";
import { purchaseTiming } from "@/core/purchase-performance";
import { PackShop } from "./pack-shop";
import PackOpening from "./pack-opening-lazy";
import { CollectibleViewer } from "./collectible-viewer";
import { GoogleCommercialCredits } from "./google-test-credits";
import { AppleCommercialCredits } from "./apple-test-credits";
import { NavigationShortcut } from "./navigation-shortcut";
import { packShopHref } from "@/core/pack-presentation";
import { LightSweep } from "./startup-loading";
import { useEnvironmentPresentation } from "./environment-context";
import "./member-credit-clarity.css";
type View = PackShopState & {
  next: number | null;
  history: { id: string; at: string; label: string; change: number }[];
};
const endpoint = "/api/store/google/commercial";
/** Settlement adapter only: the existing shop, confirmation, artwork and reveal
 * components remain shared. Server ownership/quotes determine every mutation. */
export function CommercialMember({
  member,
  sport = "nfl",
  surface = "packs",
  creditPack,
}: {
  member: string;
  sport?: CommercialSport;
  surface?: "packs" | "wallet";
  creditPack?: string;
}) {
  const { reviewOnly } = useEnvironmentPresentation();
  const [view, setView] = useState<View | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [attempt, setAttempt] = useState(0);
  const [store, setStore] = useState<"apple" | "default" | null>(null);
  useEffect(() => {
    setStore(
      Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios"
        ? "apple"
        : "default",
    );
  }, []);
  const WalletCredits =
    store === "apple" ? AppleCommercialCredits : GoogleCommercialCredits;
  const [pack, setPack] = useState<string | null>(null),
    [locatedPack, setLocatedPack] = useState<View["packs"][number] | null>(
      null,
    ),
    [card, setCard] = useState<AwardedCard | null>(null),
    [repeat, setRepeat] = useState<{ product: string; nonce: number } | null>(
      null,
    );
  const [wallet, setWallet] = useState<{
    balance: number;
    spendable: number;
    held: number;
    reviewRequired: boolean;
    history: View["history"];
  } | null>(null);
  const [recovery, setRecovery] = useState(false),
    [completionError, setCompletionError] = useState("");
  const pending = useRef<{
      request: string;
      command: unknown;
      /** Presentation only; the server revalidates this request on every retry. */
      confirmed?: true;
    } | null>(null),
    flight = useRef(false),
    alive = useRef(true),
    generation = useRef(0),
    viewRequest = useRef(0),
    walletRequest = useRef(0);
  const key = `docked:commercial:pending:${member}`;
  async function refresh() {
    const current = generation.current,
      request = ++viewRequest.current;
    const r = await boundedFetch(endpoint + "?view=packs", {
      cache: "no-store",
    });
    if (!r.ok) throw Error("Packs could not be loaded. Please retry.");
    const v = (await r.json()) as View;
    if (v.member !== member || v.environment !== "commercial")
      throw Error("Account changed. Sign in again.");
    if (
      alive.current &&
      current === generation.current &&
      request === viewRequest.current
    )
      setView(v);
    return v;
  }
  async function refreshWallet() {
    const current = generation.current,
      request = ++walletRequest.current;
    const r = await boundedFetch(endpoint + "?view=wallet-activity", {
      cache: "no-store",
    });
    if (!r.ok) throw Error("We couldn’t update your wallet. Check the original purchase before paying again.");
    const v = await r.json();
    if (v.member !== member) throw Error("Account changed.");
    if (!v.wallet || !Array.isArray(v.history)) throw Error("We couldn’t update your transaction history. Check the original purchase before paying again.");
    if (
      alive.current &&
      current === generation.current &&
      request === walletRequest.current
    )
      setWallet({ ...v.wallet, history: v.history });
  }
  useEffect(() => {
    alive.current = true;
    const current = ++generation.current;
    pending.current = null;
    setRecovery(false);
    setView(null);
    setWallet(null);
    setPack(null);
    setLocatedPack(null);
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        pending.current = JSON.parse(raw);
        setRecovery(true);
      }
    } catch {
      setError("Device storage is required before confirming purchases.");
    }
    void Promise.all([
      surface === "packs" || creditPack ? refresh() : Promise.resolve(),
      surface === "wallet" ? refreshWallet() : Promise.resolve(),
    ]).catch((e) => {
      if (alive.current && current === generation.current) setError(e.message);
    });
    return () => {
      alive.current = false;
      generation.current++;
    };
  }, [member, attempt, surface, creditPack]);
  async function purchase(command: unknown) {
    const current = generation.current;
    if (flight.current) throw Error("A purchase is already in progress.");
    if (
      pending.current &&
      JSON.stringify(pending.current.command) !== JSON.stringify(command)
    )
      throw Error("Resolve the pending purchase first.");
    const p: NonNullable<typeof pending.current> = pending.current ?? {
      request: crypto.randomUUID(),
      command,
    };
    localStorage.setItem(key, JSON.stringify(p));
    pending.current = p;
    setRecovery(true);
    flight.current = true;
    setBusy(true);
    setError("");
    const timing = purchaseTiming("commercial-credit", "purchase");
    let response: Response | undefined;
    try {
      const r = await boundedFetch(endpoint + "?action=pack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          request: p.request,
          ...(command as object),
          expectedMember: member,
        }),
      });
      const result = await r.json();
      response = r;
      if (!alive.current || current !== generation.current)
        throw Error(
          "Account view changed. Check this purchase from the original account.",
        );
      if (!r.ok) {
        if (result.outcome === "rejected" && !p.confirmed) {
          localStorage.removeItem(key);
          pending.current = null;
          setRecovery(false);
        }
        throw Error(
          result.error ||
            "Purchase status unavailable. Retry the same request.",
        );
      }
      timing("confirmed", response);
      // A successful debit/issuance is not undone by a failed history GET.
      // Retain this exact request until its committed pack can be displayed.
      pending.current = { ...p, confirmed: true };
      try {
        localStorage.setItem(key, JSON.stringify(pending.current));
      } catch {
        // The original envelope was persisted before POST. Keep it for recovery
        // even if storing the optional presentation marker is unavailable.
      }
      try {
        await refresh();
      } catch {
        if (alive.current && current === generation.current)
          setError(
            "Purchase confirmed. Your pack is saved, but pack history could not load. Check the saved purchase to retrieve it; do not purchase again.",
          );
        // Close the confirmation sheet as a successful purchase. The separate
        // saved-pack recovery remains visible and retains the original UUID.
        return result;
      }
      if (!alive.current || current !== generation.current)
        throw Error(
          "Account view changed. Retrieve this pack from the original account.",
        );
      localStorage.removeItem(key);
      pending.current = null;
      setRecovery(false);
      setPack(result.id);
      window.dispatchEvent(new Event("docked-app-resume"));
      return result;
    } catch (e) {
      timing(pending.current ? "pending" : "failed", response);
      if (alive.current && current === generation.current)
        setError(e instanceof Error ? e.message : "Please retry.");
      throw e;
    } finally {
      flight.current = false;
      if (alive.current && current === generation.current) setBusy(false);
    }
  }
  async function showPack(id: string) {
    const current = generation.current;
    const listed = view?.packs.find((p) => p.id === id);
    if (listed) {
      setLocatedPack(listed);
    } else {
      // A claim from this or another device can be outside the loaded history page.
      try {
        const r = await boundedFetch(
          endpoint + "?view=packs&packId=" + encodeURIComponent(id),
          { cache: "no-store" },
        );
        if (!r.ok) throw Error();
        const result: View = await r.json();
        const saved = result.packs.find((p) => p.id === id);
        if (
          result.member !== member ||
          result.environment !== "commercial" ||
          !saved
        )
          throw Error();
        if (!alive.current || current !== generation.current) return;
        setLocatedPack(saved);
      } catch {
        if (alive.current && current === generation.current)
          setError("Your pack could not be loaded. Refresh to try again.");
        return;
      }
    }
    setPack(id);
    setCompletionError("");
  }
  const selected =
    view?.packs.find((p) => p.id === pack) ??
    (locatedPack?.id === pack ? locatedPack : null);
  const nextPack = view?.packs.find(
    (p) =>
      p.id !== pack && p.status === "SEALED" && p.sport === selected?.sport,
  );
  return (
    <div className="test-wallet pack-wallet">
      {error && (
        <div role="alert">
          <p>{error === "Insufficient Docked Credits" ? `Insufficient ${creditName}` : error}</p>
          <button
            onClick={() => {
              setError("");
              setAttempt((n) => n + 1);
            }}
          >
            Retry loading
          </button>
        </div>
      )}
      {surface === "packs" && !view && !error && (
        <LightSweep compact label="Loading your wallet and packs…" />
      )}
      {recovery && (
        <p role="status">
          {pending.current?.confirmed
            ? "Your purchase is confirmed. Retrieve the saved pack to continue."
            : "A purchase is awaiting confirmation."}{" "}
          <button
            disabled={busy}
            onClick={() => {
              if (pending.current)
                void purchase(pending.current.command).catch(() => {});
            }}
          >
            {pending.current?.confirmed
              ? "Retrieve purchased pack"
              : "Check pending purchase"}
          </button>
        </p>
      )}
      {surface === "wallet" && (
        <>
          <section className="wallet-balance wallet-heading dd-balance" aria-label="Credits balance">
            <span className="dd-wallet-label">Wallet</span>
            <h1>{creditName}</h1>
            {wallet && Number.isSafeInteger(wallet.spendable) ? (
              <>
                <div className="dd-credit-summary">
                  <span className="dd-wallet-label">{error ? "Last shown as available" : "Available to spend"}</span>
                  <strong className="wallet-spendable">
                    {wallet.spendable.toLocaleString("en-AU")} <span>credits</span>
                  </strong>
                  {!wallet.reviewRequired && wallet.held > 0 && (
                    <p>{wallet.held.toLocaleString("en-AU")} additional credits are unavailable to spend.</p>
                  )}
                  <p>Store top-ups are for in-app spending only. You can’t withdraw them.</p>
                </div>
                {wallet.reviewRequired && (
                  <p>
                    Spending is paused while a purchase is reviewed.
                    {wallet.held > 0
                      ? ` ${wallet.held.toLocaleString("en-AU")} credits are held.`
                      : ""}{" "}
                    Contact {supportAddress}.
                  </p>
                )}
              </>
            ) : (
              <p role="status">{error || wallet ? "Balance unavailable. Check your history before paying again." : "Loading balance…"}</p>
            )}
            <nav className="dd-wallet-jumps" aria-label="Quick wallet links">
              <a href="#credit-history">Transaction history</a>
              <a href="#purchase-assistance">Purchase help</a>
            </nav>
          </section>
          <div id="add-credits" className="dd-wallet-topups">
            {store && (
              <WalletCredits
                creditPack={creditPack}
                packQuote={view?.products.find(
                  (p) =>
                    p.available &&
                    p.sport === sport &&
                    p.tier + "-" + p.cards === creditPack,
                )}
                spendable={
                  wallet && !wallet.reviewRequired ? wallet.spendable : undefined
                }
                member={member}
                onSettled={refreshWallet}
              />
            )}
            {!store && <p role="status">Loading purchase options…</p>}
          </div>
          <div className="dd-wallet-help">
            {!reviewOnly && (
              <details>
                <summary>What can I withdraw?</summary>
                <p>Your spendable balance doesn’t show purchased and promotional credits separately. Check your history for individual transactions.</p>
                <p>Eligible card sale proceeds and funded cash prizes can be withdrawn after the required identity and bank checks. Check your available withdrawal amount separately.</p>
                <Link className="pack-control secondary" href="/profile/withdrawals">Request a withdrawal</Link>
              </details>
            )}
            <section id="purchase-assistance">
              <h2>Missing credits?</h2>
              <p>Don’t pay again. Open the app on the device you used, sign in to the same account and choose <strong>Check purchases</strong> under Add credits when available. Then check your history.</p>
              <nav aria-label="Wallet support">
                <Link href="/help">Help &amp; support</Link>
                {store !== "apple" && <Link href="/refund-policy">Refund assistance</Link>}
              </nav>
            </section>
          </div>
          {store === "apple" && (
            <nav aria-label="App Store purchase information">
              <Link href="/refund-policy?store=apple#apple-purchase-notice">
                App Store purchases and refunds
              </Link>
              {" · "}
              <Link href="/privacy?store=apple#apple-purchase-notice">
                Purchase privacy
              </Link>
            </nav>
          )}
          <div className="actions dd-wallet-next">
            <NavigationShortcut href={packShopHref(sport)}>
              Free &amp; paid packs
            </NavigationShortcut>
            <NavigationShortcut href={packShopHref(sport, "mine")}>
              My packs
            </NavigationShortcut>
            <NavigationShortcut href={`/fantasy/cards?sport=${sport}`}>
              My Cards
            </NavigationShortcut>
          </div>
          <section className="panel dd-credit-history" id="credit-history">
            <h2>Transaction history</h2>
            {!wallet && <p role="status">{error ? "Transaction history unavailable. Retry loading to check your purchases." : "Loading transactions…"}</p>}
            {wallet && error && <p role="status">These transactions may be out of date.</p>}
            {wallet?.history.length === 0 && !error && <p>Your credit transactions will appear here.</p>}
            {wallet && wallet.history.length >= 50 && <small>Most recent 50 credit transactions</small>}
            {wallet?.history.map((h) => (
              <p className="dd-credit-row" key={h.id}>
                <strong>{sportDisplayText(h.label)} ·</strong>{" "}
                <strong data-added={h.change > 0}>
                  {h.change > 0 ? "+" : ""}{h.change.toLocaleString("en-AU")} {creditName}
                </strong>
                <time dateTime={h.at}>{new Date(h.at).toLocaleDateString("en-AU")}</time>
              </p>
            ))}
          </section>
        </>
      )}
      {surface === "packs" && view && (
        <PackShop
          creditStore={store}
          state={view}
          sport={sport}
          busy={busy}
          recovery={recovery}
          recover={async () => {
            if (!pending.current)
              throw Error("No saved purchase. Refresh your packs.");
            return purchase(pending.current.command);
          }}
          refresh={refresh}
          purchase={(p) =>
            purchase({
              sport: p.sport,
              family: p.tier,
              size: p.cards,
              configurationHash: p.version,
              confirmed: true,
            })
          }
          open={(id) => void showPack(id)}
          repeatRequest={repeat}
          repeatStatus={(_, e) => setCompletionError(e)}
        />
      )}
      {surface === "packs" &&
        view?.next !== null &&
        view?.next !== undefined && (
          <button
            disabled={busy}
            onClick={async () => {
              const current = generation.current,
                request = ++viewRequest.current;
              setBusy(true);
              try {
                const r = await boundedFetch(
                  endpoint + "?view=packs&offset=" + view.next,
                  { cache: "no-store" },
                );
                if (!r.ok) throw Error("Could not load more packs.");
                const next = (await r.json()) as View;
                if (next.member !== member) throw Error("Account changed.");
                if (
                  !alive.current ||
                  current !== generation.current ||
                  request !== viewRequest.current
                )
                  return;
                setView((v) =>
                  v
                    ? {
                        ...next,
                        packs: [
                          ...v.packs,
                          ...next.packs.filter(
                            (p) => !v.packs.some((old) => old.id === p.id),
                          ),
                        ],
                      }
                    : next,
                );
              } catch (e) {
                if (alive.current && current === generation.current)
                  setError((e as Error).message);
              } finally {
                if (alive.current && current === generation.current)
                  setBusy(false);
              }
            }}
          >
            Load more packs
          </button>
        )}
      {selected && (
        <PackOpening
          commercial
          key={selected.id}
          userId={member}
          name={selected.name}
          sport={selected.sport}
          cardCount={selected.cardCount ?? undefined}
          packType={selected.type}
          openedOnEntry={selected.status === "OPENED"}
          ownedIds={[]}
          teamHref={`/fantasy/play?sport=${selected.sport}`}
          openPack={async () => {
            const current = generation.current;
            const timing = purchaseTiming("commercial-credit", "open");
            try {
              const r = await boundedFetch(endpoint + "?action=open", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  id: selected.id,
                  expectedMember: member,
                }),
              });
              if (!r.ok) throw Error("Pack could not be opened. Please retry.");
              const receipt = (await r.json()) as PackReceipt;
              if (!alive.current || current !== generation.current)
                throw Error(
                  "Account changed. Retrieve this pack from the original account.",
                );
              // The receipt is already committed. Wallet/history reload must not
              // delay it or turn a successful opening into a misleading failure.
              void refresh().catch(() => {
                if (alive.current && current === generation.current)
                  setCompletionError(
                    "Cards are confirmed. Pack history could not refresh; retry it when your connection returns.",
                  );
              });
              window.dispatchEvent(new Event("docked-app-resume"));
              timing("confirmed", r);
              return receipt;
            } catch (error) {
              timing("pending");
              throw error;
            }
          }}
          onClose={() => setPack(null)}
          onViewCard={(c) => setCard(c)}
          collectionHref={`/fantasy/cards?sport=${selected.sport}`}
          completionBusy={busy || recovery}
          completionError={completionError}
          nextPack={
            nextPack
              ? {
                  name: nextPack.name,
                  open: () => {
                    setPack(nextPack.id);
                    setCompletionError("");
                  },
                }
              : undefined
          }
          onBuyAnother={
            selected.type === "CORE" ||
            !view?.products.some(
              (p) => p.id === selected.product && p.sport === selected.sport,
            )
              ? undefined
              : () => {
                  if (selected.product && !busy && !recovery)
                    setRepeat({ product: selected.product, nonce: Date.now() });
                }
          }
        />
      )}
      {card && <CollectibleViewer card={card} onClose={() => setCard(null)} />}
    </div>
  );
}
