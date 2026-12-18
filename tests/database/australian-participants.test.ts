import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type { Participant } from "../../src/core/australian-rounds";

test("Australian leaderboard projection protects identities, excludes empty slots and separates formats", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(`
      create schema public_gameplay;
      create schema private;
      create schema launch_transition;
      create schema commercial_billing;
      create schema sports_feed;
      create schema credits_sandbox;
      create role docked_app;
      create role anon;
      create role authenticated;
      create role service_role;
      grant usage on schema public_gameplay to docked_app, anon, authenticated, service_role;
      create function public_gameplay.identity() returns uuid language sql as $$
        select nullif(current_setting('test.uid',true),'')::uuid $$;
      create function launch_transition.identity_allowed(uuid) returns boolean language sql as $$
        select $1 is not null and current_setting('test.allowed',true)='yes' $$;
      create function private.social_profile_visible(uuid,uuid) returns boolean language sql as $$
        select $1 is not null and $2<>md5('blocked')::uuid $$;
      create table public_gameplay.sports(sport text, visible boolean, play_enabled boolean);
      create table public_gameplay.personal_teams(member uuid, sport text, mode text, selections jsonb);
      create table public.profiles(id uuid, disabled_at timestamptz);
      create table private.social_profiles(id uuid, user_id uuid, status text, handle text);
      create table commercial_billing.cards(id uuid, owner_id uuid, definition int, pack int, locked boolean);
      create table commercial_billing.definitions(id int, sport text, rarity text, player_id uuid);
      create table commercial_billing.packs(id int, opened_at timestamptz);
      create table commercial_billing.listings(card uuid, state text);
      create table sports_feed.free_core_roster_beta(provider_player_id int, sport text, active boolean);
      create table credits_sandbox.nba_fixture_players(id int, identity jsonb);
      insert into public_gameplay.sports values ('afl',true,true),('nrl',true,true),('nfl',true,true);
      insert into commercial_billing.packs values (1,now()),(2,null);
      insert into commercial_billing.definitions values
        (1,'afl','CORE',md5('one')::uuid),(2,'nrl','CORE',md5('two')::uuid),(3,'afl','RARE',md5('three')::uuid);
      insert into private.social_profiles
        select md5(h)::uuid,md5(h||'user')::uuid,'active',h from unnest(array[
          'owner','blocked','empty','sold','listed','locked','closed','unopened','core','edge','wrongtier'
        ]) as h;
      insert into public.profiles select user_id,case when handle='closed' then now() end from private.social_profiles;
      insert into commercial_billing.cards select md5(handle||'card')::uuid,
        case when handle='sold' then md5('new owner')::uuid else user_id end,
        case handle when 'edge' then 2 when 'wrongtier' then 3 else 1 end,
        case handle when 'unopened' then 2 else 1 end, handle='locked' from private.social_profiles;
      insert into commercial_billing.cards values (md5('flex')::uuid,md5('edgeuser')::uuid,2,1,false);
      insert into commercial_billing.listings values(md5('listedcard')::uuid,'OPEN');
      insert into public_gameplay.personal_teams select user_id,
        case when handle='edge' then 'nrl' else 'afl' end,
        case when handle in ('core','wrongtier') then 'CORE_ONLY' else 'SALARY_CAP' end,
        case handle when 'empty' then '[]'::jsonb
          when 'edge' then jsonb_build_array(jsonb_build_object('slot','EDG3','card',md5('edgecard')::uuid),
            jsonb_build_object('slot','FLEX1','card',md5('flex')::uuid))
          else jsonb_build_array(jsonb_build_object('slot','MID1','card',md5(handle||'card')::uuid)) end
        from private.social_profiles;
    `);
    await pg.exec(
      await readFile(
        "supabase/migrations/20261218105021_australian_round_leaderboards.sql",
        "utf8",
      ),
    );
    const afl = "select public_gameplay.australian_participants('afl') as rows";
    for (const role of ["authenticated", "anon", "service_role"]) {
      await pg.exec("set role " + role);
      await assert.rejects(pg.query(afl), /permission denied/);
      await pg.exec("reset role");
    }
    await pg.exec("set role docked_app");
    await assert.rejects(pg.query(afl), /Rankings unavailable/);
    await pg.exec(
      "select set_config('test.uid',md5('owneruser')::uuid::text,false)",
    );
    await assert.rejects(pg.query(afl), /Rankings unavailable/);
    await pg.exec("set test.allowed='yes'");
    await assert.rejects(
      pg.query("select public_gameplay.australian_participants('nfl')"),
      /Rankings unavailable/,
    );
    await assert.rejects(
      pg.query("select * from public_gameplay.personal_teams"),
      /permission denied/,
    );
    const result = await pg.query<{ rows: Participant[] }>(afl);
    assert.deepEqual(result.rows[0].rows, [
      {
        mode: "CORE_ONLY",
        mine: false,
        handle: "core",
        filled: 1,
        entryKey: null,
      },
      {
        mode: "SALARY_CAP",
        mine: true,
        handle: "owner",
        filled: 1,
        entryKey: null,
      },
      {
        mode: "SALARY_CAP",
        mine: false,
        handle: null,
        filled: 1,
        entryKey: null,
      },
    ]);
    const nrl =
      "select public_gameplay.australian_participants('nrl', array[md5('edgeuser')::uuid]) as rows";
    assert.deepEqual((await pg.query(nrl)).rows, [
      {
        rows: [
          {
            mode: "SALARY_CAP",
            mine: false,
            handle: "edge",
            filled: 1,
            entryKey: "entry-1",
          },
        ],
      },
    ]);
    await pg.exec(
      "reset role; update public_gameplay.sports set play_enabled=false where sport='afl'; set role docked_app",
    );
    await assert.rejects(pg.query(afl), /Rankings unavailable/);
  } finally {
    await pg.close();
  }
});
