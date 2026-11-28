import { redirect } from "next/navigation";
import { ownerMarketPeriod } from "@/server/owner-market-period";

async function save(revision: number, form: FormData) {
  "use server";
  let result = "saved";
  try {
    const action = form.get("action");
    if (action !== "schedule" && action !== "close") throw Error("Choose a trade-period action");
    await ownerMarketPeriod({
      revision, enabled: action === "schedule",
      start: action === "schedule" ? String(form.get("start")) : null,
      end: action === "schedule" ? String(form.get("end")) : null,
    });
  } catch (error) {
    result = error && typeof error === "object" && "code" in error && error.code === "40001" ? "changed" : "failed";
  }
  redirect("/admin/marketplace?result=" + result);
}

export async function OwnerMarketPeriods({ result }: { result?: string }) {
  const period = await ownerMarketPeriod().catch(() => null);
  if (!period) return <p role="alert">Trade periods could not be loaded. Refresh to try again.</p>;
  return <section className="fantasy-panel">
    <h2>Season trade periods</h2>
    <p>During a free period, eligible members can sell or swap without a prior purchase. Swaps are free. After the last day in Sydney, swaps close and fixed-price sales continue for verified purchasers. Changing dates or closing the period expires outstanding swap offers.</p>
    {result === "saved" && <p role="status">Trade period saved.</p>}
    {result === "changed" && <p role="alert">Another Owner changed this period. Review the dates and try again.</p>}
    {result === "failed" && <p role="alert">Change unconfirmed. Check the current dates before trying again.</p>}
    <form key={period.revision} action={save.bind(null, period.revision)}>
        <fieldset>
          <legend>Card swaps</legend>
          <p>{!period.revision ? "No seasonal window set" : !period.enabled ? "Closed by Owner" :
            (period.is_open ? "Open" : "Closed") + " · Scheduled from " + period.first_day + " through " + period.last_day}</p>
          <label>First day <input type="date" name="start" defaultValue={period.first_day ?? ""} required /></label>
          <label>Last day <input type="date" name="end" defaultValue={period.last_day ?? ""} required /></label>
          <div className="actions">
            <button type="submit" name="action" value="schedule">Save open period</button>
            <button type="submit" name="action" value="close" formNoValidate>Close now</button>
          </div>
        </fieldset>
    </form>
  </section>;
}
