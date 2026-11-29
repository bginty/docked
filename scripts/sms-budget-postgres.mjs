/** Disposable LOCAL database only. Does not load credentials or contact providers. */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
const recurring = process.argv.includes("--recurring");
const cleanTransition = recurring || process.argv.includes("--clean-transition");
const container = recurring
    ? process.env.DOCKED_SMS_TEST_CONTAINER
    : cleanTransition
    ? "docked-commercial-restore-20261117e"
    : "docked-batch1-synthetic-20261116",
  database = recurring
    ? "sms_budget_recurring_synthetic"
    : cleanTransition
    ? "sms_budget_clean_20261117"
    : "sms_budget_guard_20261117";
if (cleanTransition) {
  assert.match(container, /^docked-commercial-restore-[0-9]{8}[a-z]$/);
  const inspected = JSON.parse(
    execFileSync("docker", ["inspect", container], {
      encoding: "utf8",
      windowsHide: true,
    }),
  )[0];
  assert.equal(inspected.HostConfig.NetworkMode, "none");
  assert.equal(Object.keys(inspected.HostConfig.PortBindings ?? {}).length, 0);
}
const migration =
  "supabase/migrations/20261116215032_public_sms_budget_guard.sql";
const args = (db) => [
  "exec",
  "-i",
  container,
  "psql",
  "-h",
  cleanTransition ? "/restore" : "127.0.0.1",
  "-X",
  "-qAt",
  "-v",
  "ON_ERROR_STOP=1",
  "-U",
  "postgres",
  "-d",
  db,
];
const query = (s, db = database) =>
  execFileSync("docker", args(db), {
    input: s,
    encoding: "utf8",
    windowsHide: true,
  }).trim();
