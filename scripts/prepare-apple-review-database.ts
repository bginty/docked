import { readFileSync } from "node:fs";
import { initialMemberTestCredits } from "../src/core/member-test-wallet";

// Render only. The operator provisions this once, on the separate Preview project.
// Creating an empty grant table and a NOLOGIN role leaves every session disabled.
const schema = "apple_review_sandbox";
const role = "docked_apple_review";
const ddl = ["sandbox/credits.sql", "sandbox/store-billing.sql"].map((file) =>
  readFileSync(file, "utf8").replaceAll("credits_sandbox", schema),
);
const seed = JSON.stringify(initialMemberTestCredits()).replaceAll("'", "''");
const privileges = {
  state: "select, update",
  history: "select, insert",
  journal: "select, insert",
  lines: "select, insert",
  store_receipts: "select, insert, update",
  store_events: "select, insert",
  store_outbox: "select, update",
};
const policies = Object.entries(privileges).map(
  ([table, rights]) =>
    `grant ${rights} on ${schema}.${table} to ${role};\ncreate policy scoped_review on ${schema}.${table} for all to ${role} using(true) with check(true);`,
);
console.log(
  [
    "begin;",
    `create role ${role} nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls;`,
    ...ddl,
    `alter table ${schema}.store_receipts add check(provider='apple');`,
    `insert into ${schema}.state(id,revision,document) values(true,0,'${seed}'::jsonb);`,
    `create table ${schema}.control(id boolean primary key check(id), member_id uuid not null, opens_at timestamptz not null, closes_at timestamptz not null, purpose text not null default 'attended' check(purpose in ('attended','app-review')), deployment_id text check(deployment_id ~ '^dpl_[A-Za-z0-9]{16,64}$'), check(closes_at>opens_at and closes_at<=opens_at+case purpose when 'app-review' then interval '7 days' else interval '2 hours' end));`,
    `alter table ${schema}.control enable row level security;`,
    `grant usage on schema ${schema} to ${role};`,
    ...policies,
    // PostgreSQL requires an UPDATE privilege to take a FOR SHARE row lock. The
    // single true key is the sole updateable column; window and member are immutable to this login.
    `grant select, update(id) on ${schema}.control to ${role};`,
    `create policy review_control on ${schema}.control for select to ${role} using(true);`,
    `create policy review_control_lock on ${schema}.control for update to ${role} using(true) with check(id);`,
    "commit;",
  ].join("\n"),
);
