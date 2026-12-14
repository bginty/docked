"use client";
import { productName } from "../brand/customer-brand";
import { useEffect, useState } from "react";
export function OwnerViewSwitch({ customer = false }: { customer?: boolean }) {
  return (
    <form
      method="post"
      action={"/api/owner-view?mode=" + (customer ? "owner" : "customer")}
    >
      <button className="pack-control primary" type="submit">
        {customer ? "Full staff dashboard" : "View as Customer"}
      </button>
    </form>
  );
}
export function CustomerViewBanner() {
  return (
    <aside className="actions" aria-label="Owner navigation">
      <strong>Customer View — Your Own Account</strong>
      <form method="post" action="/api/owner-view?mode=quick">
        <button className="pack-control primary" type="submit">Quick owner dashboard</button>
      </form>
      <OwnerViewSwitch customer />
    </aside>
  );
}
export function LogoutControls({
  allDevices = false,
}: {
  allDevices?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);
  async function logout(global: boolean) {
    if (
      busy ||
      (global &&
        !window.confirm(
          `Log out of ${productName} on every device, including this one?`,
        ))
    )
      return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "logout",
          scope: global ? "global" : "local",
          app: true,
        }),
      });
      if (!response.ok || (await response.json()).ok !== true) throw Error();
      window.location.replace("/app/login");
    } catch {
      setError("Logout could not be confirmed. Please try again.");
      setBusy(false);
    }
  }
  return (
    <div className="actions">
      <button
        className="pack-control primary"
        disabled={busy}
        onClick={() => void logout(false)}
      >
        Log out
      </button>
      {allDevices && (
        <button
          className="pack-control primary"
          disabled={busy}
          onClick={() => void logout(true)}
        >
          Log out all devices
        </button>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