function concurrent(s) {
  return new Promise((resolve, reject) => {
    const p = spawn("docker", args(database), {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "",
      error = "";
    p.stdout.on("data", (x) => (out += x));
    p.stderr.on("data", (x) => (error += x));
    p.on("error", reject);
    p.on("exit", (c) => (c === 0 ? resolve(out.trim()) : reject(Error(error))));
    p.stdin.end(s);
  });
}
const user = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const fp = (n) => n.toString(16).padStart(64, "0");
const reserve = (w, n, u = n) =>
  `set role docked_app; select sms_delivery.reserve('${w}','${fp(n)}','${user(u)}');`;
const window = (id, budget = 5000, settings = "") =>
  `insert into sms_delivery.windows(id,enabled,starts_at,expires_at,budget_aud_cents,authority_reference,price_evidence_reference) values('${id}',true,now()-interval '1 hour',now()+interval '1 day',${budget},'Synthetic isolated authority; no delivery permitted','Synthetic price ceiling; no provider contact');${settings}`;
let created = false;
const passed = [];
try {
  assert.equal(query("select current_database();", "postgres"), "postgres");
  query(`create database ${database};`, "postgres");
  created = true;
  query(`create schema auth;create table auth.users(id uuid primary key,email_confirmed_at timestamptz,is_anonymous boolean,banned_until timestamptz,deleted_at timestamptz);
 insert into auth.users select ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,now(),false,null,null from generate_series(1,70)i;
 create schema launch_transition;create table launch_transition.accounts(user_id uuid primary key,kind text not null);`);
  const identityGuard = readFileSync(
    "supabase/migrations/20261117001019_clean_commercial_account_transition.sql",
    "utf8",
  ).match(
    /create function launch_transition\.identity_allowed\(u uuid\) returns boolean[\s\S]*?\$\$;/,
  )?.[0];
  assert(identityGuard, "Installed transition identity guard required");
  query(identityGuard);
  query(readFileSync(migration, "utf8"));
  if (recurring) {
    query(readFileSync("supabase/migrations/20261129003908_recurring_verification_sms_budget.sql", "utf8"));
  }
  assert.equal(query("select count(*) from sms_delivery.windows"), "0");
  passed.push("Migration inactive, no window/provider/settings mutations");
  query(window("race", 5000));
  const duplicates = await Promise.all(
    Array.from({ length: 20 }, () => concurrent(reserve("race", 1))),
  );
  assert.equal(duplicates.filter((x) => x === "send").length, 1);
  assert.equal(duplicates.filter((x) => x === "pending").length, 19);
  assert.equal(
    query(
      "select reserved_aud_cents from sms_delivery.windows where id='race'",
    ),
    "100",
  );
  passed.push("20 concurrent identical requests reserve once");
  query(window("cap", 300));
  const capped = await Promise.all(
    Array.from({ length: 20 }, (_, i) => concurrent(reserve("cap", i + 1))),
  );
  assert.equal(capped.filter((x) => x === "send").length, 3);
  assert.equal(
    query("select reserved_aud_cents from sms_delivery.windows where id='cap'"),
    "300",
  );
  passed.push("20 concurrent distinct requests cannot exceed budget");
  query(
    `set role docked_app;select sms_delivery.finish('race','${fp(1)}',false);`,
  );
  assert.equal(query(reserve("race", 1)), "uncertain");
  assert.equal(
    query(
      "select reserved_aud_cents from sms_delivery.windows where id='race'",
    ),
    "100",
  );
  passed.push("Ambiguous failure never replenishes or resends");
  query(window("accepted"));
  assert.equal(query(reserve("accepted", 2)), "send");
  query(
    `set role docked_app;select sms_delivery.finish('accepted','${fp(2)}',true);`,
  );
  assert.equal(query(reserve("accepted", 2)), "accepted");
  assert.equal(query(reserve("accepted", 3, 2)), "denied");
  passed.push("Accepted replay and per-account cooldown");
  for (const [id, extra] of [
    ["off", "enabled=false"],
    ["expired", "expires_at=now()-interval '1 second'"],
    ["future", "starts_at=now()+interval '1 hour'"],
    ["empty", "allowlist='{}'"],
    ["allow", "allowlist=array['" + user(2) + "'::uuid]"],
  ]) {
    query(
      window(
        id,
        5000,
        `update sms_delivery.windows set ${extra} where id='${id}'`,
      ),
    );
    assert.equal(query(reserve(id, 1)), "denied");
  }
  passed.push(
    "Disabled, expired, not-yet-active and non-allowlisted calls denied",
  );
  query(window("auth"));
  query(
    `update auth.users set is_anonymous=true where id='${user(3)}';update auth.users set email_confirmed_at=null where id='${user(4)}';update auth.users set banned_until=now()+interval '1 day' where id='${user(5)}';`,
  );
  for (const n of [3, 4, 5, 71])
    assert.equal(query(reserve("auth", n)), "denied");
  passed.push("Anonymous/unverified/banned/missing users denied");
  query(
    `update auth.users set deleted_at=now() where id='${user(6)}';
     insert into launch_transition.accounts values('${user(7)}','customer'),('${user(8)}','system');`,
  );
  for (const n of [6, 7, 8]) assert.equal(query(reserve("auth", n)), "denied");
  assert.equal(
    query(
      "select reserved_aud_cents from sms_delivery.windows where id='auth'",
    ),
    "0",
  );
  passed.push(
    "Soft-deleted, contained customer and internal QA identities cannot reserve SMS budget",
  );
  const permissions = query(
    "select has_table_privilege('docked_app','sms_delivery.windows','UPDATE'),has_table_privilege('docked_app','sms_delivery.attempts','INSERT'),has_function_privilege('anon','sms_delivery.reserve(text,text,uuid)','EXECUTE'),has_function_privilege('authenticated','sms_delivery.reserve(text,text,uuid)','EXECUTE'),has_function_privilege('service_role','sms_delivery.reserve(text,text,uuid)','EXECUTE');",
  );
  assert.equal(permissions, "f|f|f|f|f");
  passed.push(
    "No customer/service-role hook access; runtime cannot edit budgets or attempts directly",
  );
  query(window("global"));
  for (let n = 10; n < 40; n++)
    assert.equal(query(reserve("global", n)), "send");
  assert.equal(query(reserve("global", 40)), "denied");
  passed.push("Global 30/hour bound enforced inside database lock");
  if (recurring) {
    query(window("public-root"));
    query(`update sms_delivery.windows set starts_at=now()-interval '14 days', expires_at=now()-interval '7 days' where id='public-root';
      insert into sms_delivery.recurring_budgets(root_id,enabled,starts_at,budget_aud_cents,authority_reference,price_evidence_reference)
      select id,true,now()-interval '168 hours 30 seconds',5000,authority_reference,price_evidence_reference from sms_delivery.windows where id='public-root';`);
    for (const n of [3,4,5,6,7,8,71]) assert.equal(query(reserve("public-root",n)), "denied");
    const groups = query(`select has_function_privilege('docked_app','sms_delivery.reserve_bounded(text,text,uuid)','execute'),
      has_function_privilege('docked_app','sms_delivery.finish_bounded(text,text,boolean)','execute'),
      has_table_privilege('docked_app','sms_delivery.recurring_budgets','update'),
      has_function_privilege('authenticated','sms_delivery.reserve(text,text,uuid)','execute');`);
    assert.equal(groups,"f|f|f|f");
    passed.push("Standing policy retains identity filters and restricted permissions");
    query(`insert into sms_delivery.windows(id,recurring_root,enabled,starts_at,expires_at,budget_aud_cents,authority_reference,price_evidence_reference)
      select 'week:prior','public-root',true,starts_at,starts_at+interval '168 hours',5000,authority_reference,price_evidence_reference from sms_delivery.recurring_budgets;
      insert into sms_delivery.attempts(window_id,fingerprint,user_id,reserved_at,state)
      select 'week:prior',lpad(to_hex(i),64,'0'),'${user(55)}',now()-interval '2 days','uncertain' from generate_series(101,148)i;
      insert into sms_delivery.attempts(window_id,fingerprint,user_id,reserved_at,state)
      values ('week:prior','${fp(149)}','${user(56)}',now()-interval '45 seconds','accepted'),
             ('week:prior','${fp(150)}','${user(56)}',now()-interval '168 hours 10 seconds','accepted');
      update sms_delivery.windows set reserved_aud_cents=5000 where id='week:prior';`);
    assert.equal(query(reserve("public-root",149,56)),"accepted");
    assert.equal(query(reserve("public-root",151,56)),"denied");
    const results=await Promise.all(Array.from({length:12},(_,i)=>concurrent(reserve("public-root",200+i,10+i))));
    assert.equal(results.filter(x=>x==="send").length,1);
    assert.equal(results.filter(x=>x==="denied").length,11);
    const winner=results.indexOf("send"), child=query("select id from sms_delivery.windows where recurring_root='public-root' and id<>'week:prior'");
    assert.equal(query(reserve(child,400,42)),"denied");
    assert.equal(query(reserve("public-root",200+winner,10+winner)),"pending");
    assert.equal(query("select reserved_aud_cents from sms_delivery.windows where id='public-root'"),"0");
    passed.push("Rollover generates one bucket, preserves history and enforces rolling cap and cooldown under concurrent claims");
    query("update sms_delivery.recurring_budgets set enabled=false where root_id='public-root'");
    query(`set role docked_app;select sms_delivery.finish('public-root','${fp(200+winner)}',false);`);
    assert.equal(query(`select state from sms_delivery.attempts where window_id='${child}'`),"uncertain");
    assert.equal(query(reserve("public-root",499,42)),"denied");
    query("update sms_delivery.recurring_budgets set enabled=true where root_id='public-root';update sms_delivery.attempts set reserved_at=now()-interval '8 days' where window_id='week:prior'");
    const repeated=await Promise.all(Array.from({length:10},()=>concurrent(reserve("public-root",500,45))));
    assert.equal(repeated.filter(x=>x==="send").length,1);
    assert.equal(repeated.filter(x=>x==="pending").length,9);
    query(`set role docked_app;select sms_delivery.finish('public-root','${fp(500)}',true);`);
    assert.equal(query(reserve("public-root",500,45)),"accepted");
    passed.push("Shutdown preserves in-flight settlement and aged-out reservations replenish rolling capacity; duplicate dispatch blocked");
    console.log(JSON.stringify({checks:passed}));
  } else writeFileSync(
    cleanTransition
      ? "docs/qa/final-public-runtime-20261117/sms-budget-database-tests.json"
      : "docs/qa/final-release-decision-20261117/sms-budget-database-tests.json",
    JSON.stringify(
      {
        at: new Date().toISOString(),
        environment: "disposable local Postgres17 database",
        migration,
        passed,
        concurrentDuplicateRequests: 20,
        concurrentDistinctRequests: 20,
        productionWrites: 0,
        smsSent: 0,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    JSON.stringify({ passed: passed.length, productionWrites: 0, smsSent: 0 }),
  );
} finally {
  if (created) query(`drop database ${database} with (force);`, "postgres");
}
