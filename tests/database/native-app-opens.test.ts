import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import {
  openConsentQuery,
  setOpenConsentQuery,
  recordOpenQuery,
  countOpensQuery,
} from "../../src/server/native-app-open-queries";

test("real app-open migration and queries enforce consent, deduplicate opens and count Sydney dates", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(`create role anon; create role authenticated; create role docked_app;
      create schema private;
      grant usage on schema private to anon, authenticated, docked_app;
      create table private.consent_events(id uuid primary key default gen_random_uuid(), user_id uuid,
        purpose text not null, granted boolean not null, version text not null, actor text not null,
        created_at timestamptz not null default now());
      grant select,insert on private.consent_events to docked_app;`);
    await pg.exec(
      await readFile(
        "supabase/migrations/20261207002530_native_app_open_counts.sql",
        "utf8",
      ),
    );
    await pg.exec("set role docked_app");
    const member = randomUUID(),
      other = randomUUID(),
      event = randomUUID();
    const day = "(now() at time zone 'Australia/Sydney')::date";
    const dates = await pg.query<{ today: string; yesterday: string }>(
      `select (${day})::text today, ((${day}) - 1)::text yesterday`,
    );
    const { today, yesterday } = dates.rows[0];
    const total = async (from: string, to: string) =>
      (await pg.query<{ total: string }>(countOpensQuery, [from, to])).rows[0]
        .total;
    assert.equal((await pg.query(openConsentQuery, [member])).rows.length, 0);
    await pg.query(recordOpenQuery, [member, event]);
    assert.equal(await total(today, today), "0");
    await pg.query(setOpenConsentQuery, [member, true, "test"]);
    await pg.query(setOpenConsentQuery, [member, true, "test"]);
    await pg.query(recordOpenQuery, [member, event]);
    await pg.query(recordOpenQuery, [member, event]);
    await pg.query(recordOpenQuery, [member, randomUUID()]);
    await pg.query(recordOpenQuery, [other, randomUUID()]);
    await pg.query(setOpenConsentQuery, [member, false, "test"]);
    await pg.query(recordOpenQuery, [member, randomUUID()]);
    assert.equal(await total(today, today), "2");
    assert.equal(await total(yesterday, yesterday), "0");
    assert.equal(await total(yesterday, today), "2");
    assert.deepEqual(
      (
        await pg.query(
          "select purpose,granted from private.consent_events order by created_at",
        )
      ).rows,
      [
        { purpose: "native_app_opens", granted: true },
        { purpose: "native_app_opens", granted: false },
      ],
    );
    assert.deepEqual(
      (
        await pg.query("select * from private.native_app_opens limit 1")
      ).fields.map((f) => f.name),
      ["open_id", "sydney_day"],
    );
    await assert.rejects(
      pg.query("update private.native_app_opens set sydney_day=current_date"),
      /permission denied/,
    );
    await assert.rejects(
      pg.query(
        "insert into private.native_app_opens values(gen_random_uuid(),current_date-1)",
      ),
      /permission denied/,
    );
    await pg.query(setOpenConsentQuery, [other, false, "test"]);
    await pg.query(setOpenConsentQuery, [other, false, "test"]);
    assert.deepEqual((await pg.query(openConsentQuery, [other])).rows, [
      { granted: false },
    ]);
    assert.equal(
      (
        await pg.query(
          "select id from private.consent_events where user_id=$1",
          [other],
        )
      ).rows.length,
      1,
    );
    await pg.query(recordOpenQuery, [other, randomUUID()]);
    assert.equal(await total(today, today), "2");
    for (const role of ["anon", "authenticated"]) {
      await pg.exec("reset role; set role " + role);
      await assert.rejects(
        pg.query("select * from private.native_app_opens"),
        /permission denied/,
      );
      await assert.rejects(
        pg.query(
          "insert into private.native_app_opens(open_id) values(gen_random_uuid())",
        ),
        /permission denied/,
      );
    }
  } finally {
    await pg.close();
  }
});
