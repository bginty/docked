import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

test("Owner directory covers incomplete and restricted signups, paginates ties and excludes retired identities", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(`
      create schema private; create schema auth; create schema launch_transition;
      create role anon; create role authenticated; create role service_role; create role docked_beta_app; create role docked_app;
      grant usage on schema private to authenticated,docked_app;
      create table auth.users(id uuid primary key,created_at timestamptz,deleted_at timestamptz,is_anonymous boolean,banned_until timestamptz);
      create table public.profiles(id uuid primary key,disabled_at timestamptz);
      create table private.social_profiles(user_id uuid,handle text,display_name text);
      create table private.owner_customer_restrictions(user_id uuid primary key,restricted_at timestamptz);
      create table launch_transition.accounts(id uuid);
      create function launch_transition.identity_allowed(uuid) returns boolean language sql as $$select not exists(select from launch_transition.accounts where id=$1)$$;
      create function private.public_owner_actor() returns void language plpgsql as $$begin
       if current_setting('fixture.actor',true) is distinct from 'owner-aal2' then raise exception 'Active Owner MFA required'; end if; end$$;
      insert into auth.users select md5(n::text)::uuid,'2026-11-26T01:02:03.123456Z',null,false,null from generate_series(1,26) n;
      update auth.users set deleted_at=now() where id=md5('24')::uuid;
      update auth.users set is_anonymous=true where id=md5('25')::uuid;
      insert into launch_transition.accounts values(md5('26')::uuid);
      insert into public.profiles values(md5('1')::uuid,null);
      insert into private.social_profiles values(md5('1')::uuid,'testhandle','Display Name');
      insert into private.owner_customer_restrictions values(md5('1')::uuid,now());
    `);
    await pg.exec(
      readFileSync(
        "supabase/migrations/20261126081154_owner_member_directory.sql",
        "utf8",
      ),
    );
    const read = (
      q = "",
      before: string | null = null,
      id: string | null = null,
    ) =>
      pg.query<{
        member_id: string;
        joined: string;
        account_status: string;
        has_profile: boolean;
      }>("select * from private.owner_member_directory($1,$2,$3)", [
        q,
        before,
        id,
      ]);
    await pg.exec("set role authenticated");
    await assert.rejects(read(), /permission denied/);
    await pg.exec("reset role; set role docked_app");
    await assert.rejects(read(), /Owner MFA/);
    await pg.exec("set fixture.actor='owner-aal2'");
    await assert.rejects(
      pg.query("select * from auth.users"),
      /permission denied/,
    );
    const { rows: first } = await read();
    assert.equal(first.length, 21);
    const anchor = first[19];
    assert.equal(anchor.joined, "2026-11-26T01:02:03.123456Z");
    const { rows: second } = await read("", anchor.joined, anchor.member_id);
    assert.equal(second.length, 3);
    assert.equal(second[0].member_id, first[20].member_id);
    assert.equal(
      new Set([...first.slice(0, 20), ...second].map((r) => r.member_id)).size,
      23,
    );
    assert.ok(
      first.some(
        (r) => r.account_status === "Setup incomplete" && !r.has_profile,
      ),
    );
    assert.equal((await read("THANDLE")).rows[0].account_status, "Restricted");
    assert.equal((await read("Display Name")).rows.length, 1);
    assert.equal((await read("%")).rows.length, 0);
    await assert.rejects(read("", anchor.joined), /Invalid directory/);
  } finally {
    await pg.close();
  }
});
