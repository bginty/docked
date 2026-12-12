import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { approvedAustralianLineup } from "../../src/core/approved-australian-rules";
import { autoSelect } from "../../src/core/lineup-auto-select";
import { gridironTestDb } from "../fixtures/gridiron-round-database";

test("Core Only accepts eligible owned Core copies, isolates formats and filters auto fill", async () => {
  const db = await gridironTestDb();
  try {
    const migration = await readFile("supabase/migrations/20261212103421_core_only_competition.sql", "utf8");
    await db.exec("alter table public_gameplay.personal_teams add constraint personal_teams_mode_check check(mode in ('OPEN','SALARY_CAP'))");
    await db.exec(migration.split("create or replace function sports_feed.lineup_inventory")[0]);
    const member = randomUUID();
    const pack = randomUUID();
    await db.query("select set_config('test.member',$1,false)", [member]);
    await db.query("insert into commercial_billing.packs values ($1,now())", [pack]);
    for (const sport of ["afl", "nrl"] as const) {
      const cfg = approvedAustralianLineup(sport);
      const slot = cfg.slots[0];
      await db.query("insert into public_gameplay.sports values($1,true,true)", [sport]);
      await db.query("insert into beta_fantasy.lineup_configurations values($1,$2)", [cfg.version, JSON.stringify(cfg)]);
      const inventory = [];
      for (const tier of ["CORE", "RARE"] as const) {
        const id = randomUUID(), definition = randomUUID(), player = randomUUID();
        await db.query("insert into commercial_billing.definitions values ($1,$2,$3,$4,$5)", [
          definition, player, sport, tier, JSON.stringify({ name: tier, position: slot.positions[0] }),
        ]);
        await db.query("insert into commercial_billing.cards values ($1,$2,false,1,$3,$4)", [id, member, definition, pack]);
        inventory.push({ id, player_id: player, tier, position: slot.positions[0], sport,
          status: "active", listed: false, value: tier === "RARE" ? 100 : 1 });
      }
      const [core, rare] = inventory;
      const save = async (mode: string, card: string, revision: number) =>
        db.query("select public_gameplay.personal_team($1,$2,$3,$4)", [sport, mode, revision, JSON.stringify([{ slot: slot.id, card }])]);
      const read = async (mode: string) =>
        (await db.query<{ team: { cards: { id: string }[]; selections: { card: string }[]; revision: number } }>(
          "select public_gameplay.personal_team($1,$2,null,null) team", [sport, mode])).rows[0].team;
      assert.deepEqual((await read("CORE_ONLY")).cards.map(c => c.id), [core.id]);
      assert.deepEqual(autoSelect(inventory, "CORE_ONLY", [], cfg).picks.map(p => p.card), [core.id]);
      await assert.rejects(save("CORE_ONLY", rare.id, 0), /Invalid cards/);
      await save("CORE_ONLY", core.id, 0);
      await assert.rejects(save("CORE_ONLY", rare.id, 1), /Invalid cards/);
      assert.equal((await read("CORE_ONLY")).revision, 1);
      assert.equal((await read("CORE_ONLY")).selections[0].card, core.id);
      await assert.rejects(save("OPEN", core.id, 0), /Copy used/);
      await save("OPEN", rare.id, 0);
      assert.equal((await read("OPEN")).selections[0].card, rare.id);
      assert.deepEqual((await read("SALARY_CAP")).selections, []);
      await db.query("insert into commercial_billing.listings values($1,'OPEN')", [core.id]);
      assert.deepEqual((await read("CORE_ONLY")).selections, []);
    }
    await assert.rejects(db.query("select public_gameplay.personal_team('nfl','CORE_ONLY',null,null)"), /unavailable/);
  } finally {
    await db.close();
  }
});
