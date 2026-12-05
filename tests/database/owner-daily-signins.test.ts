import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("owner report counts committed password sessions by Sydney day, including repeat logins", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema private; create schema auth;
      create role anon; create role authenticated; create role service_role;
      create role docked_app; create role docked_beta_app;
      grant usage on schema private to docked_app, authenticated;
      create table auth.sessions(id int primary key, user_id uuid not null);
      create table auth.mfa_amr_claims(session_id int, created_at timestamptz, authentication_method text,
        primary key(session_id,authentication_method));
      create function private.public_owner_actor() returns uuid language plpgsql as $$
        begin if current_setting('test.owner',true) is distinct from 'yes' then raise exception 'Owner MFA required'; end if; return null; end $$;
    `);
    await db.exec(
      readFileSync(
        "supabase/migrations/20261205102717_owner_daily_signins.sql",
        "utf8",
      ),
    );
    await db.exec(`
      update private.owner_signin_start set started_at='2025-01-01T14:00:00Z';
      insert into private.owner_signin_coverage values ('2025-01-02');
      insert into auth.sessions values
        (1,'00000000-0000-4000-8000-000000000001'),(2,'00000000-0000-4000-8000-000000000001'),
        (3,'00000000-0000-4000-8000-000000000002'),(4,'00000000-0000-4000-8000-000000000002');
      insert into auth.mfa_amr_claims values (1,'2025-01-02T12:00:00Z','password'),
        (2,'2025-01-02T12:59:59Z','password'),(3,'2025-01-02T12:30:00Z','password'),
        (3,'2025-01-02T12:31:00Z','totp'),(4,'2025-01-02T13:00:00Z','password');
      update auth.mfa_amr_claims set created_at=created_at where session_id=2;
      delete from auth.sessions where id=2;
    `);
    await db.exec(`
      begin; insert into auth.sessions values(5,'00000000-0000-4000-8000-000000000002');
      insert into auth.mfa_amr_claims values(5,'2025-01-02T12:59:00Z','password'); rollback;
      set role docked_app;
    `);
    const report =
      "select day::text,users::int,signins::int from private.owner_daily_signins('2025-01-01','2025-01-04')";
    await assert.rejects(db.query(report), /Owner MFA required/);
    await db.exec("set test.owner='yes'");
    assert.deepEqual((await db.query(report)).rows, [
      { day: "2025-01-04", users: 0, signins: 0 },
      { day: "2025-01-03", users: 1, signins: 1 },
      { day: "2025-01-02", users: 2, signins: 3 },
      { day: "2025-01-01", users: null, signins: null },
    ]);
    await assert.rejects(
      db.query("select * from private.owner_signin_daily"),
      /permission denied/,
    );
    await db.exec("reset role; set role authenticated");
    await assert.rejects(db.query(report), /permission denied/);
  } finally {
    await db.close();
  }
});
