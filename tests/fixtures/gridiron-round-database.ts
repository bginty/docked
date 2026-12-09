import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import rarity from "../../config/card-rarities-v1.json";
import cfg from "../../config/nfl-seven-v1.json";

export async function gridironTestDb() {
  const db = new PGlite();
  await db.exec(`
    create schema public_gameplay; create schema beta_fantasy; create schema launch_transition;
    create schema private;
    create function private.public_owner_actor() returns uuid language plpgsql as $$begin
      if nullif(current_setting('test.owner',true),'') is null then raise exception 'Active Owner MFA required'; end if;
      return current_setting('test.owner')::uuid; end$$;
    create schema credits_sandbox; create schema commercial_billing; create schema sports_feed; create schema nfl_roster;
    create role docked_nfl_worker;
    create table nfl_roster.current_evidence(player_id text,provider_id text,identity_verified boolean);
    create table sports_feed.completions(game_id text primary key);
    create table sports_feed.raw_revisions(id bigint primary key,resource text,body_hash text,provider text,expires_at timestamptz,body jsonb);
    create table sports_feed.postgame_cache(raw_id bigint,resource text,checked_at timestamptz);
    create role anon; create role authenticated; create role docked_beta_app; create role docked_commercial_app; create role service_role; create role docked_app;
    create table public_gameplay.sports(sport text primary key, visible boolean, play_enabled boolean);
    insert into public_gameplay.sports values ('nfl',true,true);
    create table public_gameplay.personal_teams(member uuid,sport text,mode text,revision integer,selections jsonb,primary key(member,sport,mode));
    create function public_gameplay.identity() returns uuid language sql as $$select nullif(current_setting('test.member',true),'')::uuid$$;
    create function launch_transition.identity_allowed(uuid) returns boolean language sql as $$select $1 is not null$$;
    create table beta_fantasy.team_names(user_id uuid primary key,name text);
    create table beta_fantasy.lineup_configurations(version text primary key,configuration jsonb);
    create table commercial_billing.cards(id uuid primary key,owner_id uuid,locked boolean,serial int,definition uuid,pack uuid);
    create table commercial_billing.packs(id uuid primary key,opened_at timestamptz);
    create table commercial_billing.definitions(id uuid primary key,player_id uuid,sport text,rarity text,snapshot jsonb);
    create table commercial_billing.listings(card uuid,state text);
    create table commercial_billing.ownership_events(id bigint generated always as identity,card uuid,to_member uuid,created_at timestamptz);
    create table commercial_billing.recovery_cases(member_id uuid,state text);
    create table credits_sandbox.rarity_configuration(version text primary key,document jsonb);
    create table credits_sandbox.nba_fixture_players(id uuid primary key,identity jsonb);
    create table sports_feed.free_core_roster_beta(sport text,provider_player_id uuid,active boolean);
    grant usage on schema public_gameplay to docked_app, authenticated;
    grant usage on schema private to docked_app;
  `);
  await db.query(
    "insert into credits_sandbox.rarity_configuration values($1,$2)",
    [rarity.version, JSON.stringify(rarity)],
  );
  await db.query(
    "insert into beta_fantasy.lineup_configurations values('public-nfl-round-wide-practice-v1',$1)",
    [JSON.stringify(cfg)],
  );
  for (const file of [
    "20261205020147_exclude_inactive_rugby_players_from_personal_teams.sql",
    "20261207114000_gridiron_round_scorecards.sql",
    "20261207131617_gridiron_round_card_details.sql",
    "20261207225703_gridiron_partial_round_entries.sql",
    "20261208054814_gridiron_verified_nonparticipants.sql",
    "20261208092548_gridiron_saved_round_indicator.sql",
    "20261209102510_gridiron_current_round.sql",
    "20261209102805_gridiron_rolling_player_locks.sql",
  ])
    await db.exec((await readFile("supabase/migrations/" + file, "utf8")).replaceAll("\r\n", "\n"));
  return db;
}
