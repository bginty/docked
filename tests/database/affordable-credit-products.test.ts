import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres from "postgres";

import { CommercialLedger } from "../../src/server/commercial-ledger";

import test from "node:test";
import { commercialTestDatabase } from "../fixtures/commercial-test-db";
import {
  commercialPack,
  commercialPolicyVersion,
  commercialProducts,
  type CommercialReceipt,
} from "../../src/core/commercial-billing";
import { rarityRule } from "../../src/core/card-rarity";
const commercialTestUrl =
  process.env.COMMERCIAL_RECEIPTS_TEST_DB || process.env.AUSTRALIAN_SALARY_TEST_DB;

test("Affordable credit receipts against the current commercial schema", async () => {
  const d = await commercialTestDatabase(commercialTestUrl);
  const url = new URL(commercialTestUrl!);
  assert.equal(url.hostname, "127.0.0.1");
  assert(d.native);
  const native = d.native;
  url.pathname = "/" + (await native`select current_database() name`)[0].name;
  const sql = postgres(url.href, { max: 8, onnotice: () => {} });
  try {
    const member = randomUUID(),
      authorize = async () => {};
    const ledger = new CommercialLedger(sql, "acceptance", {
      active: "local",
      values: { local: randomBytes(32) },
    });
    await native`update commercial_billing.control set environment='acceptance',sales_enabled=true,issuance_enabled=true,transfers_enabled=true,policy_version=${commercialPolicyVersion},approvals=${native.json({ ...Object.fromEntries(["owner", "legal", "googlePlay", "privacy", "retention", "refundRecovery", "playerRights", "supplyReconciliation"].map((k) => [k, "ISOLATED FIXTURE ONLY"])), validUntil: "2099-01-01T00:00:00Z", withdrawals: false, prizes: false, paidEntry: false, nba: false })}`;
    for (let n = 0; n < 12; n++) {
      const player = randomUUID();
      for (const rarity of ["RARE", "ELITE", "ULTRA_RARE", "LEGENDARY", "ICON"])
        await native`insert into commercial_billing.definitions(player_id,sport,rarity,lifetime_cap,approved,rights_reference,snapshot)values(${player},'nfl',${rarity},${rarityRule(rarity).lifetimeCap!},true,'ISOLATED FIXTURE ONLY',${native.json({ name: "Synthetic " + n, team: "TEST", position: "QB", season: "ISOLATED", verifiedJerseyNumber: null, colour: "#123456", status: "active", synthetic: true })})`;
    }
    let seq = 0;
    function receipt(credits = 4900) {
      const token = `isolated-commercial-fixture-${++seq}`,
        product = commercialProducts.find((p) => p.credits === credits)!;
      const r: CommercialReceipt = {
        key: createHash("sha256")
          .update("docked.fantasy\0" + token)
          .digest("hex"),
        account: "a".repeat(64),
        environment: "acceptance",
        product,
        state: "PURCHASED",
        paid: true,
        consumed: false,
        orderId: `GPA.0000-0000-${seq}`,
        grossCents: product.audCents,
        taxCents: null,
        refundedCents: 0,
        providerAt: new Date().toISOString(),
      };
      return { r, token };
    }
    const accept = (x: ReturnType<typeof receipt>, who = member) =>
      ledger.accept(x.r, who, x.token, authorize);
    const refund = async (x: ReturnType<typeof receipt>, who = member) => {
      x.r = {
        ...x.r,
        state: "REVOKED",
        refundedCents: x.r.grossCents!,
        providerAt: new Date().toISOString(),
      };
      return accept(x, who);
    };
    const migration = readFileSync(
      "supabase/migrations/20261121062000_affordable_credit_products.sql",
      "utf8",
    );
    await sql.unsafe(migration);
    await sql.unsafe(migration);
    for (const credits of [700, 1900]) {
      const customer = randomUUID();
      const order = receipt(credits);
      assert(
        !(await ledger.checkout(customer, authorize)).some(
          (p) => p.id === order.r.product.id,
        ),
      );
      await assert.rejects(accept(order, customer));
      await sql`update commercial_billing.products set approved=true where id=${order.r.product.id}`;
      assert(
        (await ledger.checkout(customer, authorize)).some(
          (p) => p.id === order.r.product.id && p.credits === credits,
        ),
      );
      await Promise.all([accept(order, customer), accept(order, customer)]);
      assert.equal((await ledger.wallet(customer)).balance, credits);
      const family = credits === 700 ? "STANDARD" : "PREMIUM";
      const size = credits === 700 ? 9 : 3;
      const offer = commercialPack("nfl", family, size);
      const selection = {
        sport: "nfl",
        family,
        size,
        configurationHash: offer.configurationHash,
        confirmed: true,
      } as const;
      const req = randomUUID();
      const result = await ledger.buyPack(customer, req, selection, authorize);
      assert.equal(
        (await ledger.buyPack(customer, req, selection, authorize)).id,
        result.id,
      );
      assert.equal(
        (await ledger.openPack(customer, result.id, authorize)).cards.length,
        size,
      );
      assert.equal((await ledger.wallet(customer)).balance, 0);
      await refund(order, customer);
      await refund(order, customer);
      const holds =
        await sql`select exposure_credits from commercial_billing.recovery_cases where receipt=${order.r.key}`;
      assert.equal(holds.length, 1);
      assert.equal(Number(holds[0].exposure_credits), credits);
    }
  } finally {
    await sql.end();
    await d.pg.close();
  }
});
