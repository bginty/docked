import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { StoreTestInbox } from "../src/server/store-test-inbox";
import { assertAppleReviewAccess } from "../src/server/apple-review-access";
import { CreditsSandboxStore } from "../src/server/credits-sandbox-store";
import { wallet } from "../src/core/credits-sandbox";
import type { StoreReceipt } from "../src/server/store-purchase-verification";

async function run() {
  const url = new URL(process.env.COMMERCIAL_ACCEPTANCE_DB ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/commercial_acceptance");
  const admin = postgres(url.href, { max: 1, onnotice: () => {} });
  const password = randomBytes(32).toString("hex");
  url.username = "docked_apple_review";
  url.password = password;
  const db = postgres(url.href, { max: 3, onnotice: () => {} });
  try {
    const ddl = execFileSync(
      process.execPath,
      ["--import", "tsx", "scripts/prepare-apple-review-database.ts"],
      { encoding: "utf8" },
    );
    await admin.unsafe(ddl);
    await admin.unsafe(
      `alter role docked_apple_review login password '${password}'`,
    );
    await admin.unsafe(
      "create schema commercial_billing; create table commercial_billing.protected_cards(id int)",
    );
    const id = randomUUID(),
      binding = randomUUID(),
      session = randomUUID();
    const email = "reviewer@example.invalid";
    const versions = { terms: "terms-v1", privacy: "privacy-v1" };
    await admin.unsafe(`create schema private; create schema auth;
      create table public.profiles(id uuid primary key,disabled_at timestamptz,country text,age_attested boolean,state text,accepted_version text);
      create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean,banned_until timestamptz);
      create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
      create view private.runtime_auth_users as select * from auth.users;
      create view private.runtime_auth_sessions as select * from auth.sessions;
      create table private.roles(user_id uuid);
      create table private.consent_events (user_id uuid,purpose text,granted boolean,version text,id bigserial,created_at timestamptz default now());
      create table private.region_policies (country text,state text,effective_from timestamptz,effective_to timestamptz,id serial,approved boolean,
        minimum_age integer,preview_community_only boolean,review_at timestamptz);
      create function private.public_phone_verified(uuid) returns boolean language sql as 'select true';
      create function private.commercial_transition_status(uuid) returns jsonb language sql as $$select jsonb_build_object('commercialReady',true,'allowed',true)$$;`);
    await admin`insert into public.profiles values(${id},null,'AU',true,'NSW',${versions.terms})`;
    await admin`insert into private.region_policies values('AU','NSW',now()-interval '1 day',now()+interval '1 day',default,true,18,false,now()+interval '1 day')`;
    await admin`insert into private.consent_events(user_id,purpose,granted,version) values(${id},'privacy',true,${versions.privacy})`;
    await admin`insert into auth.users values(${id},${email},now(),false,null)`;
    await admin`insert into auth.sessions values(${session},${id},null)`;
    const allow = async (tx: Sql, receipt: StoreReceipt, member: string) => {
      if (receipt.provider !== "apple") throw Error("Sandbox reviewer denied");
      await assertAppleReviewAccess(admin, tx, {
        member,
        email,
        session,
        purpose: "attended",
        ...versions,
      });
    };
    const inbox = new StoreTestInbox(
      { appleReviewWallet: db, authorize: allow },
      randomBytes(32),
    );
    const docStore = new CreditsSandboxStore(
      db,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      "apple_review_sandbox",
    );
    const receipt: StoreReceipt = {
      provider: "apple",
      environment: "test",
      state: "PURCHASED",
      key: "200000012345678",
      account: binding,
      product: {
        version: "fixture-v1",
        scope: "account",
        id: "au.com.docked.credits700.v1",
        credits: 700,
      },
    };
    const purchase = () => inbox.accept(receipt, id, binding, receipt.key);
    await inbox.assertReady();
    await assert.rejects(purchase, /denied/);
    await assert.rejects(
      db`select * from commercial_billing.protected_cards`,
      /permission denied/,
    );
    await assert.rejects(
      admin`insert into apple_review_sandbox.control values(true,${id},now(),now()+interval '3 hours','attended')`,
      /check constraint/,
    );
    await admin`insert into apple_review_sandbox.control values(true,${id},now(),now()+interval '6 days','app-review')`;
    await assert.rejects(purchase, /denied/);
    await db.begin(async (tx) =>
      assertAppleReviewAccess(admin, tx as unknown as Sql, {
        member: id,
        email,
        session,
        purpose: "app-review",
        ...versions,
      }),
    );
    await admin`update apple_review_sandbox.control set opens_at=now(),closes_at=now()+interval '2 minutes',purpose='attended'`;
    await db.begin(async (tx) => allow(tx as unknown as Sql, receipt, id));
    const deployment = "dpl_0123456789abcdef01234567";
    await admin`update apple_review_sandbox.control set deployment_id=${deployment}`;
    await assert.rejects(purchase, /denied/);
    const grant = (pinned: string) =>
      db.begin(async (tx) =>
        assertAppleReviewAccess(admin, tx as unknown as Sql, {
          member: id,
          email,
          session,
          purpose: "attended",
          deployment: pinned,
          ...versions,
        }),
      );
    await grant(deployment);
    await assert.rejects(grant("dpl_abcdef0123456789abcd"), /denied/);
    await assert.rejects(
      db`update apple_review_sandbox.control set deployment_id=null`,
      /permission denied/,
    );
    await admin`update apple_review_sandbox.control set deployment_id=null`;
    await admin`update auth.sessions set user_id=${randomUUID()}`;
    await assert.rejects(purchase, /denied/);
    await admin`update auth.sessions set user_id=${id},not_after=now()-interval '1 second'`;
    await assert.rejects(purchase, /denied/);
    await admin`delete from auth.sessions`;
    await assert.rejects(purchase, /denied/);
    await admin`insert into auth.sessions values(${session},${id},null)`;
    await admin`insert into private.roles values(${id})`;
    await assert.rejects(purchase, /denied/);
    await admin`delete from private.roles`;
    await admin`update public.profiles set disabled_at=now()`;
    await assert.rejects(purchase, /denied/);
    await admin`update public.profiles set disabled_at=null`;
    await admin`insert into private.consent_events(user_id,purpose,granted,version) values(${id},'privacy',false,${versions.privacy})`;
    await assert.rejects(purchase, /denied/);
    await admin`insert into private.consent_events(user_id,purpose,granted,version) values(${id},'privacy',true,${versions.privacy})`;
    assert.equal(wallet(await docStore.read(), id).available, 0);
    await assert.rejects(
      db`update apple_review_sandbox.control set closes_at=closes_at+interval '1 minute'`,
      /permission denied/,
    );
    await Promise.all([purchase(), purchase(), purchase()]);
    assert.equal(wallet(await docStore.read(), id).available, 700);
    await assert.rejects(() =>
      inbox.accept(receipt, randomUUID(), binding, receipt.key),
    );
    await inbox.accept(
      { ...receipt, state: "REVOKED" },
      id,
      binding,
      receipt.key,
    );
    assert.equal(wallet(await docStore.read(), id).available, 0);
    await purchase();
    assert.equal(wallet(await docStore.read(), id).available, 0);
    assert.equal(
      (
        await db`select count(*)::int n from apple_review_sandbox.store_events`
      )[0].n,
      2,
    );
    await admin`delete from apple_review_sandbox.control`;
    await assert.rejects(purchase, /denied/);
    console.log(
      "Passed separate role and schema, independent purpose/duration, expired/absent grant, revoked/expired/cross-member sessions, disabled profile, staff exclusion, no credit after denial, rejected self-extension, atomic triple replay, wrong reviewer, refund, stale replay and closed window.",
    );
  } finally {
    await Promise.all([db.end(), admin.end()]);
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
