"use client";
import { sportDisplayText } from "@/core/customer-sports";
import { creditTopUpPlan, selectedCreditPack } from "@/core/credit-top-up";
import originalOffers from "../../config/store-credit-package-drafts.json";
import { purchaseTiming } from "@/core/purchase-performance";
import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from "@capacitor/core";
import { useEffect, useRef, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";

type Offer = {
  token: string;
  price: string;
  currency: string;
  priceMicros?: number;
  purchaseOptionId?: string;
  discount?: boolean;
};
type StoreItem = {
  id: string;
  name: string;
  offers: Offer[];
};
type PurchaseEvent = { responseCode: number; purchases: { token: string }[] };
interface Billing {
  capabilities(): Promise<{
    enabled: boolean;
    environment?: "test" | "commercial";
  }>;
  products(): Promise<{ products: StoreItem[] }>;
  purchase(args: {
    productId: string;
    accountBinding: string;
    offerToken: string;
  }): Promise<unknown>;
  reconcile(): Promise<{ purchases: { token: string }[] }>;
  addListener(
    name: "purchasesUpdated",
    callback: (e: PurchaseEvent) => void,
  ): Promise<PluginListenerHandle>;
}
const billing = registerPlugin<Billing>("DockedBilling");
type Session = {
  isolatedTestOnly?: boolean;
  member: string;
  accountBinding: string;
  environment: "test" | "commercial";
  products: { id: string; credits: number; audCents?: number }[];
};

function eligibleOffer(
  offer: Offer,
  product: Session["products"][number],
  mode: Session["environment"],
) {
  if (!offer.token || !offer.price || offer.currency !== "AUD") return false;
  if (mode === "test") return true;
  // v31 has no structured pricing and only knows the original two products.
  if (offer.priceMicros === undefined)
    return originalOffers.products.some((p) => p.id === product.id);
  return (
    offer.purchaseOptionId === "buy-au" &&
    offer.discount === false &&
    offer.priceMicros === (product.audCents ?? 0) * 10000
  );
}

/** Invisible unless BOTH the native allowlist and account-specific server gate
 * admit no-charge testing. No PayPal link, client allocation or local receipt cache. */
export function GoogleTestCredits(props: {
  member: string;
  onSettled: () => Promise<void>;
}) {
  return <GoogleCredits {...props} mode="test" />;
}
export function GoogleCommercialCredits(props: {
  creditPack?: string;
  spendable?: number;
  member: string;
  onSettled: () => Promise<void>;
}) {
  return <GoogleCredits {...props} mode="commercial" />;
}
function GoogleCredits({
  member,
  onSettled,
  mode,
  creditPack,
  spendable,
}: {
  creditPack?: string;
  spendable?: number;
  member: string;
  onSettled: () => Promise<void>;
  mode: "test" | "commercial";
}) {
  const endpoint =
    mode === "test" ? "/api/store/google/test" : "/api/store/google/commercial";
  const [items, setItems] = useState<(StoreItem & { credits: number })[]>([]),
    [session, setSession] = useState<Session | null>(null),
    [busy, setBusy] = useState(false),
    [storeState, setStoreState] = useState<"loading" | "web" | "unavailable">(
      "loading",
    ),
    [message, setMessage] = useState(""),
    [refreshAttempt, setRefreshAttempt] = useState(0),
    [diagnostic, setDiagnostic] = useState("");
  const active = useRef(true),
    running = useRef(false),
    queue = useRef(Promise.resolve()),
    settled = useRef(onSettled);
  const checkoutTiming = useRef<ReturnType<typeof purchaseTiming> | null>(null);
  useEffect(() => {
    settled.current = onSettled;
  }, [onSettled]);
  async function readSession() {
    const r = await boundedFetch(endpoint, { cache: "no-store" });
    if (!r.ok)
      throw Error("Google purchases are not enabled for this account.");
    const s = (await r.json()) as Session;
    if (
      s.member !== member ||
      s.environment !== mode ||
      !/^[a-f0-9]{64}$/.test(s.accountBinding)
    )
      throw Error("Purchase session unavailable.");
    return s;
  }
  useEffect(() => {
    active.current = true;
    let stopped = false;
    let listener: PluginListenerHandle | undefined;
    const receive = (purchases: { token: string }[]) => {
      if (!purchases.length) {
        // An empty startup reconciliation is not a wallet mutation. Avoid
        // repeated wallet/pack loads and application-wide resume broadcasts.
        running.current = false;
        setBusy(false);
        return;
      }
      // Serial delivery also handles duplicate Play callbacks safely. Token never
      // enters browser persistence; the server inbox provides durable idempotency.
      queue.current = queue.current
        .catch(() => {})
        .then(async () => {
          if (stopped) return;
          for (const p of purchases.slice(0, 16)) {
            const timing = purchaseTiming(
              mode === "test" ? "google-test" : "google-commercial",
              "verification",
            );
            try {
              const r = await boundedFetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ token: p.token }),
              });
              if (!r.ok)
                throw Error(
                  "Purchase verification is pending. Use Check purchases to retry.",
                );
              const result = await r.json();
              timing(
                result.state === "PURCHASED"
                  ? "confirmed"
                  : result.state === "CANCELLED" || result.state === "REVOKED"
                    ? "failed"
                    : "pending",
                r,
              );
              if (!stopped)
                setMessage(
                  result.state === "PENDING"
                    ? "Payment is pending; no credits added."
                    : result.state === "PURCHASED"
                      ? mode === "test"
                        ? "Test purchase verified."
                        : "Purchase verified. Docked Credits added."
                      : result.state === "REVIEW"
                        ? "Purchase requires review. Contact support; no additional purchase is needed."
                        : "Purchase cancelled or refunded.",
                );
            } catch (error) {
              timing("pending");
              throw error;
            }
          }
          if (!stopped) {
            await settled.current();
            window.dispatchEvent(new Event("docked-app-resume"));
          }
        })
        .catch((e) => {
          if (!stopped)
            setMessage(
              e instanceof Error ? e.message : "Verification pending.",
            );
        })
        .finally(() => {
          if (!stopped) {
            running.current = false;
            setBusy(false);
          }
        });
    };
    void (async () => {
      if (
        !Capacitor.isNativePlatform() ||
        Capacitor.getPlatform() !== "android"
      ) {
        if (!stopped) setStoreState("web");
        return;
      }
      const capability = await billing.capabilities();
      if (!capability.enabled || (capability.environment ?? "test") !== mode) {
        if (!stopped) setStoreState("unavailable");
        return;
      }
      const s = await readSession();
      const available = await billing.products();
      if (stopped) return;
      setSession(s);
      setDiagnostic(
        s.isolatedTestOnly
          ? `TEST connection: ${available.products.length} Google products; ${s.products.length} server-approved products. Store currencies: ${[...new Set(available.products.flatMap((p) => p.offers.map((o) => o.currency)))].join(", ") || "none"}.`
          : "",
      );
      setItems(
        available.products
          .flatMap((p) => {
            const approved = s.products.find((a) => a.id === p.id);
            return approved &&
              p.offers.some((o) => eligibleOffer(o, approved, mode))
              ? [
                  {
                    ...p,
                    offers: p.offers.filter((o) =>
                      eligibleOffer(o, approved, mode),
                    ),
                    credits: approved.credits,
                  },
                ]
              : [];
          })
          .sort((a, b) => a.credits - b.credits),
      );
      listener = await billing.addListener("purchasesUpdated", (e) => {
        if (stopped) return;
        // Includes time spent in Google's UI; not a server-only latency metric.
        checkoutTiming.current?.(e.responseCode === 0 ? "pending" : "failed");
        checkoutTiming.current = null;
        if (e.responseCode === 0) receive(e.purchases);
        else {
          running.current = false;
          setBusy(false);
          setMessage(
            e.responseCode === 1
              ? "Purchase cancelled. No confirmed charge."
              : "Google Play could not finish. Check purchases before retrying.",
          );
        }
      });
      if (stopped) {
        await listener.remove();
        return;
      }
      receive((await billing.reconcile()).purchases);
    })().catch(() => {
      if (!stopped) {
        setItems([]);
        setSession(null);
        setStoreState("unavailable");
      }
    });
    return () => {
      stopped = true;
      active.current = false;
      void listener?.remove();
    };
  }, [member, mode, refreshAttempt]);
  if (!session) {
    if (mode === "test") return null;
    return (
      <section className="panel">
        <h2>Add Docked Credits</h2>
        {storeState === "web" ? (
          <p>
            Open Docked in the installed Android app to buy credits through
            Google Play.
          </p>
        ) : storeState === "unavailable" ? (
          <>
            <p>Google Play purchases are unavailable for this session.</p>
            <button
              className="pack-control"
              onClick={() => {
                setStoreState("loading");
                setRefreshAttempt((n) => n + 1);
              }}
            >
              Refresh store prices
            </button>
          </>
        ) : (
          <p role="status">Checking Google Play availability…</p>
        )}
      </section>
    );
  }
  async function buy(item: StoreItem) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    checkoutTiming.current = purchaseTiming(
      mode === "test" ? "google-test" : "google-commercial",
      "checkout",
    );
    try {
      const s = await readSession();
      if (
        s.accountBinding !== session!.accountBinding ||
        !s.products.some((p) => p.id === item.id)
      )
        throw Error("Account or product changed. Refresh before purchasing.");
      const fresh = (await billing.products()).products.find(
          (p) => p.id === item.id,
        ),
        approved = s.products.find((p) => p.id === item.id),
        offer =
          approved &&
          fresh?.offers.find(
            (o) =>
              eligibleOffer(o, approved, mode) &&
              o.price === item.offers[0].price,
          );
      if (!offer) throw Error("This product is currently unavailable.");
      // Google's own confirmation shows the current authoritative price. This
      // button starts checkout only; the server never credits a client result.
      await billing.purchase({
        productId: item.id,
        accountBinding: s.accountBinding,
        offerToken: offer.token,
      });
    } catch (e) {
      checkoutTiming.current?.("failed");
      checkoutTiming.current = null;
      if (active.current) {
        running.current = false;
        setBusy(false);
        setMessage(e instanceof Error ? e.message : "Google Play unavailable.");
      }
    }
  }
  const selected = selectedCreditPack(creditPack);
  const plan =
    selected && spendable !== undefined
      ? creditTopUpPlan(
          selected.priceCredits,
          spendable,
          items.map((i) => i.credits),
        )
      : null;
  return (
    <section className="panel" aria-labelledby="google-test-title">
      <h2 id="google-test-title">
        {mode === "test" ? "Google Play test purchases" : "Add Docked Credits"}
      </h2>
      <p>
        {mode === "test"
          ? "Authorised license testing only. Continue only when Google shows a test payment method and confirms you will not be charged."
          : "Google Play confirms the price before you pay. Top-up credits are for in-app spending only."}
      </p>
      {mode === "commercial" && (
        <p>
          Standard 9 costs 700 credits and Premium 9 costs 4,900 credits. One
          A$49 purchase covers a Premium 9 pack. Check your available balance
          before choosing a credit package.
        </p>
      )}
      {selected && plan && (
        <p aria-live="polite">
          {sportDisplayText(selected.name)} costs {selected.priceCredits.toLocaleString("en-AU")}{" "}
          credits.{" "}
          {plan.amounts.length ? (
            <>
              Lowest available outlay:{" "}
              {plan.amounts
                .map(
                  (n) =>
                    items.find((item) => item.credits === n)!.offers[0].price,
                )
                .join(" + ")}
              {plan.amounts.length > 1 &&
                " across separate Google Play purchases"}
              .
            </>
          ) : (
            "Your available balance covers this pack."
          )}{" "}
          After buying the pack: {plan.remaining.toLocaleString("en-AU")}{" "}
          credits remaining.
        </p>
      )}
      {items.length > 0 ? (
        <div className="wallet-credit-actions">
          {items.map((item) => (
            <button
              className="pack-control primary"
              key={item.id}
              disabled={busy}
              onClick={() => void buy(item)}
            >
              {item.credits.toLocaleString("en-AU")}{" "}
              {mode === "test" ? "test credits" : "Docked Credits"} ·{" "}
              {item.offers[0].price}
              {plan?.amounts[0] === item.credits
                ? " · Suggested for your pack"
                : ""}
            </button>
          ))}
        </div>
      ) : (
        <p>No products are currently available.</p>
      )}
      <div className="wallet-credit-actions">
        <button
          className="pack-control"
          disabled={busy}
          onClick={() => {
            if (running.current) return;
            running.current = true;
            setBusy(true);
            void billing
              .reconcile()
              .then(async (data) => {
                for (const p of data.purchases.slice(0, 16)) {
                  const r = await boundedFetch(endpoint, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ token: p.token }),
                  });
                  if (!r.ok) throw Error("Verification pending. Retry later.");
                }
                const reconciled = await boundedFetch(
                  endpoint + "?action=reconcile",
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: "{}",
                  },
                );
                if (!reconciled.ok)
                  throw Error("Server reconciliation pending. Retry later.");
                const result = await reconciled.json();
                await settled.current();
                window.dispatchEvent(new Event("docked-app-resume"));
                setMessage(
                  result.morePossible
                    ? "Purchases checked. More may remain; check again shortly."
                    : "Available purchases checked.",
                );
              })
              .catch(() => setMessage("Verification pending. Retry later."))
              .finally(() => {
                running.current = false;
                setBusy(false);
              });
          }}
        >
          Check purchases
        </button>
        <button
          className="pack-control"
          disabled={busy}
          onClick={() => {
            if (!running.current) setRefreshAttempt((n) => n + 1);
          }}
        >
          Refresh store prices
        </button>
      </div>
      {diagnostic && <p role="status">{diagnostic}</p>}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
