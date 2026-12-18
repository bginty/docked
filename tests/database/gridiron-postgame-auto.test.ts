import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { gridironTestDb } from "../fixtures/gridiron-round-database";
import {
  runScheduledScores,
  type RoundJobs,
} from "../../src/server/gridiron-scheduled";
import { nflverseRequiredColumns } from "../../src/core/postgame-nflverse";
import { rarityPoints } from "../../src/core/card-rarity";

test("late Round 15 game file, owner overlap, protected runner and one score per player", async () => {
  const db = await gridironTestDb();
  const member = randomUUID(),
    card = randomUUID(),
    player = randomUUID();
  const first = async <T>(sql: string, values: unknown[] = []) =>
    (await db.query<{ v: T }>(sql, values)).rows[0].v;
  const delay = () =>
    db.exec(
      "update private.gridiron_refreshes set started_at=started_at-interval '6 minutes'",
    );
  const asWorker = async <T>(work: () => Promise<T>) => {
    await db.exec("set role docked_gridiron_scheduler");
    try {
      return await work();
    } finally {
      await db.exec("reset role");
    }
  };
  const jobs: RoundJobs = {
    claim: () => asWorker(() => first("select gridiron_jobs.claim() v")),
    finish: (run, data) =>
      asWorker(() =>
        first("select gridiron_jobs.finish($1,$2,$3) v", [
          run,
          data ? JSON.stringify(data.receipt) : null,
          data ? JSON.stringify(data.points) : null,
        ]),
      ),
  };
  const idle = async () => assert.equal((await jobs.claim()).state, "idle");
  try {
    await db.exec(
      "create table private.gridiron_club_kickoffs(season int,week int,club text,game_id uuid,kickoff timestamptz)",
    );
    await db.exec("set role docked_app");
    await assert.rejects(
      first("select gridiron_jobs.claim() v"),
      /permission denied/,
    );
    await assert.rejects(
      first("select private.gridiron_refresh_impl(null,2026,15,'start') v"),
      /permission denied/,
    );
    await assert.rejects(
      first("select private.owner_gridiron_refresh(2026,15,'start') v"),
      /MFA/,
    );
    await db.exec("reset role");
    await assert.rejects(
      asWorker(() => first("select * from public_gameplay.gridiron_entries")),
      /permission denied/,
    );
    await idle();
    await db.exec(
      "insert into public_gameplay.gridiron_weeks values(2026,15,now()-interval '1 day',now()-interval '1 hour',true,false)",
    );
    await db.query(
      "insert into public_gameplay.gridiron_entries(season,week,member,mode,slots,saved_at) values (2026,15,$1,'SALARY_CAP',$2,now()-interval '12 hours')",
      [
        member,
        JSON.stringify([
          { player, slot: "QB1", position: "QB", card, tenths: 13 },
        ]),
      ],
    );
    await db.query(
      "insert into commercial_billing.ownership_events(card,to_member,created_at) values ($1,$2,now()-interval '2 days')",
      [card, member],
    );
    await db.query(
      "insert into nfl_roster.current_evidence values($1,'00-0037834',true)",
      [player],
    );
    await db.exec(
      "insert into private.gridiron_club_kickoffs values(2026,15,'SF',gen_random_uuid(),null)",
    );
    await idle();
    await db.exec(
      "update public_gameplay.gridiron_weeks set locks_at=now()-interval '4 hours',published=false",
    );
    await idle();
    await db.exec("update public_gameplay.gridiron_weeks set published=true");
    await db.query("select set_config('test.owner',$1,false)", [member]);
    const ownerStart = () =>
      first<{ state: string; run: string }>(
        "select private.owner_gridiron_refresh(2026,15,'start') v",
      );
    const manual = await ownerStart();
    assert.equal(manual.state, "started");
    await assert.rejects(jobs.finish(manual.run, null));
    await idle();
    await first("select private.owner_gridiron_finish($1,null,null) v", [
      manual.run,
    ]);
    await delay();
    const interrupted = await jobs.claim();
    assert(interrupted.state === "started");
    assert.equal((await ownerStart()).state, "cooldown");
    await assert.rejects(
      jobs.finish(interrupted.run, {
        receipt: {
          total: 2,
          finals: [],
          scored: 0,
          scope: "test",
          scheduleTag: undefined,
          etag: null,
          sourceHash: null,
          awaitingStats: 0,
        },
        points: [],
      }),
      /Incomplete schedule/,
    );
    await assert.rejects(
      first("select private.owner_gridiron_finish($1,null,null) v", [
        interrupted.run,
      ]),
    );
    await delay();
    await assert.rejects(jobs.finish(interrupted.run, null), /expired/);
    await assert.rejects(
      runScheduledScores(jobs, async () => new Response(null, { status: 503 })),
      /Schedule unavailable/,
    );
    await delay();
    const schedule =
      "season,week,game_type,game_id,home_team,away_team,home_score,away_score,result\n2026,15,REG,2026_15_SF_LAC,LAC,SF,21,31,-10";
    let phase = 0;
    const source: typeof fetch = async (url, opts) => {
      const tag = new Headers(opts?.headers).get("if-none-match");
      if (String(url).includes("games.csv")) {
        if (phase === 0)
          return new Response(schedule, { headers: { etag: '"schedule"' } });
        assert.equal(tag, '"schedule"');
        return new Response(null, { status: 304 });
      }
      if (phase > 0) assert.equal(tag, '"round14"');
      if (phase === 1) return new Response(null, { status: 304 });
      const row: Record<string, string> = {
        season: "2026",
        week: phase === 0 ? "14" : "15",
        season_type: "REG",
        game_id: phase === 0 ? "2026_14_LA_SF" : "2026_15_SF_LAC",
        player_id: "00-0037834",
        position: "QB",
        team: "SF",
        opponent_team: phase === 0 ? "LA" : "LAC",
        passing_yards: "327",
        passing_tds: "3",
        passing_interceptions: "1",
        rushing_yards: "15",
        fumbles_lost_total: "1",
      };
      return new Response(
        nflverseRequiredColumns.join(",") +
          "\n" +
          nflverseRequiredColumns.map((k) => row[k] ?? "0").join(","),
        {
          headers: {
            "content-type": "text/csv",
            etag: phase === 0 ? '"round14"' : '"round15"',
          },
        },
      );
    };
    for (; phase < 2; phase++) {
      const out = await runScheduledScores(jobs, source);
      assert.deepEqual(out, { state: "saved", week: 15, awaitingStats: 1 });
      assert.equal(
        await first(
          "select count(*)::int v from public_gameplay.gridiron_points",
        ),
        0,
      );
      assert.equal(
        await first("select finalised v from public_gameplay.gridiron_weeks"),
        false,
      );
      await idle();
      await delay();
    }
    assert.deepEqual(await runScheduledScores(jobs, source), {
      state: "saved",
      week: 15,
      awaitingStats: 0,
    });
    const base = await first<number>(
      "select base_cents v from public_gameplay.gridiron_points",
    );
    assert.equal(base, 2258);
    assert.equal(rarityPoints(base, 13), 2935);
    assert.equal(
      await first(
        "select jsonb_array_length(parts) v from private.gridiron_card_lines",
      ),
      5,
    );
    assert.equal(
      await first("select finalised v from public_gameplay.gridiron_weeks"),
      true,
    );
    await delay();
    await idle();
    assert.equal(
      await first(
        "select count(*)::int v from public_gameplay.gridiron_points",
      ),
      1,
    );
    const status = await first<{ result: Record<string, unknown> }>(
      "select private.owner_gridiron_refresh(2026,15,'status') v",
    );
    assert.equal(status.result.scored, 1);
    assert.equal(status.result.awaitingStats, 0);
    assert.equal(status.result.scheduleTag, undefined);
    await db.exec(
      "update public_gameplay.gridiron_weeks set finalised=false,locks_at=now()-interval '10 days',opens_at=now()-interval '11 days'",
    );
    await idle();
  } finally {
    await db.close();
  }
});
