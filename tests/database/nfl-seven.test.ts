import { fixtureMigrations, fixtureMigrationSql } from "../fixtures/fixture-migrations";
import { hostedAuthAndRealtime } from "../fixtures/supabase-hosted-objects";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import postgres from "postgres";
import { nflSeven, sevenRules } from "../../src/core/nfl-seven";
import { rarityConfiguration, rarityRule } from "../../src/core/card-rarity";
test("seven-mode SQL: salary boundaries, API authority, immutable locks, private drafts and frozen configuration", async () => {
  const url = process.env.PROGRESSIVE_NFL_TEST_DB;
  if (
    url &&
    !/^postgres:\/\/[^@]+@127\.0\.0\.1:\d+\/docked_free_play_test_\d+$/.test(
      url,
    )
  )
    throw Error("Disposable loopback PostgreSQL only");
  const native = url
    ? postgres(url, {
        max: 1,
        onnotice: () => {},
        types: {
          json: {
            to: 3802,
            from: [114, 3802],
            serialize: (v: unknown) =>
              typeof v === "string" ? v : JSON.stringify(v),
            parse: JSON.parse,
          },
        },
      })
    : null;
  const pg = native
    ? {
        exec: (s: string) => native.unsafe(s),
        query: async (s: string, args: unknown[]) => ({
          rows: await native.unsafe(
            s,
            args.map((a) =>
              a !== null && typeof a === "object" ? JSON.stringify(a) : a,
            ) as never[],
          ),
        }),
        close: () => native.end(),
      }
    : new PGlite();
  const q = async (s: string, args: unknown[] = []): Promise<any[]> => {
    try {
      return (await pg.query(s, args)).rows;
    } catch (error) {
      if (native) console.error("Isolated failing SQL:", s);
      throw error;
    }
  };
  try {
    await pg.exec(
      `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email_confirmed_at timestamptz,is_anonymous boolean default false,banned_until timestamptz,email text,phone text unique,phone_confirmed_at timestamptz);create table auth.sessions(id uuid primary key,user_id uuid references auth.users,not_after timestamptz);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;grant usage on schema auth to authenticated;`,
    );
    await pg.exec(hostedAuthAndRealtime);
    for (const f of (await fixtureMigrations())
      .filter((f) => f.endsWith(".sql"))
      .sort())
      await pg.exec(await fixtureMigrationSql(f));
    // Only inventory/auth transport are fixture adapters here. SQL command, salary, locking and grants are the production migration.
    await pg.exec(
      `create or replace function beta_fantasy.production_eligible() returns uuid language sql as $$select auth.uid()$$;create or replace function beta_private.active_member_session() returns boolean language sql as $$select auth.uid() is not null$$;create table public.qa_inventory(owner uuid,cards jsonb);create or replace function sports_feed.seven_inventory(u uuid) returns jsonb language sql stable security definer set search_path='' as $$select cards from public.qa_inventory where owner=u$$;`,
    );
    const u = randomUUID(),
      other = randomUUID();
    for (const id of [u, other]) {
      await q(`insert into auth.users(id)values($1)`, [id]);
      await q(
        `insert into beta_fantasy.members(user_id,expires_at)values($1,'infinity')`,
        [id],
      );
      await q(
        `insert into credits_sandbox.access(user_id,kind,label,enabled,authority_note)values($1,'tester','LOCAL FIXTURE',true,'Local SQL test only')`,
        [id],
      );
    }
    await q(
      `select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims','{"aal":"aal1"}',false)`,
      [u],
    );
    await q(
      `insert into beta_fantasy.lineup_configurations(version,configuration) values($1,$2)`,
      [nflSeven.version, JSON.stringify(nflSeven)],
    );
    await assert.rejects(
      () =>
        q(`update beta_fantasy.lineup_configurations set configuration='{}'`),
      /immutable/i,
    );
    const cards = nflSeven.slots.map((s, i) => ({
      id: randomUUID(),
      player_id: `p${i}`,
      tier: i < 3 ? "ICON" : "CORE",
      position: s.positions[0],
      status: "active",
      listed: false,
      multiplierTenths: i < 3 ? 15 : 10,
      rarityVersion: rarityConfiguration.version,
    }));
    await q(`insert into public.qa_inventory values($1,$2)`, [
      u,
      JSON.stringify(cards),
    ]);
    const rule = sevenRules();
    await q(
      `insert into beta_fantasy.scoring_rules(version,rules)values($1,$2)`,
      [rule.version, JSON.stringify(rule)],
    );
    const rounds = [randomUUID(), randomUUID()];
    for (let i = 0; i < 2; i++) {
      const c = rounds[i],
        sid = "beta-real:qa:" + c;
      await q(
        `insert into beta_fantasy.competitions(id,name,sport,season,round,locks_at,rules,scoring_id,prize)values($1,'LOCAL SEVEN SQL','nfl','2026',999,clock_timestamp()+interval '1 day',$2,(select id from beta_fantasy.scoring_rules where version=$3),'No cash prize')`,
        [
          c,
          JSON.stringify({
            lineup_version: nflSeven.version,
            mode: i ? "OPEN" : "SALARY_CAP",
            inventory_scope: "invited-nfl-test-v2",
            scoring_version: rule.version,
          }),
          rule.version,
        ],
      );
      await q(`insert into sports_feed.streams(id)values($1)`, [sid]);
      await q(
        `insert into sports_feed.nfl_rounds(competition_id,stream_id,purpose,fixtures)values($1,$2,'member',$3)`,
        [
          c,
          sid,
          JSON.stringify([
            {
              fixtureId: sid + ":f",
              scheduledAt: new Date(Date.now() + 2 * 86400000).toISOString(),
              playerIds: cards.map((c) => c.player_id),
            },
          ]),
        ],
      );
    }
    const picks = nflSeven.slots.map((s, i) => ({
      slot: s.id,
      card: cards[i].id,
    }));
    const command = async (
      action: string,
      cid: string,
      selections: unknown[],
      revision: number,
      id = randomUUID(),
    ) =>
      (
        await q(`select sports_feed.seven_command($1,$2,$3) r`, [
          action,
          JSON.stringify({ competition_id: cid, selections, revision }),
          id,
        ])
      )[0].r;
    assert.equal(
      (await command("seven_enter", rounds[0], picks, 0)).salary,
      4400000,
    );
    await command("seven_draft", rounds[0], picks.slice(0, 3), 0);
    // An independently registered future week in the same mode must never mutate
    // the current entry. Saving a draft does not create an entry or reservation.
    const future = randomUUID(),
      futureStream = "beta-real:qa:" + future;
    const beforeCurrent = (
      await q(
        `select snapshot,lineup_revision from beta_fantasy.entries where competition_id=$1 and user_id=$2`,
        [rounds[0], u],
      )
    )[0];
    await q(
      `insert into beta_fantasy.competitions(id,name,sport,season,round,opens_at,locks_at,rules,scoring_id,prize) select $1,'LOCAL FUTURE WEEK',sport,season,1000,clock_timestamp()+interval '7 days',clock_timestamp()+interval '8 days',rules,scoring_id,prize from beta_fantasy.competitions where id=$2`,
      [future, rounds[0]],
    );
    await q(`insert into sports_feed.streams(id) values($1)`, [futureStream]);
    await q(
      `insert into sports_feed.nfl_rounds(competition_id,stream_id,purpose,fixtures) select $1,$2,'member',fixtures from sports_feed.nfl_rounds where competition_id=$3`,
      [future, futureStream, rounds[0]],
    );
    const request = randomUUID();
    await command("seven_draft", future, picks, 0, request);
    await command("seven_draft", future, picks, 0, request);
    await assert.rejects(
      () => command("seven_enter", future, picks, 0),
      /Competition unavailable/,
    );
    await pg.exec(
      await readFile(
        "supabase/migrations/20261019113000_future_week_private_drafts.sql",
        "utf8",
      ),
    );
    assert.equal(
      (
        await q(
          `select revision from beta_fantasy.round_drafts where competition_id=$1`,
          [future],
        )
      )[0].revision,
      1,
    );
    assert.equal(
      (
        await q(
          `select count(*)::int n from beta_fantasy.entries where competition_id=$1`,
          [future],
        )
      )[0].n,
      0,
    );
    assert.deepEqual(
      (
        await q(
          `select snapshot,lineup_revision from beta_fantasy.entries where competition_id=$1 and user_id=$2`,
          [rounds[0], u],
        )
      )[0],
      beforeCurrent,
    );
    await q(
      `insert into beta_fantasy.team_names(user_id,name) values($1,'Local Team')`,
      [u],
    );
    const standings = async () =>
      (await q(`select sports_feed.game_day_standings_scoring() rows`))[0].rows;
    const ownStandings = await standings();
    const ownRound = ownStandings.find(
      (r: any) => r.competitionId === rounds[0],
    );
    assert.equal(ownRound.rows[0].name, "Local Team");
    assert.equal(ownRound.rows[0].centipoints, null);
    assert.equal(ownRound.rows[0].rank, null);
    assert.equal(ownRound.finalised, false);
    assert.equal(ownRound.rows[0].lineup.length, 7);
    assert.equal(ownRound.scoringVersion, sevenRules().version);
    assert.equal(ownRound.receptionCentipoints, 100);
    assert.ok(
      ownRound.rows[0].lineup.every((p: any) => p.cardId && p.playerId),
    );
    assert.deepEqual(
      Object.fromEntries(
        ownRound.rows[0].lineup.map((p: any) => [p.slot, p.cardId]),
      ),
      Object.fromEntries(picks.map((p) => [p.slot, p.card])),
    );
    assert.equal(
      JSON.stringify(ownStandings).includes(u),
      false,
      "No auth account IDs in read model",
    );
    await q(`select set_config('request.jwt.claim.sub',$1,false)`, [other]);
    const opponent = (await standings()).find(
      (r: any) => r.competitionId === rounds[0],
    );
    assert.equal(
      opponent.rows[0].lineup,
      null,
      "Opposing editable lineup is not serialized",
    );
    assert.equal(
      opponent.rows[0].key,
      ownRound.rows[0].key,
      "Opaque season identity is stable",
    );
    await pg.exec("set role authenticated");
    await assert.rejects(
      () => q(`select sports_feed.game_day_standings_scoring()`),
      /permission denied/,
    );
    await pg.exec("reset role");
    await q(`select set_config('request.jwt.claim.sub','',false)`);
    await assert.rejects(standings, /Active admitted session/);
    await q(`select set_config('request.jwt.claim.sub',$1,false)`, [u]);

    await assert.rejects(
      () =>
        q(
          `update beta_fantasy.entries set snapshot=jsonb_set(snapshot,'{0,kickoff}',to_jsonb((clock_timestamp()-interval '1 second')::text)) where competition_id=$1`,
          [rounds[0]],
        ),
      /Kickoff crossed/,
    );
    await assert.rejects(
      () => command("seven_draft", rounds[0], picks, 0),
      /another window/,
    );
    cards[6].tier = "RARE";
    cards[6].multiplierTenths = rarityRule("RARE").multiplierTenths;
    await q(`update public.qa_inventory set cards=$1 where owner=$2`, [
      JSON.stringify(cards),
      u,
    ]);
    await assert.rejects(
      () => command("seven_enter", rounds[0], picks, 1),
      /Salary cap exceeded: attempted 4500000, cap 4400000/,
    );
    assert.equal(
      (
        await q(
          `select lineup_revision from beta_fantasy.entries where competition_id=$1`,
          [rounds[0]],
        )
      )[0].lineup_revision,
      1,
    );
    await command("seven_draft", rounds[0], picks.slice(0, 6), 1);
    for (const c of cards) {
      c.tier = "ICON";
      c.multiplierTenths = 15;
    }
    await q(`update public.qa_inventory set cards=$1 where owner=$2`, [
      JSON.stringify(cards),
      u,
    ]);
    assert.equal(
      (await command("seven_enter", rounds[1], picks, 0)).salary,
      5600000,
    );
    await assert.rejects(
      () => command("seven_enter", rounds[1], [...picks, picks[0]], 1),
      /exactly seven/,
    );
    await assert.rejects(
      () => command("seven_enter", rounds[1], picks.slice(0, 6), 1),
      /exactly seven/,
    );
    await assert.rejects(
      () =>
        q(`select beta_fantasy.production_command('save_lineup',$1,$2)`, [
          JSON.stringify({
            competition_id: rounds[1],
            cards: cards.map((c) => c.id),
          }),
          randomUUID(),
        ]),
      /explicit draft/,
    );
    await assert.rejects(
      () =>
        q(`select sports_feed.seven_admin_control($1,$2)`, [
          JSON.stringify({
            competition_id: rounds[1],
            revision: 0,
            enabled: false,
            standings_visible: false,
            reason: "Local ordinary member denied",
          }),
          randomUUID(),
        ]),
      /MFA/,
    );
    for (const table of [
      "round_drafts",
      "entries",
      "slot_locks",
      "entry_revisions",
    ]) {
      await pg.exec("set role authenticated");
      await assert.rejects(
        () => q(`select * from beta_fantasy.${table}`),
        /permission denied/,
      );
      await pg.exec("reset role");
    }
    await q(`select set_config('request.jwt.claim.sub',$1,false)`, [other]);
    await assert.rejects(
      () => command("seven_enter", rounds[1], picks, 0),
      /Owned/,
    );
    // Publication gate uses real SQL; community admission is an isolated transport fixture.
    const ownerProfile = randomUUID(),
      viewerProfile = randomUUID(),
      publicRound = randomUUID();
    await q(
      `insert into public.profiles(id,country,state,age_attested,accepted_version) values($1,'XX','QA',true,'fixture'),($2,'XX','QA',true,'fixture')`,
      [u, other],
    );
    await q(
      `insert into private.social_profiles(id,user_id,handle,display_name) values($1,$2,'lockedowner','Local Owner'),($3,$4,'lockedviewer','Local Viewer')`,
      [ownerProfile, u, viewerProfile, other],
    );
    await pg.exec(
      `create or replace function beta_private.admitted(p_user uuid) returns boolean language sql as $$select p_user is not null$$;`,
    );
    for (const member of [u, other]) {
      await q(
        `insert into beta_private.admissions(email,user_id,token_digest,request_id,expires_at) values($1,$2::uuid,md5(($2::uuid)::text)||md5(($2::uuid)::text),gen_random_uuid(),clock_timestamp()+interval '1 day')`,
        [member + "@fixture.invalid", member],
      );
      await q(
        `update beta_private.admissions set status='accepted',accepted_at=clock_timestamp(),country='AU',state='NSW',age_attested=true,policy_digest=repeat('a',64),policy_versions='{"terms":"fixture"}' where user_id=$1`,
        [member],
      );
    }
    await q(
      `insert into beta_public.profiles(id,country,state,age_attested,accepted_version) values($1,'AU','NSW',true,'fixture'),($2,'AU','NSW',true,'fixture')`,
      [u, other],
    );
    await q(
      `insert into beta_private.social_profiles(id,user_id,handle,display_name) values($1,$2,'lockedowner','Local Owner'),($3,$4,'lockedviewer','Local Viewer')`,
      [ownerProfile, u, viewerProfile, other],
    );
    await pg.exec(
      `create or replace function private.community_actor(p_actor uuid,p_feature text,p_require_posting boolean default true) returns uuid language sql as $$select id from private.social_profiles where user_id=p_actor$$;create or replace function beta_private.admitted(p_user uuid) returns boolean language sql as $$select p_user is not null$$;`,
    );
    await q(`select set_config('request.jwt.claim.sub',$1,false)`, [u]);
    await q(
      `insert into beta_fantasy.competitions(id,name,sport,season,round,locks_at,rules,scoring_id,prize) select $1,'LOCAL PUBLICATION FIXTURE',sport,season,1001,clock_timestamp()+interval '2 seconds',rules,scoring_id,prize from beta_fantasy.competitions where id=$2`,
      [publicRound, rounds[1]],
    );
    const publicStream = "beta-real:qa:" + publicRound;
    await q(`insert into sports_feed.streams(id) values($1)`, [publicStream]);
    await q(
      `insert into sports_feed.nfl_rounds(competition_id,stream_id,purpose,fixtures) values($1,$2,'member',$3)`,
      [
        publicRound,
        publicStream,
        JSON.stringify([
          {
            fixtureId: publicStream + ":f",
            scheduledAt: new Date(Date.now() + 3000).toISOString(),
            playerIds: cards.map((c) => c.player_id),
          },
        ]),
      ],
    );
    await command("seven_enter", publicRound, picks, 0);
    await q(`select set_config('request.jwt.claim.sub',$1,false)`, [other]);
    const published = async () =>
      (
        await q(`select private.social_locked_lineups($1) teams`, [
          ownerProfile,
        ])
      )[0].teams;
    assert.deepEqual(await published(), []);
    await q(
      `insert into beta_fantasy.lineup_publication_policy(competition_id,enabled,policy_version,authority_note) values($1,true,'isolated-test','Local fixture publication only')`,
      [publicRound],
    );
    assert.deepEqual(
      await published(),
      [],
      "deadline and kickoff not yet passed",
    );
    await q(`select pg_sleep(3.1)`);
    assert.deepEqual(
      await published(),
      [],
      "clock alone cannot publish an unsaved lock",
    );
    await q(
      `insert into beta_fantasy.slot_locks(competition_id,user_id,slot,snapshot,locked_at) select competition_id,user_id,s->>'slot',s,(s->>'kickoff')::timestamptz from beta_fantasy.entries,jsonb_array_elements(snapshot) s where competition_id=$1 and s->>'slot'<>'FLEX1'`,
      [publicRound],
    );
    assert.deepEqual(
      await published(),
      [],
      "partial rolling lineup remains private",
    );
    await q(`select sports_feed.seven_lock_due()`);
    const visible = await published();
    assert.equal(visible.length, 1);
    assert.equal(visible[0].players.length, 7);
    let publishedStandings = (await standings()).find(
      (r: any) => r.competitionId === publicRound,
    );
    assert.equal(
      publishedStandings.rows[0].lineup.length,
      7,
      "Approved fully locked opposing entry is visible",
    );
    await q(
      `insert into beta_private.social_blocks(actor_id,target_id) values($1,$2)`,
      [viewerProfile, ownerProfile],
    );
    assert.equal(
      (await standings()).find((r: any) => r.competitionId === publicRound)
        .rows[0].lineup,
      null,
      "Bilateral block enforced with profile identity",
    );
    await q(`delete from beta_private.social_blocks where actor_id=$1`, [
      viewerProfile,
    ]);
    const snapshot = (
      await q(
        `select snapshot from beta_fantasy.entries where competition_id=$1`,
        [publicRound],
      )
    )[0].snapshot;
    const scoringRows = [
      {
        member: u,
        centipoints: 12345,
        rank: 1,
        status: "final",
        players: snapshot.map((c: any) => ({
          cardId: c.card_id,
          baseCentipoints: 1000,
          centipoints: 1500,
          matches: [
            {
              sourceStatus: "completed",
              availability: "complete",
              score: {
                centipoints: 1000,
                parts: [
                  { statistic: "fixture", quantity: 1, centipoints: 1000 },
                ],
              },
            },
          ],
        })),
      },
    ];
    await q(
      `insert into sports_feed.journal(stream_id,revision,previous_hash,state_hash,body,calculated) values($1,1,'fixture','fixture-final',$2,$3)`,
      [
        publicStream,
        JSON.stringify({
          scope: "authorised-free-beta",
          period: { rules: rule },
          finalisedAt: new Date().toISOString(),
        }),
        JSON.stringify({ rows: scoringRows }),
      ],
    );
    await q(
      `update beta_fantasy.competitions set scored_at=clock_timestamp() where id=$1`,
      [publicRound],
    );
    publishedStandings = (await standings()).find(
      (r: any) => r.competitionId === publicRound,
    );
    assert.equal(publishedStandings.finalised, true);
    assert.equal(publishedStandings.rows[0].centipoints, 12345);
    assert.equal(publishedStandings.rows[0].completedPlayers, 7);
    assert.equal(publishedStandings.rows[0].totalPlayers, 7);
    assert.equal(publishedStandings.rows[0].lineup[0].baseCentipoints, 1000);
    assert.equal(
      publishedStandings.rows[0].lineup[0].parts[0].statistic,
      "fixture",
    );
    await q(`update public.qa_inventory set cards='[]' where owner=$1`, [u]);
    assert.deepEqual(
      (await standings()).find((r: any) => r.competitionId === publicRound)
        .rows[0].lineup,
      publishedStandings.rows[0].lineup,
      "Current inventory changes do not affect historical snapshots",
    );
    await q(`update public.qa_inventory set cards=$1 where owner=$2`, [
      JSON.stringify(cards),
      u,
    ]);
    await q(
      `insert into sports_feed.journal(stream_id,revision,previous_hash,state_hash,body,calculated) values($1,2,'fixture-final','fixture-reopened',$2,$3)`,
      [
        publicStream,
        JSON.stringify({
          scope: "authorised-free-beta",
          period: { rules: rule },
          finalisedAt: null,
        }),
        JSON.stringify({
          rows: scoringRows.map((r) => ({
            ...r,
            status: "provisional",
            centipoints: 12001,
          })),
        }),
      ],
    );
    publishedStandings = (await standings()).find(
      (r: any) => r.competitionId === publicRound,
    );
    assert.equal(
      publishedStandings.finalised,
      false,
      "Latest review overrides previously finalised week",
    );
    assert.equal(publishedStandings.rows[0].centipoints, 12001);
    // Game-day read projection keeps unresolved scores null, while exposing
    // the existing engine's known total. Verified DNP counts as completed.
    const partialPlayers = scoringRows[0].players.map((p: any, i: number) => ({
      ...p,
      centipoints: i === 0 ? 0 : null,
      matches: [
        {
          sourceStatus: i === 0 ? "completed" : "missing",
          availability: i === 0 ? "confirmed-dnp" : "pending",
          score:
            i === 0
              ? {
                  centipoints: 0,
                  parts: [
                    { statistic: "confirmed-dnp", quantity: 1, centipoints: 0 },
                  ],
                }
              : null,
        },
      ],
    }));
    await q(
      `insert into sports_feed.journal(stream_id,revision,previous_hash,state_hash,body,calculated) values($1,3,'fixture-reopened','fixture-partial',$2,$3)`,
      [
        publicStream,
        JSON.stringify({
          scope: "authorised-free-beta",
          period: { rules: rule },
          finalisedAt: null,
        }),
        JSON.stringify({
          rows: [
            {
              ...scoringRows[0],
              centipoints: null,
              knownCentipoints: 0,
              rank: null,
              status: "pending-data",
              players: partialPlayers,
            },
          ],
        }),
      ],
    );
    const partial = (await standings()).find(
      (r: any) => r.competitionId === publicRound,
    );
    assert.equal(partial.rows[0].centipoints, null);
    assert.equal(partial.rows[0].knownCentipoints, 0);
    assert.equal(partial.rows[0].completedPlayers, 1);
    assert.equal(
      partial.rows[0].lineup.filter((p: any) => p.status === "dnp").length,
      1,
    );
    assert.equal(
      partial.rows[0].lineup.filter((p: any) => p.centipoints === null).length,
      6,
    );
    await assert.rejects(
      () => q(`select sports_feed.owner_scoring_diagnostics()`),
      /Owner MFA required/,
    );

    assert.equal(JSON.stringify(visible).includes("card_id"), false);
    assert.equal(JSON.stringify(visible).includes("selections"), false);
    await q(
      `insert into private.social_blocks(actor_id,target_id) values($1,$2)`,
      [viewerProfile, ownerProfile],
    );
    assert.deepEqual(
      await published(),
      [],
      "blocked members cannot view locked lineups",
    );
    await q(`delete from private.social_blocks where actor_id=$1`, [
      viewerProfile,
    ]);
    await q(
      `update beta_fantasy.lineup_publication_policy set enabled=false where competition_id=$1`,
      [publicRound],
    );
    assert.deepEqual(
      await published(),
      [],
      "publication policy revocation is immediate",
    );
    // Member-facing review metadata never includes other users' selections.
    const review = (await q(`select sports_feed.member_review_context() r`))[0]
      .r;
    assert.deepEqual(
      review.rounds.map((r: any) => r.id).sort(),
      [...rounds, future, publicRound].sort(),
    );
    assert.ok(
      review.rounds.every(
        (r: any) => !r.entered && r.rules.version === rule.version,
      ),
    );
    assert.equal(JSON.stringify(review).includes(cards[0].id), false);
    await pg.exec("set role authenticated");
    await assert.rejects(
      () => q(`select sports_feed.member_review_context()`),
      /permission denied/,
    );
    await pg.exec("reset role");
    // Approved new-round policy: both teams freeze at the round deadline even
    // though every player's fixture is later. Existing rolling rounds above
    // exercised their unchanged behavior through these same migrations.
    const wide = randomUUID(),
      wideStream = "beta-real:qa:" + wide;
    await q(
      `insert into beta_fantasy.competitions(id,name,sport,season,round,locks_at,rules,scoring_id,prize)
      select $1,'LOCAL ROUND WIDE',sport,season,1002,clock_timestamp()+interval '6 seconds',
      rules||'{"lock_policy":"round-wide-v1"}'::jsonb,scoring_id,prize
      from beta_fantasy.competitions where id=$2`,
      [wide, rounds[1]],
    );
    await q(`insert into sports_feed.streams(id) values($1)`, [wideStream]);
    await q(
      `insert into sports_feed.nfl_rounds(competition_id,stream_id,purpose,fixtures)
      select $1,$2,'member',fixtures from sports_feed.nfl_rounds where competition_id=$3`,
      [wide, wideStream, rounds[1]],
    );
    assert.equal(
      (
        await q(
          `select enabled from beta_fantasy.lineup_publication_policy where competition_id=$1`,
          [wide],
        )
      )[0].enabled,
      true,
    );
    await q(`select set_config('request.jwt.claim.sub',$1,false)`, [u]);
    await command("seven_enter", wide, picks, 0);
    const otherCards = cards.map((c) => ({ ...c, id: randomUUID() }));
    const otherPicks = nflSeven.slots.map((s, i) => ({
      slot: s.id,
      card: otherCards[i].id,
    }));
    await q(`insert into public.qa_inventory values($1,$2)`, [
      other,
      JSON.stringify(otherCards),
    ]);
    await q(`select set_config('request.jwt.claim.sub',$1,false)`, [other]);
    await command("seven_enter", wide, otherPicks, 0);
    const wideStanding = async () =>
      (await standings()).find((r: any) => r.competitionId === wide);
    assert.equal(
      (await wideStanding()).rows.find((r: any) => !r.isMe).lineup,
      null,
      "other submitted team private before deadline",
    );
    await q(`select pg_sleep(6.1)`);
    assert.equal(
      (await wideStanding()).rows.find((r: any) => !r.isMe).lineup.length,
      7,
      "immutable round-wide team visible immediately without waiting for worker",
    );
    assert.deepEqual(
      Object.fromEntries(
        (await wideStanding()).rows
          .find((r: any) => !r.isMe)
          .lineup.map((p: any) => [p.slot, p.cardId]),
      ),
      Object.fromEntries(picks.map((p) => [p.slot, p.card])),
      "Published opponent preserves every original card-to-slot mapping",
    );
    await assert.rejects(
      () => command("seven_enter", wide, otherPicks, 1),
      /closed|locked/i,
    );
    await assert.rejects(
      () => command("seven_draft", wide, otherPicks, 0),
      /closed|locked/i,
    );
    await assert.rejects(
      () =>
        q(
          `update beta_fantasy.entries set updated_at=clock_timestamp() where competition_id=$1`,
          [wide],
        ),
      /Round locked/,
    );
    await q(`select sports_feed.seven_lock_due()`);
    assert.equal(
      Number(
        (
          await q(
            `select count(*) n from beta_fantasy.slot_locks l join beta_fantasy.competitions c on c.id=l.competition_id where c.id=$1 and l.locked_at=c.locks_at`,
            [wide],
          )
        )[0].n,
      ),
      14,
    );
    assert.equal(
      (await wideStanding()).rows.every((r: any) =>
        r.lineup.every((p: any) => p.locked),
      ),
      true,
    );
    assert.equal(
      (await standings()).find((r: any) => r.competitionId === future).rows
        .length,
      0,
      "future private draft is not published",
    );
    await q(`select set_config('request.jwt.claim.sub',$1,false)`, [
      randomUUID(),
    ]);
    assert.equal(
      (await wideStanding()).rows.every((r: any) => r.lineup === null),
      true,
      "noncompetitor cannot inspect round-wide teams",
    );
    await q(
      `select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims','{"aal":"aal2"}',false)`,
      [u],
    );
    await q(`insert into beta_private.roles(user_id,role) values($1,'owner')`, [
      u,
    ]);
    await pg.exec(
      `create or replace function beta_private.owner_gameplay_identity(p_user uuid) returns boolean language sql as $$select true$$`,
    );
    const diagnostics = (
      await q(`select sports_feed.owner_scoring_diagnostics() data`)
    )[0].data;
    assert.ok(Array.isArray(diagnostics.runs));
    assert.ok(Array.isArray(diagnostics.sources));
    assert.ok(diagnostics.rounds.some((r: any) => r.competition === wide));
    // Independent player states survive the authoritative SQL read model. This
    // is isolated fixture evidence, never a rewrite of a production final.
    const progressivePlayers = snapshot.map((c: any, i: number) => ({
      cardId: c.card_id,
      multiplier: 1,
      centipoints:
        i === 0 ? 2926 : i === 1 ? 1000 : i === 2 || i === 3 ? 0 : null,
      baseCentipoints:
        i === 0 ? 2090 : i === 1 ? 1000 : i === 2 || i === 3 ? 0 : null,
      matches: [
        {
          sourceStatus: i === 1 ? "live" : i < 4 ? "completed" : "missing",
          availability:
            i === 2
              ? "confirmed-dnp"
              : i === 3
                ? "assumed-zero"
                : i < 2
                  ? "complete"
                  : "pending",
          score:
            i < 4
              ? { centipoints: i === 0 ? 2090 : i === 1 ? 1000 : 0, parts: [] }
              : null,
        },
      ],
    }));
    await q(
      `insert into sports_feed.journal(stream_id,revision,previous_hash,state_hash,body,calculated)values($1,(select coalesce(max(revision),0)+1 from sports_feed.journal where stream_id=$1),'fixture-reopened','fixture-progressive',$2,$3)`,
      [
        publicStream,
        JSON.stringify({
          scope: "authorised-free-beta",
          period: { rules: rule },
          finalisedAt: null,
        }),
        JSON.stringify({
          rows: [
            {
              member: u,
              centipoints: null,
              knownCentipoints: 3926,
              status: "pending-data",
              rank: 1,
              players: progressivePlayers,
            },
          ],
        }),
      ],
    );
    const progress = (await standings()).find(
      (r: any) => r.competitionId === publicRound,
    );
    assert.equal(progress.finalised, false);
    assert.equal(progress.rows[0].knownCentipoints, 3926);
    assert.equal(progress.rows[0].centipoints, null);
    assert.equal(progress.rows[0].completedPlayers, 2);
    assert.equal(
      progress.rows[0].lineup.filter((p: any) => p.completed).length,
      2,
    );
    assert.equal(
      progress.rows[0].lineup.filter((p: any) => p.status === "dnp").length,
      1,
    );
    // New optional policy: free gameplay eligibility never issues collectibles.
    const freeRound = randomUUID(),
      freeStream = "beta-real:qa:free:" + freeRound;
    await q("select set_config('request.jwt.claim.sub',$1,false)", [u]);
    const corePlayers = nflSeven.slots.map((s) => ({
      id: randomUUID(),
      position: s.positions[0],
    }));
    for (const p of corePlayers) {
      await q(
        `insert into beta_fantasy.players(id,name,sport,position,team,colour,shirt,first_season) values($1,'Synthetic free Core','nfl',$2,'QA','#123456',1,'2026')`,
        [p.id, p.position],
      );
      await q(
        `insert into sports_feed.free_core_roster values($1,'nfl','2026',$2,clock_timestamp()+interval '10 days','https://example.invalid/qa',$3,true)`,
        [p.id, JSON.stringify([p.position]), "a".repeat(64)],
      );
    }
    await q(
      `insert into beta_fantasy.competitions(id,name,sport,season,round,locks_at,rules,scoring_id,prize) values($1,'FREE CORE QA','nfl','2026',9999,clock_timestamp()+interval '1 day',$2,(select id from beta_fantasy.scoring_rules where version=$3),'No cash prize')`,
      [
        freeRound,
        JSON.stringify({
          lineup_version: nflSeven.version,
          mode: "SALARY_CAP",
          inventory_scope: "invited-nfl-test-v2",
          scoring_version: rule.version,
          free_core_policy: "public-free-core-v1",
        }),
        rule.version,
      ],
    );
    await q("insert into sports_feed.streams(id) values($1)", [freeStream]);
    await q(
      "insert into sports_feed.nfl_rounds(competition_id,stream_id,purpose,fixtures)values($1,$2,'member',$3)",
      [
        freeRound,
        freeStream,
        JSON.stringify([
          {
            fixtureId: freeStream + ":f",
            scheduledAt: new Date(Date.now() + 2 * 86400000).toISOString(),
            playerIds: corePlayers.map((p) => p.id),
          },
        ]),
      ],
    );
    assert.deepEqual(
      (
        await q("select sports_feed.free_core_inventory($1,$2) cards", [
          u,
          freeRound,
        ])
      )[0].cards,
      [],
    );
    await q(
      "update sports_feed.free_core_programmes set enabled=true where sport='nfl'",
    );
    const core = (
      await q("select sports_feed.free_core_inventory($1,$2) cards", [
        u,
        freeRound,
      ])
    )[0].cards;
    assert.equal(core.length, 7);
    const freePicks = nflSeven.slots.map((s, i) => ({
      slot: s.id,
      card: core.find((c: any) => c.player_id === corePlayers[i].id).id,
    }));
    const ownedBefore = (
      await q("select count(*)::int n from beta_fantasy.cards")
    )[0].n;
    assert.equal(
      (await command("seven_enter", freeRound, freePicks, 0)).salary,
      3500000,
    );
    assert.equal(
      (await q("select count(*)::int n from beta_fantasy.cards"))[0].n,
      ownedBefore,
    );
    await q("select set_config('request.jwt.claim.sub',$1,false)", [other]);
    await assert.rejects(command("seven_enter", freeRound, freePicks, 0));
  } finally {
    await pg.close();
  }
});
