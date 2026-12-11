import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gridironTestDb } from "../fixtures/gridiron-round-database";
import type { GridironBoard } from "../../src/core/gridiron-rounds";

test("competition boards use the visible username, protect blocked and private members, and retain scores", async () => {
  const db = await gridironTestDb();
  const original = await readFile("supabase/migrations/20261102010001_public_customer_gameplay.sql","utf8");
  const social = await readFile("supabase/migrations/20261003002709_phase3_social_core.sql","utf8");
  const viewer = randomUUID(), entrant = randomUUID(), player = randomUUID(), cid = randomUUID();
  try {
    await db.exec(`create table private.social_profiles(id uuid primary key, user_id uuid unique, handle text, status text, visibility text, is_official boolean default false);
      create table private.social_blocks(actor_id uuid,target_id uuid);
      create table beta_fantasy.competitions(id uuid primary key,sport text,season int,round int,locks_at timestamptz,rules jsonb);
      create table public_gameplay.rounds(competition_id uuid,sport text,fixture_kind text,source_reference text,fixtures jsonb);
      create table beta_fantasy.round_drafts(user_id uuid,competition_id uuid);
      create table beta_fantasy.entries(user_id uuid,competition_id uuid,lineup_revision int,snapshot jsonb,updated_at timestamptz);
      create function public_gameplay.round_allowed(uuid) returns boolean language sql as $$select true$$;
      create function sports_feed.lineup_inventory(uuid,uuid) returns jsonb language sql as $$select '[]'::jsonb$$;
      create table public_gameplay.policy(id boolean,valid_until timestamptz);
      create table beta_fantasy.members(user_id uuid primary key,expires_at timestamptz);
      create function sports_feed.seven_command(text,jsonb,uuid) returns jsonb language sql as $$select '{"admitted":true}'::jsonb$$;`);
    await db.exec(social.match(/create function private\.social_profile_visible\([\s\S]*?\$\$;/)![0]);
    await db.exec(original.slice(original.indexOf("create or replace function public_gameplay.read_state("),original.indexOf("-- The existing permanent-name")));
    await db.exec(await readFile("supabase/migrations/20261211055414_gridiron_leaderboard_usernames.sql","utf8"));
    await db.query("select set_config('test.member',$1,false)", [viewer]);
    await db.query("insert into private.social_profiles(id,user_id,handle,status,visibility) values($1,$1,'alpha','active','members'),($2,$2,'beta','active','members')",[viewer,entrant]);
    await db.query("insert into beta_fantasy.team_names values($1,'Obsolete label')",[entrant]);
    await db.exec("insert into public_gameplay.gridiron_weeks values(2026,13,now()-interval '2 days',now()-interval '1 day',true,false)");
    const picks = JSON.stringify([{slot:"QB1",player,card:randomUUID(),tenths:10}]);
    await db.query("insert into public_gameplay.gridiron_entries(season,week,member,mode,slots,saved_at) values(2026,13,$1,'OPEN',$3,now()),(2026,13,$2,'OPEN',$3,now())",[viewer,entrant,picks]);
    await db.query("insert into public_gameplay.gridiron_points values(2026,13,$1,1078,'test',now())",[player]);
    const board = async () => (await db.query<{b:GridironBoard}>("select public_gameplay.gridiron_board(2026,13,'OPEN') b")).rows[0].b;
    const b = await board();
    for (const rows of [b.roundRows,b.seasonRows]) {
      assert.deepEqual(rows?.map(r=>r.name).sort(),["@alpha","@beta"]);
      assert.ok(rows?.every(r=>r.points === 1078 && r.rank === 1));
    }
    await db.exec("insert into public_gameplay.sports values ('afl',true,true),('nrl',true,true)");
    await db.query("insert into beta_fantasy.competitions values($1,'nrl',2027,1,now()-interval '1 day','{}')",[cid]);
    await db.query("insert into public_gameplay.rounds values($1,'nrl','practice','test','[]')",[cid]);
    await db.query("insert into beta_fantasy.entries values($1,$3,1,'[]',now()),($2,$3,1,'[]',now())",[viewer,entrant,cid]);
    const publicState = async () => (await db.query<{s:{team_name:string;entries:{username:string|null}[]}}>("select public_gameplay.read_state('nrl') s")).rows[0].s;
    assert.deepEqual((await publicState()).entries.map(e=>e.username).sort(),["alpha","beta"]);
    assert.equal((await publicState()).team_name,"alpha");
    const cmd = (sport:string) => db.query("select public_gameplay.command($1,'seven_draft',$2,$3)",[sport,JSON.stringify({competition_id:cid}),randomUUID()]);
    await cmd("nrl");
    await assert.rejects(cmd("afl"),/unavailable/);
    await db.query("insert into private.social_blocks values($1,$2)",[entrant,viewer]);
    assert.deepEqual((await board()).roundRows?.map(r=>r.name).sort(),["@alpha","Docked member"]);
    assert.ok((await publicState()).entries.some(e=>e.username === null));
    await db.exec("delete from private.social_blocks; update private.social_profiles set visibility='private' where handle='beta'");
    assert.equal((await board()).seasonRows?.some(r=>r.name === "@beta"),false);
    await db.query("select set_config('test.member','',false)");
    await assert.rejects(board(),/unavailable/);
  } finally { await db.close(); }
});
