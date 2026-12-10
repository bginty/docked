import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gridironTestDb } from "../fixtures/gridiron-round-database";

const member = "10000000-0000-4000-8000-000000000001";
const quarterbacks = [
  "20000000-0000-4000-8000-000000000001",
  "20000000-0000-4000-8000-000000000002",
];
const receiver = "20000000-0000-4000-8000-000000000003";
const migration = "supabase/migrations/20261211003000_gridiron_team_carry.sql";
const publication = "scripts/operations/gridiron-2026-publish-final-rounds.sql";

async function setup() {
  const db = await gridironTestDb();
  await db.exec(`
    alter table commercial_billing.cards add column slot integer;
    create schema auth;
    create table auth.users(id uuid primary key,email_confirmed_at timestamptz,is_anonymous bool,banned_until timestamptz);
    create table public.profiles(id uuid primary key,country text,state text,age_attested bool,disabled_at timestamptz,accepted_version text);
    create table public_gameplay.policy(id bool,enabled bool,valid_until timestamptz,authority text,terms_version text,privacy_version text);
    create table private.region_policies(id int,country text,state text,effective_from timestamptz,effective_to timestamptz,
      approved bool,minimum_age int,preview_community_only bool,review_at timestamptz);
    create table private.consent_events(id int,user_id uuid,purpose text,version text,granted bool,created_at timestamptz);
    create function private.public_phone_verified(uuid) returns bool language sql as $$select $1 is not null$$;
    insert into auth.users values('${member}',now(),false,null);
    insert into public.profiles values('${member}','AU','NSW',true,null,'terms');
    insert into public_gameplay.policy values(true,true,now()+interval '1 year','Approved test policy','terms','privacy');
    insert into private.region_policies values(1,'AU','NSW',now()-interval '1 day',now()+interval '1 year',true,18,false,now()+interval '1 year');
    insert into private.consent_events values(1,'${member}','privacy','privacy',true,now());
  `);
  await db.exec(await readFile(migration, "utf8"));
  await db.exec(await readFile("supabase/migrations/20261211003001_gridiron_carry_lineup_slot.sql", "utf8"));
  for (const card of [...quarterbacks, receiver]) {
    const position = card === receiver ? "WR" : "QB";
    await db.query(
      "insert into commercial_billing.definitions values($1,$1,'nfl','RARE',$2)",
      [
        card,
        JSON.stringify({ name: "Test " + position, position, team: "SEA" }),
      ],
    );
    await db.query("insert into commercial_billing.packs values($1,now())", [
      card,
    ]);
    await db.query(
      "insert into commercial_billing.cards values($1,$2,false,1,$1,$1)",
      [card, member],
    );
    await db.query(
      "insert into commercial_billing.ownership_events(card,to_member,created_at) values($1,$2,now()-interval '2 weeks')",
      [card, member],
    );
  }
  return db;
}

test("offline round entry earns points without a Play visit and respects edits, eligibility and lockout", async () => {
  const db = await setup();
  try {
    await db.exec(
      "insert into public_gameplay.gridiron_weeks(season,week,opens_at,locks_at,published) select 2026,w,now()-interval '10 days',now()+w*interval '1 day',true from generate_series(13,18) w",
    );
    await db.query("select set_config('test.member',$1,false)", [member]);
    const save = (
      week: number,
      revision: number,
      cards: string[],
      mode = "OPEN",
    ) =>
      db.query(
        "select public_gameplay.gridiron_team(2026,$1,$2,$3,$4::jsonb)",
        [
          week,
          mode,
          revision,
          JSON.stringify(
            cards.map((card) => ({
              slot: card === receiver ? "WR1" : "QB1",
              card,
            })),
          ),
        ],
      );
    const team = async (week: number, mode = "OPEN") =>
      (
        await db.query<{ cards: string[]; carry_revision: number }>(
          "select array(select p->>'card' from jsonb_array_elements(slots) p) cards,carry_revision from public_gameplay.gridiron_entries where season=2026 and week=$1 and member=$2 and mode=$3",
          [week, member, mode],
        )
      ).rows[0];
    await save(14, 0, [quarterbacks[0]]);
    await save(14, 0, [receiver], "SALARY_CAP");
    await db.query("select set_config('test.member','',false)");
    for (const week of [15, 16, 17, 18])
      await db.query(
        "update public_gameplay.gridiron_weeks set carry_teams=true where week=$1",
        [week],
      );
    for (const w of [15, 16, 17, 18]) {
      assert.deepEqual((await team(w)).cards, [quarterbacks[0]]);
      assert.deepEqual((await team(w, "SALARY_CAP")).cards, [receiver]);
    }
    await db.query("select set_config('test.member',$1,false)", [member]);
    await save(14, 1, [quarterbacks[1]]);
    assert.deepEqual((await team(18)).cards, [quarterbacks[1]]);
    await save(16, 2, [quarterbacks[0]]);
    await save(14, 3, []);
    assert.deepEqual((await team(15)).cards, []);
    assert.equal((await team(16)).carry_revision, 0);
    assert.deepEqual((await team(18)).cards, [quarterbacks[0]]);
    await save(17, 4, []);
    await save(16, 5, [quarterbacks[1]]);
    assert.deepEqual((await team(17)).cards, []);
    assert.deepEqual((await team(18)).cards, []);
    await db.exec(
      "update public_gameplay.gridiron_weeks set locks_at=now()-interval '1 hour' where week=15",
    );
    await db.query(
      "insert into public_gameplay.gridiron_points values(2026,15,$1,1000,'synthetic',now())",
      [receiver],
    );
    const board = (
      await db.query<{ value: { roundRows: { points: number }[] } }>(
        "select public_gameplay.gridiron_board(2026,15,'SALARY_CAP') value",
      )
    ).rows[0].value;
    assert.equal(board.roundRows[0].points, 1100);
    await save(14, 1, [], "SALARY_CAP");
    assert.deepEqual((await team(15, "SALARY_CAP")).cards, [receiver]);
    const grant = await db.query<{ available: boolean }>(
      "select has_function_privilege('authenticated','private.gridiron_carry_next(public_gameplay.gridiron_entries,integer)','EXECUTE') available",
    );
    assert.equal(grant.rows[0].available, false);
  } finally {
    await db.close();
  }
});

