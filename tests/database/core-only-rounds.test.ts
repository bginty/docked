import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { approvedAustralianPrizes } from "../../src/core/approved-australian-rules";
import { aflConfiguration, nrlConfiguration } from "../../src/core/sport-configuration";
import { multiSportDatabase } from "../fixtures/multi-sport-db";

for (const league of [aflConfiguration, nrlConfiguration]) {
  test(league.id + " Core Only enforces rarity on round entry and inherits its own pack schedule", async () => {
    // Replay the competition baseline and its new migration. The wallet uses a separate schema fixture.
    const db = await multiSportDatabase(league, false, undefined, true, false,
      name => name < "20261205035005" || name.endsWith("_core_only_competition.sql") || name.endsWith("_core_weekly_top_ten.sql"));
    try {
      const sport = league.id as "afl" | "nrl";
      const newRound = randomUUID();
      const source = db.rounds.OPEN1;
      await db.q(`insert into beta_fantasy.competitions(id,name,sport,season,round,locks_at,rules,scoring_id,prize)
        select $1,'Core Only',sport,season,round,locks_at,
          (rules - 'round_reward_policy') || '{"mode":"CORE_ONLY"}'::jsonb,scoring_id,prize
        from beta_fantasy.competitions where id=$2`, [newRound, source]);
      const expected = approvedAustralianPrizes(sport, "CORE_ONLY");
      const [round] = await db.q("select rules from beta_fantasy.competitions where id=$1", [newRound]);
      assert.deepEqual(round.rules.round_reward_policy, expected);
      assert.equal(round.rules.round_reward_policy.active, false);
      await db.q("insert into beta_private.roles(user_id,role) values($1,'owner')", [db.user]);
      for (const item of expected.items) {
        await db.q("insert into credits_sandbox.pack_configuration values($1,$2) on conflict do nothing",
          [item.productVersion, { sport }]);
      }
      await db.q("select beta_fantasy.save_prize_schedule($1,'weekly',$2,false,0,'Core pack prizes')", [newRound, expected.items]);
      const [plan] = await db.q("select draft,published from beta_fantasy.prize_schedules where competition_id=$1", [newRound]);
      assert.deepEqual(plan.draft, expected.items);
      assert.equal(plan.published, null);
      await assert.rejects(db.q("select beta_fantasy.save_prize_schedule($1,'weekly',$2,true,1,'Activation check')",
        [newRound, expected.items]), /tie policy/);
      await db.q(`insert into sports_feed.sport_rounds(competition_id,sport,fixtures)
        select $1,sport,fixtures from sports_feed.sport_rounds where competition_id=$2`, [newRound, source]);
      const cards = structuredClone(db.inventories[db.user]);
      const picks = db.config.slots.map((slot, i) => ({ slot: slot.id, card: cards[i].id }));
      const updateCards = () => db.q("update sports_feed.sport_sandbox_inventory set cards=$1 where user_id=$2 and sport=$3",
        [JSON.stringify(cards), db.user, sport]);
      cards[0].tier = "LEGENDARY";
      await updateCards();
      const [pool] = await db.q("select sports_feed.lineup_inventory($1,$2) cards", [db.user, newRound]);
      assert.ok(pool.cards.length > 0);
      assert.ok(pool.cards.every((c: { tier: string }) => c.tier === "CORE"));
      await assert.rejects(db.command("seven_enter", newRound, picks, 0), /ineligible|unavailable|card|position/i);
      cards[0].tier = "CORE";
      await updateCards();
      await db.command("seven_enter", newRound, picks, 0);
      const [entry] = await db.q("select snapshot from beta_fantasy.entries where competition_id=$1 and user_id=$2", [newRound, db.user]);
      assert.equal(entry.snapshot.length, db.config.slots.length);
      assert.ok(entry.snapshot.every((c: { tier: string }) => c.tier === "CORE"));
    } finally {
      await db.pg.close();
    }
  });
}
