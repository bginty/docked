import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import {
  founderReport,
  range,
  type Facts,
} from "../../src/core/founder-report";
import { roundModel, show } from "../../src/core/founder-definitions";
import { signupChannel } from "../../src/core/founder-campaign";

test("zero AUD and referral trends preserve the metric's units", () => {
  assert.equal(show(-0, "AUD"), show(0, "AUD"));
  const f = seed();
  f.people[0].method = "code";
  const [day, , month] = founderReport(f, { period: "last" }).trends;
  assert.equal(day.points[0].values.referred, 100);
  assert.equal(day.points[1].values.referred, null);
  assert.equal(month.points[0].values.referred, 50);
});
const seed = (): Facts => ({
  today: "2027-02-03",
  stamp: "2027-02-03T13:00:00+11:00",
  sports: ["afl", "nfl", "nrl"],
  inbox: [],
  records: [],
  internalTrades: [],
  actions: [],
  excluded: [],
  payments: [],
  opens: [],
  packs: [],
  held: [],
  issues: [],
  wallet: [],
  supply: [],
  teams: [],
  entries: [],
  listings: [],
  swaps: [],
  invites: [],
  people: ["2027-01-01", "2027-01-31"].map((d, i) => ({
    d,
    i,
    country: null,
    region: null,
    disabled: null,
    channel: null,
    platform: null,
    method: null,
    e: d,
    v: d,
  })),
});
const metric = (f: Facts, id: string, period = "last") =>
  founderReport(f, { period }).metrics.find((x) => x.id === id)!.value;
test("Sydney date arithmetic includes both endpoints, leap days and DST", () => {
  assert.deepEqual(range("2028-03-01", "2026-01-01", { period: "last" }), {
    a: "2028-02-01",
    b: "2028-02-29",
    start: "2028-01-01",
    end: "2028-01-31",
    compare: true,
  });
  assert.equal(
    range("2026-10-06", "2026-01-01", { period: "7" }).a,
    "2026-09-30",
  );
  assert.throws(() =>
    range("2026-10-01", "2026-01-01", {
      period: "custom",
      start: "2026-09-31",
      end: "2026-10-01",
    }),
  );
});
test("active users are distinct, exclude login alone, immature cohorts do not dilute returns", () => {
  const f = seed();
  f.actions = [
    { d: "2027-01-31", i: 0, kind: "Market", n: 3 },
    { d: "2027-01-31", i: 1, kind: "Login", n: 1 },
    { d: "2027-01-23", i: 0, kind: "Team", n: 1 },
  ];
  assert.equal(metric(f, "active"), 1);
  assert.equal(metric(f, "day30"), 100);
  assert.equal(metric(f, "week4"), 100);
  assert.equal(metric(f, "opens"), null);
  assert.equal(metric(f, "duration"), null);
  assert.equal(metric(f, "profit"), null);
  f.today = "2027-01-31";
  assert.equal(metric(f, "day30", "month"), null);
});
test("journal signs, internal exclusions, no credit double-count, repeat maturity", () => {
  const f = seed();
  const payment = {
    i: 0,
    d: "2027-01-01",
    cents: 500,
    provider: "apple",
    charge: true,
    tax: null,
    state: "PURCHASED",
    scope: "Customer",
  };
  f.payments = [
    payment,
    { ...payment, d: "2027-01-31" },
    { ...payment, i: 1, d: "2027-01-31" },
    { ...payment, charge: false, cents: -200 },
    { ...payment, i: 50, scope: "Staff and owners" },
  ];
  f.packs = [
    {
      i: 0,
      d: "2027-01-20",
      opened: "2027-01-21",
      price: 500,
      n: 1,
      award: false,
      promo: false,
      referral: false,
      sport: "afl",
      kind: "STANDARD",
    },
  ];
  assert.equal(metric(f, "gross"), 15);
  assert.equal(metric(f, "receipts"), 13);
  assert.equal(metric(f, "repeat"), 100);
  assert.equal(metric(f, "paying"), 2);
  assert.equal(metric(f, "spend"), 500);
  assert.equal(metric(f, "review"), 0);
});
test("owner schedule is month-end clamped and corrections supersede rather than duplicate", () => {
  const f = seed();
  const record = {
    time: f.stamp,
    kind: "expense" as const,
    seq: 1,
    data: {
      start: "2026-12-31",
      frequency: "monthly",
      category: "Hosting",
      channel: "Unknown",
      cost: 5,
    },
  };
  f.records = [
    record,
    { ...record, seq: 2, data: { ...record.data, cost: 7, replaces: 1 } },
  ];
  assert.equal(metric(f, "cost"), 7);
  assert.equal(metric(f, "profit"), null);
  f.today = "2027-03-01";
  assert.equal(metric(f, "cost"), 7);
});
test("missing growth channels and immature results stay unknown, goals never create actuals", () => {
  const f = seed();
  const r = founderReport(f, { period: "last", month: "2027-03" });
  assert.equal(r.targets.find((t) => t.metric === "active")!.target, 600);
  assert.equal(r.targets[0].actual, null);
  assert.equal(r.targets[0].status, "Upcoming");
  assert.equal(metric(f, "paidCost"), null);
  assert.equal(
    signupChannel(new URLSearchParams("utm_source=google")),
    "Unknown",
  );
  assert.equal(
    signupChannel(new URLSearchParams("utm_source=google&utm_medium=cpc")),
    "Google Ads",
  );
});
test("scenario allocates 100 percent and reports percentage points of dilution", () => {
  assert.deepEqual(roundModel(800, 200, 70), {
    post: 1000,
    investor: 20,
    remaining: 56,
    dilution: 14,
    others: 24,
  });
  assert.equal(roundModel(10, 20, 105), null);
});
test("owner exports use whitelisted tables and facts do not leave the server", () => {
  const f = seed();
  Object.assign(f.people[0], {
    email: "redacted@example.invalid",
    name: "not-a-report-field",
    phone: "secret-phone",
  });
  const r = JSON.stringify(founderReport(f, { period: "last" }));
  assert.doesNotMatch(
    r,
    /example.invalid|secret-phone|not-a-report-field|"people":/,
  );
  const sql = readFileSync(
    "supabase/migrations/20261218084511_founder_intelligence.sql",
    "utf8",
  );
  assert.equal((sql.match(/private.public_owner_actor\(\)/g) ?? []).length, 2);
  assert.equal((sql.match(/enable row level security/g) ?? []).length, 4);
  assert.match(sql, /w.locks_at<=now\(\)/);
  assert.doesNotMatch(sql, /grant execute on function private.founder_facts/);
});
