import {
  channels,
  goals,
  modes,
  sports,
  type Goal,
  type Audit,
  type Dispatch,
  type Delivery,
  type Filter,
  type Table,
  type Unit,
  type Value,
  type Metric,
  type Closing,
} from "./founder-definitions";
type Row = { d: string; i: number };
type Person = Row & {
  e: string | null;
  v: string | null;
  country: string | null;
  region: string | null;
  disabled: string | null;
  method: string | null;
  channel: string | null;
  platform: string | null;
};
type Game = { i: number; sport: string; mode: string };
type Listed = Row & {
  sport: string;
  rarity: string;
  sold: string | null;
  fee: number;
  state: string;
};
// Member ordinals are local to a single server snapshot. Never return them in a component prop.
export type Facts = {
  today: string;
  stamp: string;
  people: Person[];
  excluded: { scope: string; d: string; n: number }[];
  payments: (Row & {
    scope: string;
    tax: number | null;
    charge: boolean;
    cents: number;
    state: string;
    provider: string;
  })[];
  opens: { d: string; n: number }[];
  actions: (Row & { kind: string; n: number })[];
  packs: (Row & {
    kind: string;
    sport: string;
    opened: string | null;
    price: number;
    n: number;
    award: boolean;
    promo: boolean;
    referral: boolean;
  })[];
  issues: (Row & { n: number; sport: string; rarity: string })[];
  held: { i: number; sport: string; n: number }[];
  wallet: { i: number; paid: boolean; n: number }[];
  supply: {
    sport: string;
    rarity: string;
    remaining: number | null;
    issued: number;
  }[];
  listings: (Listed & {
    buyer: number | null;
    price: number;
    hours: number | null;
  })[];
  swaps: (Listed & { other: number })[];
  invites: { d: string; n: number; joined: number }[];
  teams: Game[];
  entries: (Game &
    Row & {
      season: number;
      week: number;
      opener: boolean | null;
      early: boolean;
    })[];
  internalTrades: {
    d: string;
    kind: string;
    n: number;
    volume: number | null;
    fees: number;
  }[];
  sports: string[];
  records: Audit[];
  inbox: Dispatch[];
};
const day = 86400000;
const move = (d: string, n: number) =>
  new Date(Date.parse(d) + n * day).toISOString().slice(0, 10);
const dist = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / day;
const valid = (v?: string): v is string =>
  !!v &&
  /^20\d\d-\d\d-\d\d$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  move(v, 0) === v;
const first = (s: string) => s.slice(0, 7) + "-01";
const next = (s: string) => first(move(first(s), 32));
const monday = (d: string) => move(d, -((new Date(d).getUTCDay() + 6) % 7));
const sum = <T>(a: T[], f: (x: T) => number) => a.reduce((s, x) => s + f(x), 0);
const count = (a: { n: number }[]) => sum(a, (x) => x.n);
const ids = (a: { i: number }[]) => new Set(a.map((x) => x.i));
const uniq = (a: { i: number }[]) => ids(a).size;
const ratio = (n: number, d: number, scale = 100) =>
  d ? (n * scale) / d : null;
