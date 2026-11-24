import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const ownerA = "00000000-0000-4000-8000-000000000001";
const ownerB = "00000000-0000-4000-8000-000000000002";
const member = "00000000-0000-4000-8000-000000000003";

test("Owner weekly prize revisions and published rankings in isolated PostgreSQL", async (t) => {
  const db = new PGlite();
  try {
    await db.exec(`create schema private; create schema auth; create schema launch_transition; create schema public_gameplay;
      create role anon; create role authenticated; create role service_role; create role docked_commercial_app; create role docked_beta_app; create role docked_app;
      create table private.roles(user_id uuid,role text);
      insert into private.roles values ('${ownerA}','owner'),('${ownerB}','owner'),('${member}','admin');
      create function auth.uid() returns uuid language sql as $$ select current_setting('test.uid')::uuid $$;
      create function auth.jwt() returns jsonb language sql as $$ select jsonb_build_object('aal',current_setting('test.aal')) $$;
      create function private.active_member_session() returns boolean language sql as $$ select current_setting('test.active')='true' $$;
      create function public_gameplay.identity() returns uuid language sql as $$ select auth.uid() $$;
      create function launch_transition.identity_allowed(uuid) returns boolean language sql as $$ select private.active_member_session() $$;
      create table public_gameplay.sports(sport text,visible boolean);
      create table public_gameplay.rounds(competition_id uuid,sport text,enabled boolean,fixture_kind text);
      create function public_gameplay.round_allowed(uuid) returns boolean language sql as $$ select $1 <> '00000000-0000-4000-8000-000000000014'::uuid $$;
      insert into public_gameplay.sports values('afl',true),('nrl',true),('nfl',true);
      insert into public_gameplay.rounds values
        ('00000000-0000-4000-8000-000000000011','afl',true,'practice'),
        ('00000000-0000-4000-8000-000000000012','afl',false,'verified'),
        ('00000000-0000-4000-8000-000000000013','afl',true,'verified'),
        ('00000000-0000-4000-8000-000000000014','afl',true,'verified');
      grant usage on schema private,public_gameplay to docked_app,authenticated;`);
    const existing = readFileSync(
      "supabase/migrations/20261117091440_public_owner_support.sql",
      "utf8",
    );
    const guard = existing.match(
      /create function private\.public_owner_actor\(\)[\s\S]*?end\$\$;/i,
    );
    assert.ok(guard);
    await db.exec(guard[0]);
    const immutable = readFileSync(
      "supabase/migrations/20261002113546_docked_platform.sql",
      "utf8",
    ).match(/create function private\.immutable\(\)[^\n]+/);
    assert.ok(immutable);
    await db.exec(immutable[0]);
    await db.exec(
      readFileSync(
        "supabase/migrations/20261124113000_owner_weekly_prize_plans.sql",
        "utf8",
      ),
    );
    await db.exec("set role docked_app");
    const login = async (id: string, aal: string, active = true) => {
      await db.query(
        "select set_config('test.uid',$1,false),set_config('test.aal',$2,false),set_config('test.active',$3,false)",
        [id, aal, String(active)],
      );
    };
    const plan = async (
      rev: number | null,
      description: string | null,
      week = "2026-11-23",
      sport = "afl",
      mode = "OPEN",
    ) =>
      (
        await db.query<{ plan: { revision: number; description: string } }>(
          "select private.owner_weekly_prize_plan($1,$2,$3,$4,$5) plan",
          [sport, mode, week, rev, description],
        )
      ).rows[0].plan;
    await t.test(
      "members, non-Owner admins, AAL1 owners and revoked sessions cannot plan",
      async () => {
        for (const [id, aal, active] of [
          [member, "aal2", true],
          [ownerA, "aal1", true],
          [ownerA, "aal2", false],
        ] as const) {
          await login(id, aal, active);
          await assert.rejects(plan(null, null), /Active Owner MFA/);
          await assert.rejects(plan(0, "three cards"), /Active Owner MFA/);
        }
      },
    );
    await t.test(
      "two owners see the same draft, conflicting edits cannot overwrite, repeat writes retain one revision",
      async () => {
        await login(ownerA, "aal2");
        assert.deepEqual(await plan(null, null), {
          revision: 0,
          description: "",
        });
        assert.deepEqual(await plan(0, "Core pack"), {
          revision: 1,
          description: "Core pack",
        });
        await login(ownerB, "aal2");
        assert.equal((await plan(null, null)).description, "Core pack");
        await assert.rejects(plan(0, "Stale edit"), /Prize changed/);
        assert.equal((await plan(1, " Core pack ")).revision, 1);
        assert.equal((await plan(1, "Three Core cards")).revision, 2);
        assert.equal(
          (await plan(null, null, "2026-11-23", "afl", "SALARY_CAP")).revision,
          0,
        );
        assert.equal((await plan(null, null, "2026-11-30")).revision, 0);
        await assert.rejects(plan(0, "x", "2026-11-24"), /Invalid prize week/);
        await assert.rejects(
          plan(0, "x", "2026-11-23", "nba"),
          /Invalid prize week/,
        );
        await assert.rejects(plan(0, "   "), /Invalid weekly prize/);
        await assert.rejects(
          db.query("select * from private.weekly_prize_plan_revisions"),
          /permission denied/,
        );
        await assert.rejects(
          db.query("delete from private.weekly_prize_plan_revisions"),
          /permission denied/,
        );
      },
    );
    await t.test(
      "rankings expose only enabled, verified, authorised rounds",
      async () => {
        await login(member, "aal1");
        const ids = async (sport: string) =>
          (
            await db.query<{ id: string }>(
              "select unnest(public_gameplay.ranked_round_ids($1))::text id",
              [sport],
            )
          ).rows.map((row) => row.id);
        assert.deepEqual(await ids("afl"), [
          "00000000-0000-4000-8000-000000000013",
        ]);
        assert.deepEqual(await ids("nfl"), []);
        await assert.rejects(ids("nba"), /Rankings unavailable/);
        await login(member, "aal1", false);
        await assert.rejects(ids("afl"), /Rankings unavailable/);
      },
    );
    await t.test(
      "audit preserves both real actor IDs, browser roles cannot call either procedure",
      async () => {
        await db.exec("reset role");
        await assert.rejects(
          db.exec(
            "update private.weekly_prize_plan_revisions set description='edited'",
          ),
          /Append-only evidence/,
        );
        await assert.rejects(
          db.exec("delete from private.weekly_prize_plan_revisions"),
          /Append-only evidence/,
        );
        assert.deepEqual(
          (
            await db.query(
              "select revision, owner_id from private.weekly_prize_plan_revisions order by revision",
            )
          ).rows,
          [
            { revision: 1, owner_id: ownerA },
            { revision: 2, owner_id: ownerB },
          ],
        );
        await db.exec("set role authenticated");
        await assert.rejects(plan(null, null), /permission denied/);
        await assert.rejects(
          db.query("select public_gameplay.ranked_round_ids('afl')"),
          /permission denied/,
        );
      },
    );
  } finally {
    await db.close();
  }
});