test("new round skips sold, listed and restricted entries and does not backdate a past round", async () => {
  const db = await setup();
  try {
    await db.exec(
      "insert into public_gameplay.gridiron_weeks(season,week,opens_at,locks_at,published) select 2026,w,now()-interval '2 days',now()+interval '1 day',true from generate_series(14,18) w",
    );
    await db.query("select set_config('test.member',$1,false)", [member]);
    await db.query(
      "select public_gameplay.gridiron_team(2026,14,'OPEN',0,$1)",
      [
        JSON.stringify([
          { card: quarterbacks[0], slot: "QB1" },
          { card: receiver, slot: "WR1" },
        ]),
      ],
    );
    await db.query(
      "insert into commercial_billing.listings values($1,'OPEN')",
      [quarterbacks[0]],
    );
    await db.exec(
      "update public_gameplay.gridiron_weeks set carry_teams=true where week=15",
    );
    const entries = () =>
      db.query<{ week: number; slots: { card: string }[] }>(
        "select week,slots from public_gameplay.gridiron_entries order by week",
      );
    assert.deepEqual(
      (await entries()).rows[1].slots.map((x) => x.card),
      [receiver],
    );
    await db.query(
      "update commercial_billing.cards set owner_id=gen_random_uuid() where id=$1",
      [receiver],
    );
    await db.exec(
      "update public_gameplay.gridiron_weeks set carry_teams=true where week=16",
    );
    assert.equal((await entries()).rows.length, 2);
    await db.query(
      "update commercial_billing.cards set owner_id=$1 where id=$2",
      [member, receiver],
    );
    await db.exec(
      "update public_gameplay.gridiron_weeks set carry_teams=false where week=16; update public.profiles set disabled_at=now(); update public_gameplay.gridiron_weeks set carry_teams=true where week=16",
    );
    assert.equal((await entries()).rows.length, 2);
    await db.exec(
      "update public.profiles set disabled_at=null; update public_gameplay.gridiron_weeks set carry_teams=false,locks_at=now()-interval '1 minute' where week=16; update public_gameplay.gridiron_weeks set carry_teams=true where week=16",
    );
    assert.equal((await entries()).rows.length, 2);
  } finally {
    await db.close();
  }
});

test("the publication refuses schedule drift and uses the Saturday Week 18 opening window", async () => {
  const db = await setup();
  try {
    const sql = await readFile(publication, "utf8");
    // This fixture may run after the 2026 season. A schedule mismatch must still fail closed.
    await db.exec(
      "insert into public_gameplay.gridiron_weeks(season,week,opens_at,locks_at) values(2026,16,'2026-12-18','2026-12-26')",
    );
    await assert.rejects(db.exec(sql), /Review changed Round 16/);
    await db.exec("rollback");
    assert.equal(
      (
        await db.query<{ published: boolean }>(
          "select published from public_gameplay.gridiron_weeks where week=16",
        )
      ).rows[0].published,
      false,
    );
    await db.exec(`update public_gameplay.gridiron_weeks set locks_at='2026-12-25 01:15Z' where week=16;
      insert into public_gameplay.gridiron_weeks(season,week,opens_at,locks_at) values
      (2026,17,'2026-12-25 01:15Z','2027-01-01 01:15Z'),(2026,18,'2027-01-01 01:15Z','2027-01-10 18:00Z')`);
    const future = (await db.query<{can_publish:boolean}>("select now()<'2026-12-25 01:15Z'::timestamptz can_publish")).rows[0].can_publish;
    if (future) {
      await db.exec(sql);
      await db.exec(sql);
      const calendar = await db.query<{week:number;published:boolean;carry_teams:boolean;correct_lock:boolean}>(
        "select week,published,carry_teams,week<>18 or locks_at='2027-01-09 18:00Z'::timestamptz correct_lock from public_gameplay.gridiron_weeks order by week");
      assert.deepEqual(calendar.rows.map(row=>row.week),[16,17,18]);
      assert.ok(calendar.rows.every(row=>row.published && row.carry_teams && row.correct_lock));
    } else {
      await assert.rejects(db.exec(sql), /Cannot publish past Round/);
      await db.exec("rollback");
    }
  } finally {
    await db.close();
  }
});
