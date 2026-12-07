"use client";
import { useState } from "react";
type Case = {
  id: string;
  reason: string;
  target: string;
  created: string;
  member: string;
  body: string;
  message: string;
};
type Event = {
  id: string;
  report_id: string;
  actor: string;
  decision: string;
  reason: string;
  created_at: string;
};
export function LockerRoomModeration({
  reports,
  history,
}: {
  reports: Case[];
  history: Event[];
}) {
  const [selected, select] = useState(""),
    [action, setAction] = useState("dismiss"),
    [reason, setReason] = useState(""),
    [minutes, duration] = useState(60),
    [busy, pending] = useState(false),
    [error, fail] = useState("");
  const [request, setRequest] = useState(() => crypto.randomUUID());
  const [notice,setNotice]=useState("");
  const [giveaway, setGiveaway] = useState(false);
  function changed() {
    setRequest(crypto.randomUUID());
    fail("");
  }
  return (
    <section>
      <h1>Lounge moderation</h1>
      <details><summary>Community announcement</summary><form onSubmit={async e=>{
        e.preventDefault();if(busy)return;pending(true);
        try{
          const r=await fetch("/api/admin/locker-room",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"announce",key:request,body:notice,giveaway})});
          if(!r.ok)throw Error("Announcement unavailable. Check Owner MFA and Lounge consent.");
          const result = await r.json();
          setNotice("");setGiveaway(false);changed();
          fail(giveaway
            ? `Published in the Main Lounge. Giveaway alerts queued for ${result.devices} ${result.devices === 1 ? "device" : "devices"}.`
            : `Published in Company announcements. Added to ${result.members} member inboxes. Phone or browser alerts queued for ${result.devices} devices.`);
        }catch(e){fail(e instanceof Error?e.message:"Unable to publish.")}finally{pending(false)}
      }}><label>{giveaway ? "Giveaway in the Main Lounge" : "Company announcement"} <textarea required disabled={busy} maxLength={giveaway ? 500 : undefined} value={notice} onChange={e=>{setNotice(e.target.value);changed()}}/></label>
        <label><input type="checkbox" checked={giveaway} disabled={busy}
          onChange={e=>{setGiveaway(e.target.checked);changed()}} /> Send a giveaway alert to members who opted in</label>
        {!giveaway && <p>Company updates go to eligible members’ inboxes. Devices with announcement alerts enabled also receive a push. Select the giveaway option for promotional offers.</p>}
        <button disabled={busy || !notice.trim()}>{giveaway ? "Publish and send giveaway alert" : "Publish company announcement"}</button>
      </form></details>
      {error && <p role="status">{error}</p>}
      {!reports.length && <p>No open reports.</p>}
      {reports.map((c) => (
        <article key={c.id}>
          <h2>{c.member}</h2>
          <p>
            {c.reason} · Reported {c.target}
          </p>
          <blockquote>{c.body}</blockquote>
          <button
            onClick={() => {
              select(c.id);
              setAction("dismiss");
              changed();
            }}
          >
            Review
          </button>
        </article>
      ))}
      {selected && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            pending(true);
            try {
              const res = await fetch("/api/admin/locker-room", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  report: selected,
                  key: request,
                  action,
                  reason,
                  minutes: action === "mute" ? minutes : null,
                }),
              });
              if (!res.ok)
                throw Error(
                  "Decision could not be recorded. Check your session and report.",
                );
              location.reload();
            } catch (e) {
              fail(e instanceof Error ? e.message : "Try again.");
              pending(false);
            }
          }}
        >
          <label>
            Decision{" "}
            <select
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                changed();
              }}
            >
              {[
                "dismiss",
                "warn",
                "remove",
                "mute",
                "suspend",
                "ban",
                "restore",
              ].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          {action === "mute" && (
            <label>
              Minutes{" "}
              <input
                type="number"
                min={1}
                max={43200}
                value={minutes}
                onChange={(e) => {
                  duration(Number(e.target.value));
                  changed();
                }}
              />
            </label>
          )}
          <label>
            Reason{" "}
            <textarea
              required
              minLength={12}
              maxLength={500}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                changed();
              }}
            />
          </label>
          <button disabled={busy}>Record decision</button>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
      <h2>Moderation history</h2>
      {history.map((e) => (
        <p key={e.id}>
          {e.created_at} · {e.decision} · {e.reason}{" "}
          <button
            onClick={() => {
              select(e.report_id);
              setAction("restore");
              changed();
            }}
          >
            Review restriction
          </button>
        </p>
      ))}
    </section>
  );
}
