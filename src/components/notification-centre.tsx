"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  CommunityNotifications,
  NotificationPreferences,
} from "@/core/community-social";
import { communityAction } from "./social-interactions";
import { AppIcon } from "./app-icon";
import { LocalTimestamp } from "./local-timestamp";
import { WebPushSettings } from "./web-push-settings";
import { saleNotice } from "@/core/sale-notice";
const preferences: [keyof NotificationPreferences, string][] = [
  ["followedMembers", "Followed member posts"],
  ["social", "Comments, replies, trade messages, reactions and followers"],
  ["inApp", "Receive optional in-app notifications"],
];
export function NotificationCentre({ data }: { data: CommunityNotifications }) {
  const router = useRouter(),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const settings = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function openSettingsLink() {
      if (window.location.hash === "#preferences" && settings.current) settings.current.open = true;
    }
    openSettingsLink();
    window.addEventListener("hashchange", openSettingsLink);
    return () => window.removeEventListener("hashchange", openSettingsLink);
  }, [data.status]);
  async function mark(id?: string) {
    setBusy(true);
    try {
      await communityAction({ action: "read", id }, "/api/notifications");
      setMessage(
        id ? "Notification marked read." : "Notifications marked read.",
      );
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Read status not confirmed.");
    } finally {
      setBusy(false);
    }
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      action: "preferences",
      officialEdges: false,
      researchUpdates: false,
      lineupUpdates: false,
      teamUpdates: false,
      leaderboard: false,
      competitions: false,
      dealsMarketing: false,
      email: false,
      push: false,
    };
    for (const [key] of preferences) body[key] = d.get(key) === "on";
    setBusy(true);
    try {
      await communityAction(body, "/api/notifications");
      setMessage(
        "In-app preferences saved. Device push settings are managed separately.",
      );
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Preferences not confirmed.");
    } finally {
      setBusy(false);
    }
  }
  if (data.status !== "ready")
    return (
      <section className="app-empty" role="alert">
        <h2>Notifications unavailable</h2>
        <p>{data.message || "Notifications couldn’t load."}</p>
        <button className="button ghost" onClick={() => router.refresh()}>
          Retry notifications
        </button>
      </section>
    );
  const groups = [...new Set(data.items.map((item) => item.groupKey))];
  return (
    <div className="docked-inbox">
      <div className="inbox-summary">
        <p>{data.unread === 0 ? "All caught up" : `${data.unread} unread`}</p>
        {data.unread > 0 && (
          <button type="button" className="inbox-action" disabled={busy} onClick={() => mark()}>
            Mark all as read
          </button>
        )}
      </div>
      {message && <p role="status" className="inbox-feedback">{message}</p>}
      <details className="inbox-settings" id="preferences" ref={settings}>
        <summary><AppIcon name="settings" size={19} /> Notification settings</summary>
        <div className="inbox-settings-body">
          <form method="post" onSubmit={save}>
            <fieldset disabled={busy}>
              <legend>In-app alerts</legend>
              {preferences.map(([key, label]) => (
                <label className="inbox-option" key={key}>
                  <span>{label}</span>
                  <input name={key} type="checkbox" defaultChecked={data.preferences?.[key] ?? false} />
                </label>
              ))}
            </fieldset>
            <p>Essential account notices always appear in your inbox. Email alerts are unavailable.</p>
            <button className="inbox-save" disabled={busy}>Save notification preferences</button>
          </form>
          <WebPushSettings />
        </div>
      </details>
      {groups.map((group) => (
        <section key={group} className="inbox-group">
          <h2>{group === "market-sales" ? "Card sales" : group.replace(/[_-]/g, " ")}</h2>
          <ul className="inbox-items">
            {data.items.filter((n) => n.groupKey === group).map((n) => (
              <li key={n.id} className="inbox-item" data-unread={!n.readAt}>
                <Link href={n.href} className="inbox-destination">
                  <span className="inbox-item-title">{n.sale ? "Card sold" : n.title}</span>
                  <span aria-hidden="true" className="inbox-chevron">›</span>
                </Link>
                {n.sale && (
                  <div className="inbox-sale">
                    <p>{saleNotice(n.sale).body}</p>
                    <p>{saleNotice(n.sale).detail}</p>
                  </div>
                )}
                <div className="inbox-item-footer">
                  <div className="inbox-metadata">
                    <span className="inbox-read-state">{n.readAt ? "Read" : "Unread"}</span>
                    <LocalTimestamp value={n.createdAt} />
                  </div>
                  {!n.readAt && (
                    <button type="button" className="inbox-action" disabled={busy} onClick={() => mark(n.id)}>
                      Mark as read
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!data.items.length && (
        <div className="inbox-empty"><AppIcon name="bell" size={24} /><p>No notifications yet. Choose your alerts in Notification preferences.</p></div>
      )}
    </div>
  );
}
