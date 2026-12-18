import { sportDisplayName } from "@/core/customer-sports";
import { redirect } from "next/navigation";
import { AdminShell } from "@/components/admin-shell";
import { FantasyLoadError } from "@/components/fantasy-load-error";
import { memberAccessFailure } from "@/core/member-access-recovery";
import {
  prizeWeek,
  sydneyWeekStart,
  type PrizeWeek,
} from "@/core/weekly-prize-plans";
import { adminDisplayName } from "@/server/admin-display-name";
import { requireRole } from "@/server/auth";
import { ownerWeeklyPrize } from "@/server/owner-weekly-prizes";
import { OpeningRoundPrizes } from "@/components/opening-round-prizes";
import { americanFootballPrizes } from "@/core/opening-round-prizes";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Weekly prizes",
  robots: { index: false, follow: false },
};

async function saveWeeklyPrize(
  slot: PrizeWeek,
  expected: number,
  form: FormData,
) {
  "use server";
  let status = "saved";
  try {
    await ownerWeeklyPrize(slot, {
      revision: expected,
      description: form.get("description"),
    });
  } catch (e) {
    status =
      e && typeof e === "object" && "code" in e && e.code === "40001"
        ? "changed"
        : "failed";
  }
  redirect("/admin/weekly-prizes?" + new URLSearchParams({ ...slot, status }));
}

export default async function WeeklyPrizes({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  let who;
  try {
    who = await requireRole(["owner"]);
  } catch (error) {
    const kind = memberAccessFailure(error);
    return (
      <FantasyLoadError
        authRequired={kind === "authentication"}
        mfaRequired={kind === "mfa"}
        permissionDenied={kind === "permission"}
      />
    );
  }
  const query = await searchParams;
  const selected = prizeWeek.safeParse({
    sport: query.sport ?? "afl",
    mode: query.mode ?? "SALARY_CAP",
    week: query.week ?? sydneyWeekStart(),
  });
  const [displayName, plan] = await Promise.all([
    adminDisplayName(who),
    selected.success ? ownerWeeklyPrize(selected.data).catch(() => null) : null,
  ]);
  return (
    <AdminShell role={who.role} displayName={displayName}>
      <section className="fantasy-panel">
        <h1>Weekly prizes</h1>
        <p>
          Prepare a draft for a week beginning Monday in Sydney. Only Owners can
          see saved plans. Practice rounds do not award prizes.
        </p>
        <form action="/admin/weekly-prizes" className="actions" method="get">
          <label>
            Sport{" "}
            <select name="sport" defaultValue={selected.data?.sport ?? "afl"}>
              {["afl", "nfl", "nrl"].map((s) => (
                <option key={s} value={s}>
                  {sportDisplayName(s)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Format{" "}
            <select
              name="mode"
              defaultValue={selected.data?.mode ?? "SALARY_CAP"}
            >
              <option value="SALARY_CAP">Traditional Draft</option>
              <option value="OPEN">All-Star Draft</option>
              <option value="CORE_ONLY">Core Draft (Aussie Rules or Rugby League)</option>
            </select>
          </label>
          <label>
            Week starting{" "}
            <input
              required
              type="date"
              name="week"
              defaultValue={
                typeof query.week === "string" ? query.week : sydneyWeekStart()
              }
            />
          </label>
          <button type="submit">Load week</button>
        </form>
        {selected.success && (selected.data.sport !== "nfl" ||
          (selected.data.mode === "SALARY_CAP" && selected.data.week === americanFootballPrizes.weekStarting)) &&
          <OpeningRoundPrizes sport={selected.data.sport} />}
        {!selected.success ? (
          <p role="alert">Select a supported competition and a Monday.</p>
        ) : !plan ? (
          <p role="alert">
            The prize plan could not be loaded. Check your Owner session, then
            load the week again.
          </p>
        ) : (
          <form
            key={Object.values(selected.data).join("-") + plan.revision}
            action={saveWeeklyPrize.bind(null, selected.data, plan.revision)}
          >
            <h2>
              {sportDisplayName(selected.data.sport)} ·{" "}
              {selected.data.mode === "OPEN"
                ? "All-Star Draft"
                : selected.data.mode === "CORE_ONLY" ? "Core Draft" : "Traditional Draft"}{" "}
              · {selected.data.week}
            </h2>
            <p>
              {plan.revision > 0
                ? `Owner draft · revision ${plan.revision}`
                : "No saved draft for this week"}
            </p>
            <label>
              Proposed weekly prizes{" "}
              <textarea
                required
                name="description"
                maxLength={240}
                defaultValue={plan.description}
                rows={3}
              />
            </label>
            <button type="submit">Save Owner draft</button>
            {query.status === "saved" && (
              <p role="status">Owner draft saved.</p>
            )}
            {query.status === "changed" && (
              <p role="alert">
                Another Owner saved a revision. Review the current prize before
                editing.
              </p>
            )}
            {query.status === "failed" && (
              <p role="alert">
                Unable to save. Check your session and prize description.
              </p>
            )}
          </form>
        )}
      </section>
    </AdminShell>
  );
}
