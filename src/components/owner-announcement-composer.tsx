"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { AdminIcon } from "./admin-icon";

export function OwnerAnnouncementComposer() {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [published, setPublished] = useState<string>();
  const key = useRef<string | undefined>(undefined);
  const submitting = useRef(false);
  return <details className="owner-company-announcement">
    <summary className="pack-control primary"><AdminIcon name="message" />Company announcement<AdminIcon name="arrow" /></summary>
    <form onSubmit={async event => {
      event.preventDefault();
      if (submitting.current || !body.trim()) return;
      submitting.current = true;
      setBusy(true);
      setError("");
      key.current ??= crypto.randomUUID();
      try {
        const response = await fetch("/api/admin/locker-room", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "announce", key: key.current, body }) });
        if (!response.ok) {
          const data = await response.json().catch(() => null);
          throw Error(response.status === 403 ? "Check owner MFA and your Lounge guidelines acceptance." : data?.error || "Couldn’t publish. Try again.");
        }
        const result = await response.json();
        setPublished(result.id); setBody(""); key.current = undefined;
      } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t publish. Try again."); }
      finally { submitting.current = false; setBusy(false); }
    }}>
      <label>Announcement text<textarea rows={5} required disabled={busy} value={body} onChange={e => {
        setBody(e.target.value); key.current = undefined; setError(""); setPublished(undefined);
      }} /></label>
      <button className="pack-control primary" disabled={busy || !body.trim()}>{busy ? "Publishing…" : "Publish to Lounge"}</button>
      {error && <p role="alert">{error}</p>}
      {published && <p role="status">Published. <Link href={"/fantasy/social?channel=announcements&focus=" + published}>View announcement</Link></p>}
    </form>
  </details>;
}
