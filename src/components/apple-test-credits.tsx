"use client";
import { creditName } from "../brand/customer-brand";
import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { useEffect, useRef, useState } from "react";
import { displayAudStorePrice, quotedCreditTopUpPlan } from "@/core/credit-top-up";
import {
  appleStoreBilling as apple,
  purchaseDisplayedAppleOffer,
  type AppleStoreSession,
  type AppleStoreProduct as Item,
} from "../lib/apple-store-billing";

type Session = Extract<AppleStoreSession, { enabled: true }>;
const purchaseHoldKey = (s: Session) =>
  `docked:apple-checkout:${s.environment}:${s.accountBinding}`;
const pendingMessage =
  "Your App Store purchase is awaiting confirmation. Check purchases for an update.";

type Props = {
  member: string;
  onSettled: () => Promise<void>;
  packQuote?: { name: string; price: number };
  spendable?: number;
};

export function AppleTestCredits(props: Props) {
  return <AppleCredits key={props.member} {...props} surface="test" />;
}

export function AppleCommercialCredits(props: Props) {
  return <AppleCredits key={props.member} {...props} surface="wallet" />;
}

function AppleCredits({
  member,
  onSettled,
  surface,
  packQuote,
  spendable,
}: Props & { surface: "test" | "wallet" }) {
  const [session, setSession] = useState<Session | null>(null),
    [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false),
    [needsCheck, setNeedsCheck] = useState(false),
    [checked, setChecked] = useState(false),
    [message, setMessage] = useState(""),
    [loaded, setLoaded] = useState(false),
    [attempt, setAttempt] = useState(0);
  const running = useRef(false),
    paused = useRef(false),
    active = useRef(true),
    settled = useRef(onSettled);
  function holdCheckout(s: Session, hold: boolean) {
    paused.current = hold;
    try {
      if (hold) localStorage.setItem(purchaseHoldKey(s), "1");
      else localStorage.removeItem(purchaseHoldKey(s));
    } catch {
      /* Keep the current wallet protected when device storage is unavailable. */
    }
    if (active.current) {
      setNeedsCheck(hold);
      setChecked(false);
    }
  }
  useEffect(() => {
    settled.current = onSettled;
  }, [onSettled]);
  useEffect(() => {
    active.current = true;
    let stopped = false,
      listener: PluginListenerHandle | undefined;
    if (Capacitor.getPlatform() === "ios" && Capacitor.isNativePlatform()) {
      void (async () => {
        const s = await apple.capabilities();
        if (
          stopped ||
          !s.enabled ||
          (surface === "test" && s.environment !== "test") ||
          s.member !== member ||
          !s.accountBinding
        )
          return;
        const result = await apple.products();
        if (stopped) return;
        try {
          paused.current = localStorage.getItem(purchaseHoldKey(s)) === "1";
        } catch {
          /* Retain the in-memory state. */
        }
        setNeedsCheck(paused.current);
        if (paused.current) setMessage(pendingMessage);
        setSession(s);
        setItems(result.products.filter((p) => p.currency === "AUD"));
        listener = await apple.addListener("purchaseSettled", () => {
          if (stopped) return;
          const wasPaused = paused.current;
          holdCheckout(s, false);
          if (wasPaused)
            setMessage("App Store purchase checked. Updating your wallet…");
          if (s.environment === "test") {
            void apple
              .capabilities()
              .then((next) => {
                if (
                  !stopped &&
                  next.enabled &&
                  next.environment === "test" &&
                  next.member === member &&
                  next.accountBinding === s.accountBinding
                )
                  setSession(next);
              })
              .catch(() => {
                if (!stopped)
                  setMessage(
                    "Refresh your test wallet to see its latest balance.",
                  );
              });
          }
          void settled
            .current()
            .then(() => {
              if (!stopped) {
                window.dispatchEvent(new Event("docked-app-resume"));
                if (wasPaused)
                  setMessage(
                    "App Store purchase checked. Your wallet is up to date.",
                  );
              }
            })
            .catch(() => {
              if (!stopped)
                setMessage(
                  "Purchase verified. Refresh your wallet to see the latest balance.",
                );
            });
        });
        if (stopped) {
          await listener.remove();
          return;
        }
        try {
          await apple.reconcile();
        } catch {
          if (!stopped)
            setMessage(
              "An earlier purchase needs verification. Choose Check purchases to retry.",
            );
        }
      })()
        .catch(() => {
          if (!stopped) {
            setSession(null);
            setItems([]);
          }
        })
        .finally(() => {
          if (!stopped) setLoaded(true);
        });
    }
    return () => {
      stopped = true;
      active.current = false;
      void listener?.remove();
    };
  }, [member, attempt, surface]);
  if (!session || session.member !== member) {
    if (surface === "test") return null;
    return (
      <section className="panel">
        <h2>Add {creditName}</h2>
        <p role="status">
          {loaded
            ? "App Store purchases are unavailable for this account."
            : "Checking App Store availability…"}
        </p>
        {loaded && (
          <button
            onClick={() => {
              setLoaded(false);
              setAttempt((n) => n + 1);
            }}
          >
            Refresh App Store prices
          </button>
        )}
        {loaded && (
          <button disabled={busy} onClick={() => void run()}>
            Check unfinished purchases
          </button>
        )}
        {message && <p role="status">{message}</p>}
      </section>
    );
  }
  const sandbox = session.environment === "test";
  const plan =
    !sandbox && packQuote && spendable !== undefined
      ? quotedCreditTopUpPlan(
          packQuote.price,
          spendable,
          items.map((item) => item.credits),
        )
      : null;
  async function run(item?: Item) {
    if (running.current || (item && (!loaded || paused.current))) return;
    running.current = true;
    setBusy(true);
    setChecked(false);
    setMessage(
      item
        ? "Opening the App Store to confirm your purchase…"
        : "Checking your purchases…",
    );
    try {
      if (item) {
        const result = await purchaseDisplayedAppleOffer(
          apple,
          session!,
          item,
          () => {
            if (!active.current) throw Error("Your purchase session changed.");
            holdCheckout(session!, true);
          },
        );
        if (result.state === "verified" || result.state === "cancelled")
          holdCheckout(session!, false);
        if (active.current)
          setMessage(
            result.state === "verified"
              ? "Purchase verified. Check your wallet for the updated balance."
              : result.state === "cancelled"
                ? "Purchase cancelled."
                : pendingMessage,
          );
      } else {
        const result = await apple.reconcile();
        await settled.current();
        if (active.current) {
          // Ask to Buy can be pending even when StoreKit has no unfinished transaction.
          setChecked(paused.current && result.checked);
          setMessage(
            paused.current
              ? pendingMessage
              : "Available unfinished purchases checked.",
          );
        }
      }
    } catch (error) {
      if (active.current)
        setMessage(
          item && !paused.current && error instanceof Error
            ? error.message
            : "Verification is pending or unavailable. Check purchases before trying another purchase.",
        );
    } finally {
      running.current = false;
      if (active.current) setBusy(false);
    }
  }
  return (
    <section className="panel" aria-labelledby="apple-credits-title">
      <h2 id="apple-credits-title">
        {sandbox ? "Apple sandbox purchases" : `Add ${creditName}`}
      </h2>
      {sandbox && typeof session.sandboxBalance === "number" && (
        <p>
          Test wallet: {session.sandboxBalance.toLocaleString("en-AU")} credits
          available.
        </p>
      )}
      <p>
        Prices in AUD.{" "}
        {sandbox
          ? "These are test credits in an isolated wallet. Continue only when Apple identifies a sandbox purchase."
          : "The App Store confirms the price before you pay. Top-up credits are for in-app spending only."}
      </p>
      {packQuote && plan && (
        <p aria-live="polite">
          {packQuote.name} costs {packQuote.price.toLocaleString("en-AU")}{" "}
          credits before any coupon.{" "}
          {plan.amounts.length
            ? "Lowest available outlay: " +
              plan.amounts
                .map((n) => displayAudStorePrice(items.find((item) => item.credits === n)!.price))
                .join(" + ") +
              "."
            : "Your balance covers this pack."}{" "}
          {plan.remaining.toLocaleString("en-AU")} credits remain after the pack
          purchase.
        </p>
      )}
      <div className="wallet-credit-actions credit-options">
        {items.map((item) => (
          <button
            key={item.id}
            className="pack-control primary"
            disabled={busy || !loaded || needsCheck}
            onClick={() => void run(item)}
          >
            <span>
              {item.credits.toLocaleString("en-AU")}{" "}
              {sandbox ? "test credits" : creditName}
            </span>{" "}
            <strong>{displayAudStorePrice(item.price)}</strong>
            {plan?.amounts[0] === item.credits
              ? " · Suggested for your pack"
              : ""}
          </button>
        ))}
      </div>
      {!items.length && <p>No App Store products are available.</p>}
      <button disabled={busy} onClick={() => void run()}>
        Check purchases
      </button>
      {message && <p role="status">{message}</p>}
      {needsCheck && checked && (
        <div>
          <p>
            If Apple cancelled or declined the earlier purchase, you can return
            to the credit options.
          </p>
          <button
            disabled={busy}
            onClick={() => {
              holdCheckout(session, false);
              setMessage("Credit options are available again.");
            }}
          >
            Apple cancelled or declined my purchase
          </button>
        </div>
      )}
    </section>
  );
}
