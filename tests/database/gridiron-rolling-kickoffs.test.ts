import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gridironTestDb } from "../fixtures/gridiron-round-database";

test("future fields carry seven slots, and started players alone lock for an entered NFL team", async () => {
  const db=await gridironTestDb();
  const query=async (sql:string,args:unknown[]=[]) => (await db.query<Record<string,any>>(sql,args)).rows;
  try {
    // Existing carry triggers are installed by the independently tested carry migrations.
    await db.exec(`create schema auth;
      create table auth.users(id uuid,email_confirmed_at timestamptz,is_anonymous bool,banned_until timestamptz);
      create table public.profiles(id uuid,country text,state text,age_attested bool,disabled_at timestamptz,accepted_version text);
      create table public_gameplay.policy(id bool,enabled bool,valid_until timestamptz,authority text,terms_version text,privacy_version text);
      create table private.region_policies(id int,country text,state text,effective_from timestamptz,effective_to timestamptz,approved bool,minimum_age int,preview_community_only bool,review_at timestamptz);
      create table private.consent_events(id int,user_id uuid,purpose text,version text,granted bool,created_at timestamptz);
      create function private.public_phone_verified(uuid) returns bool language sql as $$select true$$;
      alter table commercial_billing.cards add column slot int;
      insert into public_gameplay.policy values(true,true,'infinity','Synthetic test authorization','terms','privacy');
      insert into private.region_policies values(1,'AU','NSW','-infinity','infinity',true,18,false,'infinity');`);
    for (const name of ["20261211003000_gridiron_team_carry.sql","20261211003001_gridiron_carry_lineup_slot.sql","20261211080000_gridiron_rolling_kickoffs.sql"])
      await db.exec(await readFile("supabase/migrations/"+name,"utf8"));
    const u=randomUUID(), lateUser=randomUUID();
    await query("insert into auth.users values($1,now(),false,null)",[u]);
    await query("insert into public.profiles values($1,'AU','NSW',true,null,'terms')",[u]);
    await query("insert into private.consent_events values(1,$1,'privacy','privacy',true,now())",[u]);
    await query("select set_config('test.member',$1,false)",[u]);
    await db.exec("insert into public_gameplay.gridiron_weeks(season,week,opens_at,locks_at,published,finalised,carry_teams,rolling_lock) select 2026,w,now()+(w-15)*interval '1 day',now()+(w-14)*interval '1 day',true,false,true,true from generate_series(15,18) w");
    const early=randomUUID(), later=randomUUID(), swap=randomUUID(), started=randomUUID();
    for(const [id,pos,club] of [[early,"QB","EAR"],[later,"WR","LATE"],[swap,"WR","LATE"],[started,"WR","EAR"]]){
      await query("insert into commercial_billing.cards(id,owner_id,locked,serial,definition,pack) values($1,$2,false,1,$1,$1)",[id,u]);
      await query("insert into commercial_billing.packs values($1,now())",[id]);
      await query("insert into commercial_billing.definitions values($1,$1,'nfl','RARE',$2)",[id,JSON.stringify({name:pos,team:club,position:pos})]);
      await query("insert into commercial_billing.ownership_events(card,to_member,created_at) values($1,$2,now()-interval '2 days')",[id,u]);
      await query("insert into private.gridiron_round_clubs select 2026,w,$1,$2 from generate_series(15,18) w",[id,club]);
    }
    for(const club of ["EAR","LATE"])await query("insert into private.gridiron_club_kickoffs(season,week,club,game_id,kickoff,source_url) select 2026,w,$1,$2,now()+interval '2 days','test' from generate_series(15,18) w",[club,randomUUID()]);
    const read=async(w:number)=> (await query("select public_gameplay.gridiron_team(2026,$1,'OPEN',null,null) d",[w]))[0].d;
    const save=async(w:number,rev:number,p:unknown[])=> (await query("select public_gameplay.gridiron_team(2026,$1,'OPEN',$2,$3) d",[w,rev,JSON.stringify(p)]))[0].d;
    const team=[{slot:"QB1",card:early},{slot:"WR1",card:later}];
    await save(15,0,team);
    for (const w of [16,17,18]){
      const board=(await query("select public_gameplay.gridiron_board(2026,$1,'OPEN') b",[w]))[0].b;
      assert.equal(board.players.length,2);
      assert.equal(board.entered,true);
      assert.deepEqual((await read(w)).selections,team);
    }
    // Move the synthetic clock boundaries. Keep the saved player's historical ownership after a sale.
    await db.exec("update public_gameplay.gridiron_weeks set opens_at=now()-interval '2 days',locks_at=now()-interval '1 hour' where week=16");
    await db.exec("update private.gridiron_club_kickoffs set kickoff=now()-interval '1 hour' where club='EAR' and week=16");
    let editor=await read(16);
    assert.deepEqual(editor.lockedSlots,["QB1"]);
    await assert.rejects(save(16,editor.revision,[team[1]]),/Player locked/);
    await assert.rejects(save(16,editor.revision,[team[0],{slot:"WR1",card:started}]),/Player locked/);
    await query("update commercial_billing.cards set owner_id=$2 where id=$1",[early,lateUser]);
    await query("insert into commercial_billing.ownership_events(card,to_member,created_at) values($1,$2,now())",[early,lateUser]);
    const changed=[team[0],{slot:"WR1",card:swap}];
    editor=await save(16,editor.revision,changed);
    assert.deepEqual(editor.selections,changed);
    assert.equal((await query("select count(*)::int n from public_gameplay.gridiron_slots where week=16"))[0].n,2);
    await assert.rejects(save(16,editor.revision-1,team),/Team changed/);
    await query("select set_config('test.member',$1,false)",[lateUser]);
    await assert.rejects(save(16,0,[]),/Round locked/);
  } finally {await db.close();}
});


test("the reviewed schedule import activates all five published rounds and preserves unknown kickoffs", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema private; create schema public_gameplay; create schema nfl_roster;
      create table public_gameplay.gridiron_weeks(season int,week int,published bool,finalised bool,locks_at timestamptz,rolling_lock bool);
      create table private.gridiron_club_kickoffs(season int,week int,club text,game_id uuid,kickoff timestamptz,source_url text,checked_at timestamptz,primary key(season,week,club));
      create table private.gridiron_round_clubs(season int,week int,player uuid,club text,primary key(season,week,player));
      create table nfl_roster.current_evidence(player_id text,team text,identity_verified bool);
      insert into public_gameplay.gridiron_weeks values (2026,14,true,false,'2026-12-11 01:15Z',false),(2026,15,true,false,'2026-12-18 01:15Z',false),
       (2026,16,true,false,'2026-12-25 01:15Z',false),(2026,17,true,false,'2027-01-01 01:15Z',false),(2026,18,true,false,'2027-01-09 18:00Z',false);
      insert into nfl_roster.current_evidence values(gen_random_uuid()::text,'LA',true);`);
    const sql=await readFile("scripts/operations/gridiron-2026-verified-club-kickoffs.sql","utf8");
    await db.exec(sql);
    await db.exec(sql);
    const {rows} = await db.query("select count(distinct game_id)::int games,count(distinct week)::int weeks from private.gridiron_club_kickoffs");
    assert.deepEqual(rows,[{games:79,weeks:5}]);
    assert.deepEqual((await db.query("select count(*)::int n from private.gridiron_round_clubs where club='LAR'")).rows,[{n:5}]);
    assert.deepEqual((await db.query("select count(*)::int n from public_gameplay.gridiron_weeks where rolling_lock")).rows,[{n:5}]);
  } finally { await db.close(); }
});
