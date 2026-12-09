import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { gridironTestDb } from "../fixtures/gridiron-round-database";

test("verified kickoff changes apply atomically and never reopen a player after lock", async () => {
  const db = await gridironTestDb();
  try {
    const script = await readFile("scripts/operations/gridiron-apply-verified-calendar.sql", "utf8");
    const clubs = "ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LAC LAR LV MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WAS".split(" ");
    const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
    const teams = Object.fromEntries(clubs.map((club, i) => [club, {game: "fixture-" + Math.floor(i / 2), kickoff: daysFromNow(1 + Math.floor(i / 2))}]));
    // Both clubs share the exact same instant, even if the clock ticks during fixture assembly.
    for (let i = 1; i < clubs.length; i += 2) teams[clubs[i]].kickoff = teams[clubs[i-1]].kickoff;
    const calendar = {season: 2026, week: 14, observedRosterWeek: 14, teams,
      playerClubs: Object.fromEntries(Array.from({length: 320}, (_, i) => ["00-" + i, clubs[i % 32]])),
      sourceHashes: {league: "a".repeat(64), schedule: "b".repeat(64), rosters: "c".repeat(64)}};
    const apply = () => db.transaction(async tx => {
      await tx.query("select set_config('docked.reviewed_gridiron_calendar',$1,true)", [JSON.stringify(calendar)]);
      await tx.exec(script.slice(script.indexOf("do $calendar$")));
    });
    await db.exec(`create table private.audit_events(actor text,action text,subject text,details jsonb);
      insert into commercial_billing.definitions
      select gen_random_uuid(),gen_random_uuid(),'nfl','CORE',jsonb_build_object('synthetic',false,'providerId','00-'||i)
      from generate_series(0,319) i`);
    await db.query("insert into public_gameplay.gridiron_weeks(season,week,opens_at,locks_at,published) values(2026,14,now()-interval '3 days',$1,true)", [teams.ARI.kickoff]);
    await apply();
    assert.equal((await db.query<{count:number}>("select count(*)::integer count from private.gridiron_player_deadlines")).rows[0].count, 320);
    const revised = daysFromNow(5.5);
    teams.BAL.kickoff = teams.BUF.kickoff = revised;
    await apply();
    const deadline = async (club: string) => (await db.query<{kickoff:Date}>("select kickoff from private.gridiron_player_deadlines where club=$1 limit 1", [club])).rows[0].kickoff.toISOString();
    assert.equal(await deadline("BUF"), revised);
    const original = daysFromNow(-1);
    await db.query("update private.gridiron_player_deadlines set kickoff=$1 where club in ('BAL','BUF')", [original]);
    await assert.rejects(apply(), /crosses a player lock/);
    assert.equal(await deadline("BUF"), original);
    assert.equal((await db.query<{count:number}>("select count(*)::integer count from private.audit_events")).rows[0].count, 2);
    calendar.sourceHashes.league = "";
    await assert.rejects(apply(), /Verified calendar evidence/);
  } finally {
    await db.close();
  }
});
