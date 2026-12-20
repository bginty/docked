import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gridironTestDb } from "../fixtures/gridiron-round-database";
test("live snapshots replace totals, retain final guards and reconcile before closing", async () => {
  const db = await gridironTestDb();
  const player = randomUUID(),
    member = randomUUID(),
    card = randomUUID(),
    game = randomUUID();
  const first = async <T>(sql: string, args: unknown[] = []) =>
    (await db.query<{ v: T }>(sql, args)).rows[0].v;
  try {
    await db.exec(
      "create table private.gridiron_club_kickoffs(season int,week int,club text,game_id uuid,kickoff timestamptz)",
    );
    await db.exec(
      await readFile(
        "supabase/migrations/20261220052900_gridiron_live_snapshots.sql",
        "utf8",
      ),
    );
    await db.exec(await readFile("supabase/migrations/20261220065500_gridiron_cron_jitter.sql", "utf8"));
    await db.exec(
      "insert into public_gameplay.gridiron_weeks values(2026,15,now()-interval '1 day',now()-interval '20 minutes',true,false)",
    );
    await db.query(
      "insert into public_gameplay.gridiron_entries(season,week,member,mode,slots,saved_at) values(2026,15,$1,'SALARY_CAP',$2,now()-interval '1 day')",
      [
        member,
        JSON.stringify([
          { player, slot: "QB1", position: "QB", card, tenths: 10 },
        ]),
      ],
    );
    await db.query(
      "insert into nfl_roster.current_evidence values($1,'00-0034857',true)",
      [player],
    );
    await db.query(
      "insert into commercial_billing.ownership_events(card,to_member,created_at) values($1,$2,now()-interval '2 days')",
      [card, member],
    );
    await db.query(
      "insert into private.gridiron_club_kickoffs values(2026,15,'CHI',$1,now()-interval '20 minutes'),(2026,15,'BUF',$1,now()-interval '20 minutes')",
      [game],
    );
    const claim = async () => {
      await db.exec(
        "update private.gridiron_refreshes set started_at=started_at-interval '6 minutes'",
      );
      return first<{ state: string; run: string }>(
        "select gridiron_jobs.claim() v",
      );
    };
    const report = (final: boolean, verified: boolean) => ({
      total: 1,
      finals: final ? ["2026_15_CHI_BUF"] : [],
      liveGames: final ? [] : ["2026_15_CHI_BUF"],
      awaitingStats: 0,
      awaitingReconciliation: final && !verified ? 1 : 0,
      verifiedPlayers: verified ? [player] : [],
      sourceHash: "a".repeat(64),
      scored: 1,
    });
    const points = (yards: number) => [
      {
        player,
        game: "2026_15_CHI_BUF",
        base: yards * 4,
        parts: [
          {
            statistic: "passing_yards",
            quantity: yards,
            centipoints: yards * 4,
          },
        ],
      },
    ];
    const save = async (final: boolean, verified: boolean, yards: number) => {
      const run = await claim();
      assert.equal(run.state, "started");
      await first("select gridiron_jobs.finish($1,$2,$3) v", [
        run.run,
        JSON.stringify(report(final, verified)),
        JSON.stringify(points(yards)),
      ]);
    };
    await save(false, false, 100); // Claim starts during first quarter, not two hours later.
    await save(false, false, 200); // Half time replaces the snapshot, never adds it.
    // A successful scheduled tick may arrive slightly early; manual refreshes
    // and a still-running lease must not gain this exception.
    await db.exec("update private.gridiron_refreshes set started_at=now()-interval '4 minutes 45 seconds' where id=(select id from private.gridiron_refreshes order by started_at desc limit 1)");
    assert.equal((await first<{state:string}>("select private.gridiron_refresh_impl($1,2026,15,'start') v", [member])).state, "cooldown");
    const jittered = await first<{state:string;run:string}>("select gridiron_jobs.claim() v");
    assert.equal(jittered.state, "started");
    await db.exec("update private.gridiron_refreshes set started_at=now()-interval '4 minutes 45 seconds' where state='running'");
    assert.equal((await first<{state:string}>("select gridiron_jobs.claim() v")).state, "cooldown");
    await first("select gridiron_jobs.finish($1,null,null) v", [jittered.run]);
    assert.equal(
      await first("select base_cents v from public_gameplay.gridiron_points"),
      800,
    );
    await save(true, false, 250);
    assert.equal(
      await first("select finalised v from public_gameplay.gridiron_weeks"),
      false,
    );
    const stale = await claim();
    await assert.rejects(
      first("select gridiron_jobs.finish($1,$2,$3) v", [
        stale.run,
        JSON.stringify(report(false, false)),
        JSON.stringify(points(100)),
      ]),
      /regressed/,
    );
    await first("select gridiron_jobs.finish($1,null,null) v", [stale.run]);
    await save(true, true, 255); // Later corrected canonical statistics.
    assert.equal(
      await first("select base_cents v from public_gameplay.gridiron_points"),
      1020,
    );
    assert.equal(
      await first("select finalised v from public_gameplay.gridiron_weeks"),
      true,
    );
    assert.equal((await claim()).state, "idle");
    await db.exec("set role docked_app");
    await assert.rejects(
      first("select gridiron_jobs.claim() v"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});
