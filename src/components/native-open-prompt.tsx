"use client";
import { productName } from "../brand/customer-brand";
import { useRef, useState } from "react";
import { FantasySheet } from "./fantasy-sheet";
import { newOpenId } from "./count-native-open";

export function NativeOpenPrompt({
  member,
  onDone,
}: {
  member: string;
  onDone: () => void;
}) {
  const sending = useRef(false);
  const openId = useRef<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function answer(enabled: boolean) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setFailed(false);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10000);
    try {
      const payload = enabled
        ? { member, enabled, openId: (openId.current ??= newOpenId()) }
        : { member, enabled };
      const result = await fetch("/api/analytics/native-opens", {
        method: "PUT",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (result.ok || result.status === 401 || result.status === 409) onDone();
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      window.clearTimeout(timer);
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <FantasySheet
      title="Share anonymous app-open counts?"
      dismissOnBackdrop={false}
      onClose={() => {
        if (failed || sending.current) onDone();
        else void answer(false);
      }}
    >
      <p>
        Help {productName} see how often members open the app. The count records the
        day without your name or device ID.
      </p>
      <p>
        You can change your choice in Account settings under App usage sharing.
      </p>
      <div className="actions" aria-busy={busy}>
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => void answer(false)}
        >
          No thanks
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => void answer(true)}
        >
          Allow
        </button>
      </div>
      {failed && (
        <p role="alert">
          Couldn’t confirm your choice. Try again or close to continue.
        </p>
      )}
    </FantasySheet>
  );
}