const gross = (a: { cents: number }[]) => sum(a, (x) => x.cents) / 100;
function group<T>(a: T[], fn: (x: T) => string) {
  const g = new Map<string, T[]>();
  for (const x of a) {
    const k = fn(x);
    if (!g.has(k)) g.set(k, []);
    g.get(k)!.push(x);
  }
  return Array.from(g).sort(([k], [l]) => k.localeCompare(l));
}
export function range(today: string, earliest: string, q: Filter) {
  const p = q.period || "30";
  let b =
    p === "yesterday"
      ? move(today, -1)
      : p === "last"
        ? move(first(today), -1)
        : today;
  let a =
    p === "month" || p === "last"
      ? first(b)
      : p === "year"
        ? b.slice(0, 4) + "-01-01"
        : p === "all"
          ? earliest
          : move(
              b,
              1 -
                (({ "7": 7, "30": 30, "90": 90 } as Record<string, number>)[
                  p
                ] || 1),
            );
  if (p === "custom") {
    if (
      !valid(q.start) ||
      !valid(q.end) ||
      q.start > q.end ||
      q.end > today ||
      q.start < "2020-01-01"
    )
      throw Error("Invalid reporting dates");
    a = q.start;
    b = q.end;
  }
  const end = move(a, -1),
    start = p === "last" ? first(end) : move(end, -dist(a, b));
  return { a, b, start, end, compare: p !== "all" && end >= earliest };
}
function atMonth(d: string, m: string) {
  return (
    m +
    "-" +
    String(Math.min(+d.slice(8), +move(next(m), -1).slice(8))).padStart(2, "0")
  );
}
function channel(p: Person) {
  return channels.find((c) => c === p.channel) ?? "Unknown";
}
function device(p: Person) {
  return ["iOS", "Android", "Web"].find((c) => c === p.platform) ?? "Unknown";
}
function score(
  metric: Goal,
  actual: Value,
  target: Value,
  month: string,
  today: string,
) {
  const low = metric === "paidCost" || metric === "payback",
    rate = ["share", "week4", "conversion", "repeat", "referred"].includes(
      metric,
    );
  const days = dist(month, next(month)),
    elapsed = Math.max(0, Math.min(days, dist(month, today) + 1)),
    left = days - elapsed;
  const have = target != null && actual != null && elapsed > 0;
  const achieved =
    have &&
    (low
      ? metric === "paidCost"
        ? actual < target
        : actual <= target
      : actual >= target);
  const gap = have ? Math.max(0, (target - actual) * (low ? -1 : 1)) : null;
  const progress = have
    ? low
      ? actual === 0
        ? 100
        : (100 * target) / actual
      : (100 * actual) / target
    : null;
  const pace = gap != null && left && !low && !rate ? gap / left : null;
  const status = !elapsed
    ? "Upcoming"
    : target == null
      ? "No target"
      : !have
        ? "No result"
        : achieved
          ? "Achieved"
          : !low && !rate && progress! >= (100 * elapsed) / days
            ? "On track"
            : "Behind";
  return { metric, actual, target, progress, pace, gap, status };
}
export function founderReport(input: Facts, q: Filter = {}) {
  const f = { ...input };
  for (const k of Object.keys(f) as (keyof Facts)[])
    if (f[k] == null) Object.assign(f, { [k]: [] });
  const records = f.records ?? [],
    today = f.today,
    earliest = f.people.map((x) => x.d).sort()[0] ?? today;
  const period = range(today, earliest, q),
    { a, b } = period;
  if (b < earliest) throw Error("Insufficient historical data");
  const month = valid(q.month + "-01") ? q.month + "-01" : first(b);
  const segment = !!(q.platform || q.source),
    sport = !!q.sport;
  const everyone = f.people.filter(
    (p) =>
      (!q.source || channel(p) === q.source) &&
      (!q.platform || device(p) === q.platform),
  );
  const members = ids(everyone);
  const eligible = (x: { i: number }) => members.has(x.i);
  const matches = (x: { sport: string }) => !sport || x.sport === q.sport;
  const receipts = f.payments.filter(eligible),
    charges = receipts.filter((x) => x.charge);
  const byPayer = new Map<number, string[]>();
  for (const x of charges) {
    const list = byPayer.get(x.i) ?? [];
    list.push(x.d);
    byPayer.set(x.i, list);
  }
  for (const l of byPayer.values()) l.sort();
  const packs = f.packs.filter(eligible),
    opened = packs.flatMap((x) => (x.opened ? [{ ...x, d: x.opened }] : []));
  const actions = f.actions.filter(eligible),
    market = actions.filter((x) =>
      ["Market", "Price offer", "Trade chat"].includes(x.kind),
    );
  const activity = new Map<number, Set<string>>();
  for (const x of [
    ...opened,
    ...charges,
    ...actions.filter((x) => x.kind !== "Login"),
  ]) {
    if (!activity.has(x.i)) activity.set(x.i, new Set());
    activity.get(x.i)!.add(x.d);
  }
  const touched = (i: number, s: string, e: string) => {
    for (const d of activity.get(i) ?? []) if (d >= s && d <= e) return true;
    return false;
  };
  const history = f.entries.filter(eligible),
    games = history.filter(
      (x) =>
        matches(x) &&
        (!q.mode || q.mode === x.mode) &&
        (!q.season || q.season === String(x.season)),
    );
  const entries = games.filter((x) => !q.week || String(x.week) === q.week);
  const list = f.listings.filter((x) => eligible(x) && matches(x)),
    swaps = f.swaps.filter((x) => eligible(x) && matches(x));
  const revised = new Set(
    records.flatMap((x) =>
      x.kind === "expense" && x.data.replaces ? [x.data.replaces] : [],
    ),
  );
  const ledger = records.flatMap((x) =>
    x.kind === "expense" && !revised.has(x.seq)
      ? [{ ...x.data, seq: x.seq }]
      : [],
  );
  const close = new Map<string, Closing>();
  for (const r of records)
    if (r.kind === "close") close.set(r.data.month, r.data);
  const costs = ledger.flatMap((x) => {
    const arr = [];
    let d = x.start;
    while (d <= today && (!x.end || d <= x.end)) {
      arr.push({ ...x, d });
      if (x.frequency === "once") break;
      const step =
        x.frequency === "annual" ? 12 : x.frequency === "quarterly" ? 3 : 1;
      for (let n = 0; n < step; n++) d = atMonth(x.start, next(d).slice(0, 7));
    }
    return arr;
  });
  const tables: Table[] = [];
  const table = (
    section: number,
    name: string,
    columns: string[],
    rows: Table["rows"],
    note = "",
    internal = false,
  ) => tables.push({ section, name, columns, rows, note, private: internal });
  const tracking = f.opens.map((x) => x.d).sort()[0];
  const report = (start: string, end: string, detail = false) => {
    const metric: Metric[] = [];
    const k = (
      section: number,
      id: string,
      name: string,
      value: Value,
      note: string,
      unit: Unit = "",
      inverse = false,
    ) =>
      metric.push({
        section,
        id,
        name,
        value,
        unit,
        note,
        inverse,
        previous: null,
      });
    const within = (d: string | null) => !!d && d >= start && d <= end;
    const during = (x: { d: string }) => within(x.d);
    const snapshot = end === today;
    const people = everyone.filter((x) => x.d <= end),
      newcomers = people.filter(during),
      verified = (x: Person) => !!x.e && x.e <= end && !!x.v && x.v <= end;
    const known = people.filter((x) => !x.disabled || x.disabled > end),
      active = people.filter((x) => touched(x.i, start, end));
    const activityCount = (days: number) =>
      people.filter((x) => touched(x.i, move(end, 1 - days), end)).length;
    const daily = activityCount(1),
      weekly = activityCount(7),
      monthly = activityCount(30);
    const paid = charges.filter(during),
      payers = ids(paid),
      refunds = -gross(receipts.filter((x) => !x.charge && during(x))),
      total = gross(paid);
    const firstBuy = [...payers].filter((i) => within(byPayer.get(i)![0]));
    const mature = firstBuy.filter((i) => move(byPayer.get(i)![0], 30) < today);
    const repeats = mature.filter((i) => {
      const [one, two] = byPayer.get(i)!;
      return two && two <= move(one, 30);
    }).length;
    const seen = newcomers.filter(verified),
      ref = newcomers.filter((x) => x.method);
    const observed = tracking && end >= tracking && !segment;
    k(
      1,
      "registered",
      "Total registered",
      people.length,
      "Profiles created by period end, including subsequently disabled customers. Internal identities excluded.",
    );
    k(
      1,
      "new",
      "New registrations",
      newcomers.length,
      "New commercial profiles created in Sydney dates.",
    );
    k(
      1,
      "verified",
      "Verified registrations",
      seen.length,
      "Signups in this period with both email and phone verified by period end.",
    );
    k(
      1,
      "incomplete",
      "Incomplete registrations",
      newcomers.length - seen.length,
      "New profiles missing either verification at period end.",
      "",
      true,
    );
    k(
      1,
      "verification",
      "Verification conversion",
      ratio(seen.length, newcomers.length),
      "Both verifications divided by new profiles. Starts before profile creation are unobserved.",
      "%",
    );
    k(
      1,
      "verifiedTotal",
      "Verified customers",
      people.filter(verified).length,
      "Registered by period end with both confirmations and a matched phone claim.",
    );
    k(
      1,
      "growth",
      "Customer growth",
      ratio(newcomers.length, people.length - newcomers.length),
      "Registrations divided by opening registered base.",
      "%",
    );
    k(
      2,
      "active",
      "Active customers",
      active.length,
      "Distinct members with an opened pack, posted purchase, authored chat, market action or consented team save. Excludes passive opens, login, refreshes and automatic team carry.",
    );
    k(
      2,
      "share",
      "Active share",
      ratio(known.filter((x) => touched(x.i, start, end)).length, known.length),
      "Active eligible members divided by non-disabled members at period end.",
      "%",
    );
    k(
      2,
      "opens",
      "App opens",
      observed ? count(f.opens.filter(during)) : null,
      "Anonymous opt-in native opens including internal traffic. First observation " +
        (tracking ?? "unavailable") +
        ". Partial before coverage. No member attribution.",
    );
    k(
      2,
      "avgOpen",
      "Opens per active customer",
      null,
      "Anonymous opens cannot be joined to an active customer cohort.",
    );
    k(
      2,
      "dau",
      "DAU",
      daily,
      "Distinct meaningful activity on the last Sydney day.",
    );
    k(
      2,
      "wau",
      "WAU",
      weekly,
      "Distinct meaningful activity in the last seven Sydney days.",
    );
    k(
      2,
      "mau",
      "MAU",
      monthly,
      "Distinct meaningful activity in the trailing 30 days. Scorecard uses calendar month.",
    );
    k(
      2,
      "dauShare",
      "DAU / MAU",
      ratio(daily, monthly),
      "Last-day active share of trailing 30 days.",
      "%",
    );
    k(
      2,
      "wauShare",
      "WAU / MAU",
      ratio(weekly, monthly),
      "Last-seven-day active share of trailing 30 days.",
      "%",
    );
    const newActive = active.filter(during).length;
    k(
      2,
      "newActive",
      "New active",
      newActive,
      "Active and registered during period.",
    );
    k(
      2,
      "returning",
      "Existing active",
      active.length - newActive,
      "Active members who registered before the period.",
    );
    k(
      2,
      "inactive",
      "Inactive 30 days",
      known.filter(
        (x) => x.d <= move(end, -30) && !touched(x.i, move(end, -29), end),
      ).length,
      "Eligible for at least 30 days with no activity in trailing 30. A risk signal, not cancellation.",
      "",
      true,
    );
    k(
      2,
      "reactivated",
      "Reactivated",
      active.filter((x) => {
        const d = [...activity.get(x.i)!].filter(within).sort()[0];
        return (
          touched(x.i, earliest, move(d, -31)) &&
          !touched(x.i, move(d, -30), move(d, -1))
        );
      }).length,
      "First activity this period after 30 clear days, with earlier activity.",
    );
    const login = actions.filter((x) => x.kind === "Login" && during(x));
    k(
      2,
      "authenticated",
      "Observed password logins",
      login.length ? uniq(login) : null,
      "Distinct opted-in customers with successful interactive password authentication. Other login paths and session length unobserved.",
    );
    k(
      2,
      "duration",
      "Session duration",
      null,
      "No reliable session end event.",
    );
    const windows: [string, string, number, number][] = [
      ["day1", "Day 1", 1, 1],
      ["day7", "Day 7", 7, 7],
      ["day30", "Day 30", 30, 30],
      ["week4", "Week 4", 22, 28],
    ];
    const retention = (g: Person[], lo: number, hi: number) => {
      const base = g.filter((x) => move(x.d, hi) < today);
      return ratio(
        base.filter((x) => touched(x.i, move(x.d, lo), move(x.d, hi))).length,
        base.length,
      );
    };
    for (const [id, label, lo, hi] of windows)
      k(
        2,
        id,
        label + " return",
        retention(newcomers, lo, hi),
        "Registration cohort active on days " +
          lo +
          "–" +
          hi +
          " after signup. Only elapsed windows as of the snapshot.",
        "%",
      );
    const priorMonthEnd = move(first(end), -1),
      base = people.filter((x) =>
        touched(x.i, first(priorMonthEnd), priorMonthEnd),
      );
    k(
      2,
      "monthlyRetention",
      "Monthly retention",
      end === move(next(end), -1) && end < today
        ? ratio(
            base.filter((x) => touched(x.i, first(end), end)).length,
            base.length,
          )
        : null,
      "Previous calendar month active members also active in last complete selected month.",
      "%",
    );
    k(
      3,
      "gross",
      "Gross credit purchases",
      total,
      "Posted production provider receivables before refunds. Includes review items. Spending credits does not create another receipt.",
      "AUD",
    );
    k(
      3,
      "review",
      "Purchases under review",
      gross(paid.filter((x) => x.state === "REVIEW")),
      "Posted gross currently marked REVIEW. Included above.",
      "AUD",
      true,
    );
    k(
      3,
      "refunds",
      "Net refunds",
      refunds,
      "Net non-charge movements on provider receivables. Separate dispute classification unavailable.",
      "AUD",
      true,
    );
    k(
      3,
      "receipts",
      "Net customer payments",
      total - refunds,
      "Posted customer payments less net refunds, before fees and taxes. Settlement is separate.",
      "AUD",
    );
    k(
      3,
      "transactions",
      "Posted purchases",
      paid.length,
      "Charge journals, one per provider receipt including reviews.",
    );
    k(
      3,
      "success",
      "Purchased status",
      paid.filter((x) => x.state === "PURCHASED").length,
      "Posted purchases currently in PURCHASED state.",
    );
    k(
      3,
      "failed",
      "Failed / chargebacks",
      null,
      "No complete declined checkout or chargeback event stream.",
    );
    k(
      3,
      "paying",
      "Paying customers",
      payers.size,
      "Distinct customers with a posted charge in this period.",
    );
    k(
      3,
      "first",
      "New paying customers",
      firstBuy.length,
      "First ever posted charge in period.",
    );
    k(
      3,
      "existing",
      "Returning payers",
      payers.size - firstBuy.length,
      "Period payers with an earlier purchase.",
    );
    k(
      3,
      "average",
      "Average purchase",
      ratio(total, paid.length, 1),
      "Gross per posted charge.",
      "AUD",
    );
    k(
      3,
      "arppu",
      "Gross per payer",
      ratio(total, payers.size, 1),
      "Gross per unique paying customer.",
      "AUD",
    );
    k(
      3,
      "arpac",
      "Gross per active",
      ratio(total, active.length, 1),
      "Gross per meaningful active customer.",
      "AUD",
    );
    k(
      3,
      "conversion",
      "Payer conversion",
      ratio(payers.size, active.length),
      "Paying divided by active customers in period.",
      "%",
    );
    k(
      3,
      "repeatBuyers",
      "Repeat buyers",
      [...payers].filter(
        (i) => byPayer.get(i)!.filter((d) => d <= end).length > 1,
      ).length,
      "Payers with two or more posted charges by period end including repeat purchases during this period.",
    );
    k(
      3,
      "repeat",
      "30-day repeat",
      ratio(repeats, mature.length),
      "First-time payers with another charge by day 30 inclusive, including same-day purchases. Mature first-purchase cohorts only (" +
        mature.length +
        " eligible).",
      "%",
    );
    const big = group(paid, (x) => String(x.i))
      .map(([, g]) => gross(g))
      .sort((x, y) => y - x);
    k(
      3,
      "concentration",
      "Top five payer share",
      big.length >= 5
        ? ratio(
            sum(big.slice(0, 5), (x) => x),
            total,
          )
        : null,
      "Gross concentration, suppressed below five payers.",
      "%",
    );
    for (const paid of [true, false])
      k(
        3,
        paid ? "paidCredits" : "otherCredits",
        paid ? "Receipt-linked credits" : "Other credit lots",
        snapshot
          ? count(f.wallet.filter((x) => eligible(x) && x.paid === paid))
          : null,
        "Remaining balances now. Unlinked lots can include seller proceeds, so promotional balance is unconfirmed.",
        "credits",
      );
    const openedNow = opened.filter((x) => matches(x) && during(x)),
      issued = packs.filter((x) => matches(x) && during(x)),
      cards = f.issues.filter((x) => eligible(x) && matches(x) && during(x));
    k(
      3,
      "packs",
      "Packs opened",
      count(openedNow),
      "By opening date rather than purchase date.",
    );
    for (const tier of ["CORE", "STANDARD", "PREMIUM"])
      k(
        3,
        "packs" + tier,
        tier[0] + tier.slice(1).toLowerCase() + " opened",
        count(openedNow.filter((x) => x.kind === tier)),
        "Product tier on opened packs.",
      );
    k(
      3,
      "free",
      "Free packs opened",
      count(openedNow.filter((x) => x.price === 0)),
      "Zero recorded pack price at issuance.",
    );
    k(
      3,
      "paidPacks",
      "Paid packs opened",
      count(openedNow.filter((x) => x.price > 0)),
      "Positive recorded credit price.",
    );
    k(
      3,
      "openers",
      "Customers opening packs",
      uniq(openedNow),
      "Distinct recipients of packs opened.",
    );
    k(
      3,
      "avgPacks",
      "Packs per opener",
      ratio(count(openedNow), uniq(openedNow), 1),
      "Opened packs per distinct opener.",
    );
    k(
      3,
      "spend",
      "Pack spend",
      sum(issued, (x) => x.n * x.price),
      "Internal credits spent at issuance, separate from cash.",
      "credits",
    );
    k(
      3,
      "awards",
      "Award packs issued",
      count(issued.filter((x) => x.award)),
      "Award-linked packs at issuance including promotions.",
    );
    k(
      3,
      "promos",
      "Promotion awards",
      count(issued.filter((x) => x.promo)),
      "Award reason PROMOTION.",
    );
    k(
      3,
      "cards",
      "Cards issued",
      count(cards),
      "New card instances for eligible pack recipients, including unopened packs.",
    );
    const held = f.held.filter((x) => eligible(x) && matches(x)),
      activeIds = ids(active);
    for (const v of [true, false])
      k(
        3,
        v ? "activeCards" : "otherCards",
        v ? "Held by active" : "Held by other customers",
        snapshot ? count(held.filter((x) => activeIds.has(x.i) === v)) : null,
        "Current card owners grouped by selected period activity.",
      );
    const listed = list.filter(during),
      sold = list.filter(
        (x) => x.state === "SOLD" && within(x.sold) && x.buyer != null,
      );
    const completed = swaps.filter(
        (x) => x.state === "COMPLETED" && within(x.sold),
      ),
      volume = sum(sold, (x) => x.price);
    const mk = market.filter(during);
    k(
      4,
      "market",
      "Marketplace activity",
      sport ? null : uniq(mk),
      "Unique members submitting market actions or trade messages. Cross-sport measure.",
    );
    k(
      4,
      "listed",
      "Listings created",
      listed.length,
      "Listing created in this period per matching original audit record.",
    );
    k(
      4,
      "open",
      "Active listings",
      snapshot ? list.filter((x) => x.state === "OPEN").length : null,
      "Current OPEN inventory only.",
    );
    k(
      4,
      "sold",
      "Completed sales",
      sold.length,
      "Completed sales by sale date between customer accounts. Segment follows seller.",
    );
    k(
      4,
      "swaps",
      "Completed swaps",
      completed.length,
      "Completed customer swaps by completion audit time. Segment follows maker and requested card.",
    );
    k(
      4,
      "buyers",
      "Unique buyers",
      new Set(sold.map((x) => x.buyer)).size,
      "Distinct buyers in completed customer sales.",
    );
    k(
      4,
      "sellers",
      "Unique sellers",
      uniq(sold),
      "Distinct sellers in completed customer sales.",
    );
    k(
      4,
      "offers",
      "Private offers",
      sport ? null : count(mk.filter((x) => x.kind === "Price offer")),
      "Trade-room price messages across all sports.",
    );
    k(
      4,
      "swapOffers",
      "Swap proposals",
      swaps.filter(during).length,
      "Customer-to-customer proposals created, including unsuccessful ones.",
    );
    k(
      4,
      "volume",
      "Market volume",
      volume,
      "Gross completed trade value. Internal volume only.",
      "credits",
    );
    k(
      4,
      "fees",
      "Commission",
      sum(sold, (x) => x.fee),
      "Recorded listing fees on customer sales.",
      "credits",
    );
    k(
      4,
      "swapFees",
      "Swap fees",
      sum(completed, (x) => x.fee),
      "Recorded completed swap fees.",
      "credits",
    );
    k(
      4,
      "avgTrade",
      "Average sale",
      ratio(volume, sold.length, 1),
      "Gross credit volume per sale.",
      "credits",
    );
    k(
      4,
      "sellRate",
      "Listing conversion",
      ratio(
        listed.filter(
          (x) =>
            x.state === "SOLD" && x.sold && x.sold <= end && x.buyer != null,
        ).length,
        listed.length,
      ),
      "Listings created in period sold by its end to a customer.",
      "%",
    );
    const timed = sold.flatMap((x) =>
      x.hours != null && x.hours >= 0 ? [x.hours] : [],
    );
    k(
      4,
      "delay",
      "Time to sell",
      ratio(
        sum(timed, (x) => x),
        timed.length,
        1,
      ),
      "Mean elapsed time from recorded listing to sale.",
      "hours",
    );
    const current = entries.filter(during),
      participants = ids(current),
      prior = ids(games.filter((x) => x.d < start));
    const compData =
      (!sport || q.sport === "nfl") &&
      q.mode !== "CORE_ONLY" &&
      f.entries.some((x) => x.d <= end);
    k(
      5,
      "teams",
      "Saved teams",
      snapshot
        ? f.teams.filter(
            (x) => eligible(x) && matches(x) && (!q.mode || q.mode === x.mode),
          ).length
        : null,
      "Current nonempty personal teams, independent of round entries. Historic creation times unavailable.",
    );
    k(
      5,
      "players",
      "Competition participants",
      compData ? participants.size : null,
      "Unique nonempty published American Football entries in rounds started, including carried rosters. Other competitions lack a reliable entry ledger.",
    );
    k(
      5,
      "newPlayers",
      "New participants",
      compData ? [...participants].filter((i) => !prior.has(i)).length : null,
      "First recorded participation in the selected season and format during period.",
    );
    k(
      5,
      "returnPlayers",
      "Returning participants",
      compData ? [...participants].filter((i) => prior.has(i)).length : null,
      "Earlier qualifying round in the selected history.",
    );
    k(
      5,
      "entries",
      "Round entries",
      compData ? current.length : null,
      "Nonempty entries including carry. Manual submissions cannot be isolated.",
    );
    k(
      5,
      "early",
      "Saved by opener",
      compData ? current.filter((x) => x.early).length : null,
      "Latest saved version no later than first kickoff. Per-player rolling locks mean full team lock time is unknown.",
    );
    k(
      5,
      "perPlayer",
      "Entries per participant",
      ratio(current.length, participants.size, 1),
      "Distinct round and format entries per participant.",
    );
    k(
      5,
      "prize",
      "Prizes and commitments",
      null,
      "Cash and pack awards cannot yet be linked reliably to a competition. Prize expenses are entered separately.",
    );
    const spent = costs.filter(during),
      ads = spent.filter((x) =>
        ["Marketing", "Influencers"].includes(x.category),
      );
    const money = sum(ads, (x) => x.cost),
      paidChannels = channels.slice(0, 5),
      adRegs = newcomers.filter((x) => paidChannels.includes(channel(x))),
      directSpend = sum(
        ads.filter((x) =>
          paidChannels.includes(x.channel as (typeof channels)[number]),
        ),
        (x) => x.cost,
      );
    k(
      6,
      "marketing",
      "Marketing spend",
      ads.length && !segment ? money : null,
      "Manual marketing and influencer occurrences. Partial until reconciled.",
      "AUD",
    );
    k(
      6,
      "blended",
      "Blended cost per signup",
      ads.length && !segment ? ratio(money, newcomers.length, 1) : null,
      "All recorded marketing spend per new profile.",
      "AUD",
    );
    k(
      6,
      "paidCost",
      "Paid cost per verified",
      directSpend && !segment
        ? ratio(directSpend, adRegs.filter(verified).length, 1)
        : null,
      "Tagged advertising, influencer and partnership spend divided by verified paid-channel signups.",
      "AUD",
      true,
    );
    k(
      6,
      "payback",
      "CAC payback",
      null,
      "Requires confirmed contribution by cohort and matched spend.",
      "months",
      true,
    );
    k(
      6,
      "referred",
      "Referral share",
      ratio(ref.length, newcomers.length),
      "Registration with a bound referral claim or legacy referral record.",
      "%",
    );
    k(
      6,
      "refCount",
      "Referral registrations",
      ref.length,
      "Referred profiles created during the period, deduplicated by member.",
    );
    k(
      6,
      "refVerified",
      "Verified referrals",
      ref.filter(verified).length,
      "Referred profiles verified by period end.",
    );
    k(
      6,
      "refConversion",
      "Referral verification",
      ratio(ref.filter(verified).length, ref.length),
      "Verified share of referred signups. Anonymous referral clicks unavailable.",
      "%",
    );
    const invite = f.invites.filter(during);
    k(
      6,
      "inviteConversion",
      "Email invite conversion",
      !segment && snapshot
        ? ratio(
            sum(invite, (x) => x.joined),
            count(invite),
          )
        : null,
      "Sent invitations in period with a joined account as of now. All sponsors including owners.",
      "%",
    );
    const refIds = ids(ref),
      cohortPaid = paid.filter((x) => refIds.has(x.i));
    k(
      6,
      "refPlayers",
      "Referred participants",
      uniq(history.filter((x) => during(x) && refIds.has(x.i))),
      "Referred signup cohort with a started American Football round in period.",
    );
    k(
      6,
      "refBuy",
      "Referred payers",
      uniq(cohortPaid),
      "Referred signup cohort with purchases by period end.",
    );
    k(
      6,
      "refRepeat",
      "Repeat referred buyers",
      group(cohortPaid, (x) => String(x.i)).filter(([, g]) => g.length > 1)
        .length,
      "Referred signups making two or more purchases by period end.",
    );
    const recurringGross = group(cohortPaid, (x) => String(x.i)).map(([, g]) =>
      g.sort((x, y) => x.d.localeCompare(y.d)),
    );
    k(
      6,
      "repeatRefGross",
      "Repeat-buyer gross",
      sum(
        recurringGross.filter((g) => g.length > 1),
        (g) => gross(g),
      ),
      "All posted charges from referred signups who purchased more than once, including their first charge.",
      "AUD",
    );
    k(
      6,
      "refCost",
      "Incremental reward cost",
      null,
      "No confirmed unit costs. Pack retail prices are excluded.",
      "AUD",
    );
    const months: Closing[] = [];
    let complete =
      start === first(start) && end === move(next(end), -1) && !segment;
    for (let m = first(start); m <= end; m = next(m)) {
      const c = close.get(m.slice(0, 7));
      if (!c) complete = false;
      else months.push(c);
    }
    const financial = (fn: (x: Closing) => number) =>
      complete ? sum(months, fn) : null;
    const manual =
      "Owner-confirmed monthly statements only. Requires all complete calendar months. Never added to the expense register.";
    k(
      3,
      "cost",
      "Expense register",
      spent.length && !segment ? sum(spent, (x) => x.cost) : null,
      "Entered one-off and recurring occurrences. Manual, may be incomplete.",
      "AUD",
    );
    for (const [id, title] of [
      ["recognised", "Recognised revenue"],
      ["expenses", "Operating expenses"],
      ["tax", "Tax"],
      ["fees", "Provider fees"],
      ["deposits", "Settlements received"],
    ] as const)
      k(
        3,
        "closed" + id,
        title,
        financial((x) => x[id]),
        manual,
        "AUD",
      );
    k(
      3,
      "contribution",
      "Contribution",
      financial((x) => x.recognised - x.variable),
      manual + " Recognised less variable costs.",
      "AUD",
    );
    k(
      3,
      "profit",
      "Operating result",
      financial((x) => x.recognised - x.expenses),
      manual + " Recognised less total operating costs.",
      "AUD",
    );
    k(
      3,
      "margin",
      "Contribution margin",
      complete
        ? ratio(
            sum(months, (x) => x.recognised - x.variable),
            sum(months, (x) => x.recognised),
          )
        : null,
      manual + " Contribution divided by recognised revenue.",
      "%",
    );
    k(
      3,
      "flow",
      "Cash flow",
      financial((x) => x.deposits - x.outflows),
      manual + " Deposits less cash outflows excluding withheld fees.",
      "AUD",
    );
    k(
      3,
      "burn",
      "Monthly cash burn",
      financial((x) => Math.max(0, x.outflows - x.deposits) / months.length),
      manual + " Mean monthly positive cash deficit.",
      "AUD",
    );
    k(
      3,
      "breakEven",
      "Break-even gap",
      financial((x) => Math.max(0, x.expenses - x.recognised)),
      manual + " Recognised revenue shortfall at unchanged cost.",
      "AUD",
    );
    for (const [id, title] of [
      ["owed", "Outstanding settlements"],
      ["committed", "Outstanding commitments"],
    ] as const)
      k(
        3,
        id,
        title,
        complete ? months.at(-1)![id] : null,
        manual + " Closing balance.",
        "AUD",
      );
    if (detail) {
      const stages: [string, Set<number> | null][] = [
        ["Registration started", null],
        ["Profile created", ids(newcomers)],
        ["Email verified", ids(newcomers.filter((x) => x.e && x.e <= end))],
        ["Phone verified", ids(seen)],
        ["Password login", login.length ? ids(login) : null],
        ["Pack opened", ids(opened.filter(during))],
        [
          "Team saved",
          actions.some((x) => x.kind === "Team" && during(x))
            ? ids(actions.filter((x) => x.kind === "Team" && during(x)))
            : null,
        ],
        ["Competition", ids(history.filter(during))],
        ["Credit purchase", payers],
      ];
      let path = ids(newcomers);
      table(
        1,
        "Onboarding milestones",
        ["Milestone", "Reached", "Of signups %", "Step %", "Lost"],
        stages.map(([label, set]) => {
          if (!set) return [label, null, null, null, null];
          const reached = newcomers.filter((x) => set.has(x.i)).length;
          const n = path.size;
          path = new Set([...path].filter((i) => set.has(i)));
          return [
            label,
            reached,
            ratio(reached, newcomers.length),
            label === "Profile created" ? null : ratio(path.size, n),
            label === "Profile created" ? null : n - path.size,
          ];
        }),
        "Reached counts each milestone independently by period end. Step conversion requires every earlier measured milestone, regardless of order. Gaps are skipped. Login and team saves are opt-in only. No anonymous start tracking.",
      );
      table(
        1,
        "Registration mix",
        ["Dimension", "Group", "New", "Verified"],
        (
          [
            ["Country", (x: Person) => x.country ?? "Unknown"],
            ["State", (x: Person) => x.region ?? "Unknown"],
            ["Platform", device],
            ["Acquisition", channel],
          ] as const
        ).flatMap(([label, fn]) =>
          group(newcomers, fn).map(([key, g]) => [
            label,
            key,
            g.length,
            g.filter(verified).length,
          ]),
        ),
        "Signup device is consent-based. A store purchase does not prove the signup device.",
      );
      table(
        2,
        "Weekly signup cohorts",
        ["Week of", "Joined", ...windows.map((x) => x[1] + " %")],
        group(newcomers, (x) => monday(x.d)).map(([week, g]) => [
          week,
          g.length,
          ...windows.map(([, , lo, hi]) => retention(g, lo, hi)),
        ]),
        "Sydney weeks begin Monday. Each window includes only members old enough as of the report snapshot. A dash means no mature observation.",
      );
      table(
        3,
        "Provider receipts",
        ["Provider", "Charges", "Gross AUD", "Review AUD", "Refunds AUD"],
        group(receipts.filter(during), (x) => x.provider).map(([key, g]) => [
          key,
          g.filter((x) => x.charge).length,
          gross(g.filter((x) => x.charge)),
          gross(g.filter((x) => x.charge && x.state === "REVIEW")),
          -gross(g.filter((x) => !x.charge)),
        ]),
        "Customer payments only. Store fees, GST, bank payouts and revenue recognition need independent reconciliation.",
      );
      table(
        3,
        "Top-up denominations",
        ["AUD", "Purchases", "Gross AUD"],
        group(paid, (x) => String(x.cents / 100)).map(([key, g]) => [
          key,
          g.length,
          gross(g),
        ]),
      );
      const openedSet = new Set(openedNow),
        issuedSet = new Set(issued);
      table(
        3,
        "Pack economy",
        [
          "Sport · tier",
          "Opened",
          "No cost",
          "Purchased",
          "Openers",
          "Credits spent",
        ],
        group(
          [...openedNow, ...issued],
          (x) => sports[x.sport] + " · " + x.kind,
        ).map(([key, g]) => {
          const v = g.filter((x) => x.opened === x.d && openedSet.has(x));
          return [
            key,
            count(v),
            count(v.filter((x) => !x.price)),
            count(v.filter((x) => !!x.price)),
            uniq(v),
            sum(
              g.filter((x) => issuedSet.has(x)),
              (x) => x.price * x.n,
            ),
          ];
        }),
        "Opened by opening day. Credits spent by issue date.",
      );
      table(
        3,
        "Permanent supply",
        ["Tier", "Issued in period", "Lifetime issued", "Remaining now"],
        group(f.supply.filter(matches), (x) => x.rarity).map(([key, g]) => [
          key,
          count(cards.filter((x) => x.rarity === key)),
          key === "CORE" ? null : sum(g, (x) => x.issued),
          key === "CORE" ? "Unlimited" : sum(g, (x) => x.remaining ?? 0),
        ]),
        "Lifetime counters cover the entire catalogue including legacy issuance and disabled definitions. Remaining is permanent capacity, not currently drawable stock.",
      );
      table(
        3,
        "Expenses by category",
        ["Category", "Occurrences", "AUD"],
        group(spent, (x) => x.category).map(([key, g]) => [
          key,
          g.length,
          sum(g, (x) => x.cost),
        ]),
        "Manual schedule, whole business. Not a bank reconciliation.",
      );
      table(
        3,
        "Period expenses",
        ["Period", "Month AUD", "Quarter", "Quarter AUD", "Year AUD"],
        group(spent, (x) => x.d.slice(0, 7)).map(([key, g]) => {
          const qt = (v: string) =>
            v.slice(0, 4) + " Q" + Math.ceil(+v.slice(5, 7) / 3);
          return [
            key,
            sum(g, (x) => x.cost),
            qt(key),
            sum(
              spent.filter((x) => qt(x.d) === qt(key)),
              (x) => x.cost,
            ),
            sum(
              spent.filter((x) => x.d.startsWith(key.slice(0, 4))),
              (x) => x.cost,
            ),
          ];
        }),
        "Calendar totals within selection. Repeated quarter and year totals are non-additive.",
      );

      table(
        4,
        "Trading breakdown",
        ["Sport · rarity", "Listed", "Sales", "Volume cr", "Swaps"],
        group(
          [...listed, ...sold, ...completed],
          (x) => sports[x.sport] + " · " + x.rarity,
        ).map(([key]) => {
          const match = (x: Listed) =>
            sports[x.sport] + " · " + x.rarity === key;
          return [
            key,
            listed.filter(match).length,
            sold.filter(match).length,
            sum(sold.filter(match), (x) => x.price),
            completed.filter(match).length,
          ];
        }),
      );
      table(
        4,
        "Offer outcomes",
        ["Type", "Current status", "Created in period"],
        [
          ...group(listed, (x) => x.state).map(([key, g]) => [
            "Listing",
            key,
            g.length,
          ]),
          ...group(swaps.filter(during), (x) => x.state).map(([key, g]) => [
            "Swap",
            key,
            g.length,
          ]),
        ],
        "Latest state of proposals created during the period. Completion metrics use completion dates.",
      );
      table(
        5,
        "Round participation",
        [
          "Season · format",
          "Round",
          "Entries",
          "Prior retained %",
          "Season players",
        ],
        group(
          current,
          (x) => x.season + " · " + modes[x.mode] + " · " + x.week,
        ).map(([, g]) => {
          const { season, mode, week } = g[0],
            all = games.filter(
              (x) => x.season === season && x.mode === mode && x.week <= week,
            ),
            prev = ids(all.filter((x) => x.week === week - 1));
          return [
            season + " · " + modes[mode],
            week,
            g.length,
            ratio([...ids(g)].filter((i) => prev.has(i)).length, prev.size),
            uniq(all),
          ];
        }),
        "American Football, published rounds after kickoff. Prior retention includes automated carry. Empty and future entries excluded.",
      );
      table(
        5,
        "Current nonempty team inventory",
        ["Sport", "Format", "Teams"],
        group(
          f.teams.filter(
            (x) => matches(x) && eligible(x) && (!q.mode || x.mode === q.mode),
          ),
          (x) => sports[x.sport] + "|" + modes[x.mode],
        ).map(([key, g]) => [...key.split("|"), g.length]),
        "Saved personal teams do not establish a competition submission. Season and round filters apply only to the round ledger.",
      );
      table(
        6,
        "Acquisition economics",
        [
          "Channel",
          "Signups",
          "Verified",
          "Payers",
          "Gross AUD",
          "Spend AUD",
          "Cost / signup",
          "Cost / verified",
          "Cost / payer",
          "Gross ROAS ×",
        ],
        channels.flatMap((c) => {
          const g = newcomers.filter((x) => channel(x) === c),
            v = g.filter(verified).length,
            who = ids(g),
            p = paid.filter((x) => who.has(x.i)),
            cost = segment ? [] : ads.filter((x) => x.channel === c),
            n = cost.length ? sum(cost, (x) => x.cost) : null;
          return !cost.length && !g.length
            ? []
            : [
                [
                  c,
                  g.length,
                  v,
                  uniq(p),
                  gross(p),
                  n,
                  n ? ratio(n, g.length, 1) : null,
                  n ? ratio(n, v, 1) : null,
                  n ? ratio(n, uniq(p), 1) : null,
                  n && paidChannels.includes(c) ? gross(p) / n : null,
                ],
              ];
        }),
        "Purchases through period end from period signups. Spend is manually entered in the same period. Gross ROAS uses linked channel receipts before refunds and fees. Unknown is never assumed organic.",
      );
      table(
        6,
        "Referral sources",
        ["Method", "New registrations", "Verified"],
        group(ref, (x) => x.method!).map(([key, g]) => [
          key,
          g.length,
          g.filter(verified).length,
        ]),
      );
      table(
        6,
        "Referral rewards",
        ["Pack type", "Issued"],
        group(
          issued.filter((x) => x.referral),
          (x) => x.kind,
        ).map(([key, g]) => [key, count(g)]),
        "Issued customer packs, both sides included when eligible. No inferred value or preference.",
      );
      table(
        0,
        "Excluded trade completions",
        ["Type", "Count", "Volume cr", "Fees cr"],
        group(f.internalTrades.filter(during), (x) => x.kind).map(([k, g]) => [
          k,
          count(g),
          k === "Sales" ? sum(g, (x) => x.volume ?? 0) : null,
          sum(g, (x) => x.fees),
        ]),
        "At least one participant outside the customer population. All sports and channels.",
        true,
      );
      table(
        0,
        "Internal reconciliation",
        ["Scope", "Registrations", "Charges", "Gross AUD", "Refunds AUD"],
        [
          ...new Set([
            "Customer",
            ...f.excluded.map((x) => x.scope),
            ...f.payments.map((x) => x.scope),
          ]),
        ].map((s) => {
          const rows = f.payments.filter((x) => x.scope === s && during(x));
          return [
            s,
            s === "Customer"
              ? f.people.filter(during).length
              : count(f.excluded.filter((x) => x.scope === s && during(x))),
            rows.filter((x) => x.charge).length,
            gross(rows.filter((x) => x.charge)),
            -gross(rows.filter((x) => !x.charge)),
          ];
        }),
        "All channels. Staff, owner, preview, known test, retired system and unmatched records excluded from customer totals. Disabled legitimate profiles remain historical. Anonymous opens cannot be split.",
        true,
      );
    }
    return metric;
  };
  const metrics = report(a, b, true),
    previous = period.compare ? report(period.start, period.end) : [];
  const lookup = (m: Metric[], id: string) =>
    m.find((x) => x.id === id)?.value ?? null;
  for (const x of metrics) x.previous = lookup(previous, x.id);
  const monthly =
    month > today || next(month) <= earliest
      ? []
      : report(month, next(month) > today ? today : move(next(month), -1));
  const targets = (Object.keys(goals) as Goal[]).map((id) => {
    const goal = goals[id],
      index = ["2027-01", "2027-02", "2027-03"].indexOf(month.slice(0, 7));
    let target: Value =
      goal.length === 2 ? goal[1] : index < 0 ? null : Number(goal[index + 1]);
    for (const row of records)
      if (
        row.kind === "target" &&
        row.data.metric === id &&
        row.data.month === month.slice(0, 7)
      )
        target = row.data.value;
    return score(
      id,
      segment || sport || q.mode || q.season || q.week
        ? null
        : lookup(monthly, id),
      target,
      month,
      today,
    );
  });
  const dates = new Map<string, Record<string, number>>();
  for (let d = a; d <= b; d = move(d, 1))
    dates.set(d, {
      new: 0,
      gross: 0,
      refunds: 0,
      listed: 0,
      sold: 0,
      volume: 0,
      swaps: 0,
      opens: 0,
      players: 0,
      packs: 0,
      referred: 0,
    });
  function add(d: string | null, id: string, n = 1) {
    const obj = d && dates.get(d);
    if (obj) obj[id] += n;
  }
  for (const x of everyone) {
    add(x.d, "new");
    if (x.method) add(x.d, "referred");
  }
  for (const x of receipts)
    add(
      x.d,
      x.charge ? "gross" : "refunds",
      ((x.charge ? 1 : -1) * x.cents) / 100,
    );
  for (const x of list) {
    add(x.d, "listed");
    if (x.buyer != null && x.state === "SOLD") {
      add(x.sold, "sold");
      add(x.sold, "volume", x.price);
    }
  }
  for (const x of swaps) if (x.state === "COMPLETED") add(x.sold, "swaps");
  for (const x of opened.filter(matches)) add(x.d, "packs", x.n);
  for (const x of f.opens) add(x.d, "opens", x.n);
  const series = [
    "new",
    "active",
    "paying",
    "gross",
    "refunds",
    "opens",
    "players",
    "packs",
    "listed",
    "sold",
    "volume",
    "swaps",
    "referred",
  ];
  const distinctByDay = (a: Row[]) =>
    new Map(group(a, (x) => x.d).map(([d, g]) => [d, ids(g)]));
  const activeDays = distinctByDay([
      ...opened,
      ...charges,
      ...actions.filter((x) => x.kind !== "Login"),
    ]),
    payerDays = distinctByDay(charges),
    entryDays = distinctByDay(entries);
  const distinct = (g: Map<string, Set<number>>, days: string[]) => {
    const set = new Set<number>();
    for (const d of days) for (const i of g.get(d) ?? []) set.add(i);
    return set.size;
  };
  const trends = ["Day", "Week", "Month"].map((unit) => ({
    unit,
    points: group([...dates.keys()], (x) =>
      unit === "Day" ? x : unit === "Week" ? monday(x) : first(x),
    ).map(([, days]) => {
      const from = days[0],
        to = days.at(-1)!;
      const values: Record<string, Value> = Object.fromEntries(
        series.map((id) => [id, sum(days, (d) => dates.get(d)![id])]),
      );
      // Recompute rates over the whole bucket, including partial weeks and months.
      values.referred = ratio(values.referred ?? 0, values.new ?? 0);
      values.active = distinct(activeDays, days);
      values.paying = distinct(payerDays, days);
      values.players =
        (sport && q.sport !== "nfl") ||
        q.mode === "CORE_ONLY" ||
        !f.entries.some((x) => x.d <= to)
          ? null
          : distinct(entryDays, days);
      if (segment || !tracking || to < tracking) values.opens = null;
      if (to < earliest) for (const k of series) values[k] = null;
      return { from, to, values };
    }),
  }));
  let delivery: Delivery = {
    daily: false,
    monthly: false,
    weekly: false,
    threshold: 20,
  };
  for (const row of records) if (row.kind === "delivery") delivery = row.data;
  const options = {
    sources: [...new Set(f.people.map(channel))],
    platforms: [...new Set(f.people.map(device))],
    sports: f.sports,
    seasons: [...new Set(f.entries.map((x) => x.season))],
    weeks: [...new Set(f.entries.map((x) => x.week))].sort((x, y) => x - y),
  };
  return {
    period,
    today,
    stamp: f.stamp,
    metrics,
    tables,
    targets,
    month: month.slice(0, 7),
    trends,
    options,
    records,
    ledger,
    delivery,
    inbox: f.inbox ?? [],
    tracking,
  };
}
export type Report = ReturnType<typeof founderReport>;
