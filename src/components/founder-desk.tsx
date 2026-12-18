"use client";
import { useState, useId, type FormEvent } from "react";
import {
  categories,
  change,
  channels,
  financialFields,
  goals,
  modes,
  periods,
  roundModel,
  sections,
  show,
  sports,
  type Goal,
  type Closing,
  type Expense,
  type Change,
  type Filter,
  type Metric,
  type Table,
} from "@/core/founder-definitions";
import type { Report } from "@/core/founder-report";
type Update = (q: Filter, data?: Change, id?: string) => Promise<Report | null>;
const executive = [
  "gross",
  "active",
  "registered",
  "new",
  "paying",
  "first",
  "refunds",
  "repeat",
  "players",
  "market",
  "profit",
  "opens",
];
const short = [
  "Overview",
  "Customers",
  "Retention",
  "Financials",
  "Market",
  "Play",
  "Acquisition",
  "Targets",
  "Investors",
];
const date = (d: string) =>
  new Date(d).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const delta = (m: Metric) => change(m.value, m.previous);
const unitOf = (r: Report, key: string) =>
  r.metrics.find((m) => m.id === key)?.unit ?? "";
const trendLabel = (r: Report, key: string) =>
  r.metrics.find((m) => m.id === key)?.name ?? key;
function Delta({ m }: { m: Metric }) {
  const n = delta(m);
  return (
    <span
      className={"ci-delta " + (n ? (n > 0 !== m.inverse ? "up" : "down") : "")}
    >
      {n == null
        ? m.previous === 0
          ? m.value === 0
            ? "Unchanged"
            : "Zero baseline"
          : m.value == null
            ? "Unconfirmed"
            : "No comparison"
        : (n > 0 ? "↗ " : n < 0 ? "↘ " : "") + show(n, "%")}
    </span>
  );
}
function Grid({ item: t }: { item: Table }) {
  return (
    <div className="ci-box">
      <h3>{t.name}</h3>
      {t.rows.length ? (
        <div className="ci-scroll" tabIndex={0}>
          <table>
            <thead>
              <tr>
                {t.columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((v, j) => (
                    <td
                      key={j}
                      style={
                        t.name === "Weekly signup cohorts" &&
                        j >= 2 &&
                        typeof v === "number"
                          ? {
                              background:
                                "rgba(1,145,230," + (0.04 + v * 0.0037) + ")",
                            }
                          : undefined
                      }
                    >
                      {typeof v === "number" ? show(v) : (v ?? "—")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No matching records in this view.</p>
      )}
      {t.note && <p>{t.note}</p>}
    </div>
  );
}
function Trend({ r, defaultKey }: { r: Report; defaultKey: string }) {
  const [metric, set] = useState(defaultKey),
    [interval, scale] = useState(r.trends[0].points.length > 90 ? 2 : 0),
    [cursor, point] = useState<number | null>(null),
    id = useId();
  const { points } = r.trends[interval],
    keys = Object.keys(points[0]?.values ?? {}),
    unit = unitOf(r, metric);
  const j = cursor ?? points.length - 1,
    p = points[j],
    max = Math.max(1, ...points.map((x) => x.values[metric] ?? 0));
  const x = (i: number) =>
      points.length === 1 ? 300 : 12 + (576 * i) / (points.length - 1),
    y = (v: number) => 126 - (108 * v) / max;
  const lines: string[] = [];
  let gap = true;
  points.forEach(({ values }, i) => {
    const v = values[metric];
    if (v == null) {
      gap = true;
      return;
    }
    lines.push((gap ? "M" : "L") + x(i) + "," + y(v));
    gap = false;
  });
  const pos = p.values[metric];
  return (
    <section className="ci-box ci-chart">
      <div className="ci-row">
        <select
          aria-label="Trend metric"
          value={metric}
          onChange={(e) => set(e.target.value)}
        >
          {keys.map((k) => (
            <option key={k} value={k}>
              {trendLabel(r, k)}
            </option>
          ))}
        </select>
        <div className="ci-tabs">
          {r.trends.map((t, i) => (
            <button
              type="button"
              key={t.unit}
              aria-pressed={interval === i}
              onClick={() => {
                point(null);
                scale(i);
              }}
            >
              {t.unit}
            </button>
          ))}
        </div>
      </div>
      <div className="ci-row">
        <strong>{show(pos, unit)}</strong>
        <small>
          {date(p.from)}
          {p.to !== p.from ? " – " + date(p.to) : ""}
        </small>
      </div>
      <svg
        role="img"
        aria-label={trendLabel(r, metric) + " by " + r.trends[interval].unit}
        viewBox="0 0 600 140"
        preserveAspectRatio="none"
        onPointerMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          point(
            Math.max(
              0,
              Math.min(
                points.length - 1,
                Math.round(
                  ((((e.clientX - b.left) * 600) / b.width - 12) / 576) *
                    (points.length - 1),
                ),
              ),
            ),
          );
        }}
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".32" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
          </linearGradient>
        </defs>
        {[18, 54, 90, 126].map((n) => (
          <path
            key={n}
            d={"M12," + n + "H588"}
            stroke="currentColor"
            opacity=".16"
            strokeDasharray="4 4"
          />
        ))}
        {lines.length === points.length && points.length > 1 && (
          <path
            d={lines.join(" ") + "L588,126 L12,126Z"}
            fill={"url(#" + id + ")"}
          />
        )}
        <path
          d={lines.join(" ")}
          stroke="currentColor"
          fill="none"
          strokeLinejoin="round"
          strokeWidth="3"
          vectorEffect="non-scaling-stroke"
        />
        {points.map(({ values }, i) => {
          const v = values[metric];
          if (
            v == null ||
            points[i - 1]?.values[metric] != null ||
            points[i + 1]?.values[metric] != null
          )
            return null;
          return (
            <circle key={i} cx={x(i)} cy={y(v)} r="4" fill="currentColor" />
          );
        })}
        {pos != null && (
          <>
            <path
              d={"M" + x(j) + ",10V126"}
              stroke="currentColor"
              opacity=".6"
            />
            <circle
              cx={x(j)}
              cy={y(pos)}
              r="5"
              stroke="white"
              fill="currentColor"
            />
          </>
        )}
      </svg>
      {points.length > 1 && (
        <input
          type="range"
          aria-label="Inspect date"
          max={points.length - 1}
          value={j}
          onChange={(e) => point(Number(e.target.value))}
        />
      )}
      <div className="ci-row">
        <small>{date(points[0].from)}</small>
        <small>{date(points.at(-1)!.to)}</small>
      </div>
    </section>
  );
}
function Score({ r }: { r: Report }) {
  return (
    <div className="ci-kpis">
      {r.targets.map((x) => {
        const u = unitOf(r, x.metric);
        return (
          <div className="ci-score ci-box" key={x.metric}>
            <small>{goals[x.metric][0]}</small>
            <strong>
              {show(x.actual, u)}{" "}
              <small>
                {" "}
                / {x.metric === "paidCost" ? "under " : ""}
                {show(x.target, u)}
              </small>
            </strong>
            {x.progress != null && (
              <progress
                max={100}
                value={Math.min(100, Math.max(0, x.progress))}
              />
            )}
            <span
              className={
                x.status === "Behind"
                  ? "down"
                  : x.status === "Achieved"
                    ? "up"
                    : ""
              }
            >
              {x.status} {x.progress != null ? show(x.progress, "%") : ""}
            </span>
            {x.gap != null && x.gap > 0 && (
              <small>
                Gap {show(x.gap, u)}{" "}
                {x.pace != null ? " · " + show(x.pace, u) + "/day" : ""}
              </small>
            )}
          </div>
        );
      })}
    </div>
  );
}
function Scenario() {
  const [values, set] = useState(["", "", ""]);
  const result = values.every((x) => x.trim())
    ? roundModel(+values[0], +values[1], +values[2])
    : null;
  return (
    <div className="ci-box">
      <h3>Capital raise scenario</h3>
      <p>
        Hypothetical primary issue only. No valuation opinion, options or
        secondary sales. Inputs stay on this device.
      </p>
      <div className="ci-form">
        {["Pre-money valuation AUD", "Raise AUD", "Founder stake %"].map(
          (s, i) => (
            <label key={s}>
              {s}
              <input
                type="number"
                min="0"
                step="any"
                max={i === 2 ? 100 : undefined}
                value={values[i]}
                onChange={(e) =>
                  set(values.map((x, j) => (i === j ? e.target.value : x)))
                }
              />
            </label>
          ),
        )}
      </div>
      {result && (
        <Grid
          item={{
            section: 8,
            name: "Ownership after issue",
            columns: ["Position", "Scenario"],
            rows: [
              ["Post-money", show(result.post, "AUD")],
              ["New investor", show(result.investor, "%")],
              ["Founder remaining", show(result.remaining, "%")],
              ["Founder dilution", show(result.dilution) + " pp"],
              ["Other holders remaining", show(result.others, "%")],
            ],
            note:
              "All existing holders retain " +
              show(100 - result.investor, "%") +
              " of their current interest.",
          }}
        />
      )}
    </div>
  );
}
const risk =
  "Management figures in AUD. Gross purchases include flagged receipts and exclude staff. Fees, deposits, taxes and recognised revenue require confirmed monthly entries. Marketplace and wallet figures are credits. Missing values are unmeasured or immature. Native opens are anonymous and partial. Activity omits passive use. Competition history includes carried American Football teams.";
function investorTables(r: Report): Table[] {
  return [
    ...sections.slice(1, 7).map((s, i) => ({
      section: i + 1,
      name: s,
      columns: ["KPI", "Selected", "Prior", "Change"],
      rows: r.metrics
        .filter((m) => m.section === i + 1)
        .map((m) => [
          m.name,
          show(m.value, m.unit),
          show(m.previous, m.unit),
          show(delta(m), "%"),
        ]),
      note: "",
    })),
    {
      section: 8,
      name: "Calendar months within selection",
      columns: [
        "Month",
        "New",
        "Active",
        "Paying",
        "Gross AUD",
        "Refunds AUD",
        "Packs",
        "Sales",
      ],
      rows: r.trends[2].points.map((p) => [
        p.from.slice(0, 7),
        ...["new", "active", "paying", "gross", "refunds", "packs", "sold"].map(
          (k) => p.values[k],
        ),
      ]),
      note: "Partial first and last months where selected.",
    },
    ...r.tables.filter(
      (x) =>
        !x.private &&
        [
          "Weekly signup cohorts",
          "Provider receipts",
          "Referral rewards",
          "Round participation",
          "Acquisition economics",
        ].includes(x.name),
    ),
    {
      section: 7,
      name: "Founder targets · " + r.month,
      columns: ["Metric", "Actual", "Goal", "Achieved", "Status"],
      rows: r.targets.map((t) => [
        goals[t.metric][0],
        show(t.actual, unitOf(r, t.metric)),
        show(t.target, unitOf(r, t.metric)),
        show(t.progress, "%"),
        t.status,
      ]),
      note: "Founder aspirations only. Paid cost must be below the stated ceiling.",
    },
  ];
}
function csv(r: Report) {
  const { a, b, start, end, compare } = r.period;
  const rows = [
    [
      "Dynasty Deck · Owner report",
      "Sydney",
      a,
      b,
      compare ? start : "",
      compare ? end : "",
      r.stamp,
    ],
    [risk],
    ...investorTables(r).flatMap((t) => [
      [t.name],
      t.columns,
      ...t.rows,
      [t.note],
      [],
    ]),
    ["Definitions"],
    ...r.metrics.map((m) => [m.name, m.note]),
  ];
  const data = rows
    .map((row) =>
      row
        .map((cell) => {
          const value = String(cell ?? "");
          return (
            '"' +
            (/^[=+@-]/.test(value) ? "'" : "") +
            value.replaceAll('"', '""') +
            '"'
          );
        })
        .join(","),
    )
    .join("\r\n");
  const el = document.createElement("a"),
    url = URL.createObjectURL(
      new Blob(["\ufeff", data], { type: "text/csv;charset=utf-8" }),
    );
  el.href = url;
  el.download = "Dynasty-Deck-" + a + "-" + b + ".csv";
  el.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function Investor({ r }: { r: Report }) {
  const { a, b, start, end, compare } = r.period;
  return (
    <>
      <div className="ci-row ci-hide">
        <button className="ci-primary" onClick={() => window.print()}>
          Print / Save PDF
        </button>
        <button onClick={() => csv(r)}>Export CSV</button>
      </div>
      <article className="ci-paper">
        <small>DYNASTY DECK &nbsp; / &nbsp; CONFIDENTIAL</small>
        <h2>Business performance</h2>
        <p>
          {date(a)} – {date(b)} · Sydney{" "}
          {compare
            ? " · Prior " + date(start) + " – " + date(end)
            : " · No comparable history"}
        </p>
        <div className="ci-kpis">
          {r.metrics
            .filter((m) =>
              ["registered", "active", "gross", "paying"].includes(m.id),
            )
            .map((m) => (
              <div key={m.id} className="ci-box">
                <small>{m.name}</small>
                <strong>{show(m.value, m.unit)}</strong>
                <Delta m={m} />
              </div>
            ))}
        </div>
        <h3>Scope and material limitations</h3>
        <p>
          {risk} Snapshot {r.stamp.slice(0, 16).replace("T", " ")} Sydney. First
          recorded open {r.tracking ?? "unavailable"}.
        </p>
        {investorTables(r).map((t) => (
          <Grid key={t.name} item={t} />
        ))}
        <details>
          <summary>Metric definitions</summary>
          {r.metrics.map((m) => (
            <p key={m.id}>
              <b>{m.name}</b> · {m.note}
            </p>
          ))}
        </details>
      </article>
      <div className="ci-hide">
        <Scenario />
      </div>
    </>
  );
}
function data(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
}
type Save = (c: Change) => void;
function Books({ r, save }: { r: Report; save: Save }) {
  const [edit, setEdit] = useState<Expense & { seq?: number }>();
  return (
    <details className="ci-box">
      <summary>Expense register and monthly close</summary>
      <p>
        Record actual costs in AUD. Recurring amounts are scheduled, never
        assumed paid. A correction replaces the schedule and preserves the prior
        audit entry.
      </p>
      <form
        key={edit?.seq ?? r.records.length}
        className="ci-form"
        onSubmit={(e) => {
          const d = data(e);
          save({
            kind: "expense",
            data: {
              category: d.category,
              cost: +d.cost,
              start: d.start,
              frequency: d.frequency,
              channel: d.channel,
              ...(d.end ? { end: d.end } : {}),
              ...(edit ? { replaces: edit.seq } : {}),
            },
          });
          setEdit(undefined);
        }}
      >
        <label>
          Category
          <select name="category" defaultValue={edit?.category}>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Amount AUD
          <input
            required
            type="number"
            name="cost"
            min={edit ? 0 : 0.01}
            step=".01"
            defaultValue={edit?.cost}
          />
        </label>
        <label>
          First date
          <input
            required
            type="date"
            name="start"
            defaultValue={edit?.start ?? r.today}
          />
        </label>
        <label>
          Frequency
          <select name="frequency" defaultValue={edit?.frequency}>
            {["once", "monthly", "quarterly", "annual"].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          End date, optional
          <input type="date" name="end" defaultValue={edit?.end} />
        </label>
        <label>
          Campaign channel
          <select name="channel" defaultValue={edit?.channel ?? "Unknown"}>
            {channels.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <button className="ci-primary">
          {edit ? "Save correction" : "Add expense"}
        </button>
        {edit && (
          <button type="button" onClick={() => setEdit(undefined)}>
            Cancel edit
          </button>
        )}
      </form>
      {r.ledger.map((x) => (
        <button key={x.seq} onClick={() => setEdit(x)}>
          {x.start} · {x.category} · {show(x.cost, "AUD")} · {x.frequency} ·
          Edit
        </button>
      ))}
      <details>
        <summary>Confirm a complete month</summary>
        <p>
          Only enter independently reconciled statement amounts. Include fees in
          total costs once. These replace any prior close for that month and
          remain separate from the register.
        </p>
        <form
          className="ci-form"
          onSubmit={(e) => {
            const d = data(e);
            save({
              kind: "close",
              data: {
                month: d.month,
                ...Object.fromEntries(
                  Object.keys(financialFields).map((k) => [k, +d[k]]),
                ),
              } as Closing,
            });
          }}
        >
          <label>
            Closed month
            <input required type="month" name="month" />
          </label>
          {Object.entries(financialFields).map(([k, label]) => (
            <label key={k}>
              {label}
              <input required type="number" min="0" step=".01" name={k} />
            </label>
          ))}
          <label>
            <input type="checkbox" required /> Confirmed against statements
          </label>
          <button>Record close</button>
        </form>
      </details>
    </details>
  );
}

function Performance({
  r,
  save,
  load,
}: {
  r: Report;
  save: Save;
  load: (q: Filter) => void;
}) {
  return (
    <>
      <div className="ci-box">
        <h3>Founder scorecard · {r.month}</h3>
        <p>
          Monthly aspirations. January to March 2027 targets are prefilled.
          Progress includes the current partial day. Use an unfiltered view for
          company goals.
        </p>
        <label>
          View month
          <input
            type="month"
            value={r.month}
            onChange={(e) => {
              if (e.target.value) load({ month: e.target.value });
            }}
          />
        </label>
        <form
          className="ci-form"
          onSubmit={(e) => {
            const d = data(e);
            save({
              kind: "target",
              data: {
                metric: d.metric as Goal,
                month: r.month,
                value: +d.value,
              },
            });
          }}
        >
          <label>
            Goal
            <select name="metric">
              {Object.entries(goals).map(([k, v]) => (
                <option key={k} value={k}>
                  {v[0]}
                </option>
              ))}
            </select>
          </label>
          <label>
            New target
            <input type="number" min=".01" step=".01" name="value" required />
          </label>
          <button className="ci-primary">Update goal</button>
        </form>
      </div>
      <Score r={r} />
    </>
  );
}
function Inbox({
  r,
  save,
  open,
}: {
  r: Report;
  save: Save;
  open: (q: Filter, n: number) => void;
}) {
  return (
    <details className="ci-box">
      <summary>Founder inbox · {r.inbox.length} reports</summary>
      <p>
        Private owner inbox only. Reports cover completed Sydney days, Monday
        weeks or calendar months. Figures refresh when opened to include
        corrections.
      </p>
      <form
        className="ci-form"
        onSubmit={(e) => {
          const d = data(e);
          save({
            kind: "delivery",
            data: {
              daily: !!d.daily,
              weekly: !!d.weekly,
              monthly: !!d.monthly,
              threshold: +d.threshold,
            },
          });
        }}
      >
        {(["daily", "weekly", "monthly"] as const).map((k) => (
          <label key={k}>
            <input name={k} type="checkbox" defaultChecked={r.delivery[k]} />{" "}
            {k}
          </label>
        ))}
        <label>
          Alert on decline %
          <input
            type="number"
            required
            min="1"
            max="100"
            name="threshold"
            defaultValue={r.delivery.threshold}
          />
        </label>
        <button>Save delivery</button>
      </form>
      {r.inbox.map((d) => (
        <details key={d.generated + d.cadence}>
          <summary>
            {d.cadence} · {date(d.starts)} – {date(d.ends)}
          </summary>
          <Grid
            item={{
              section: 0,
              name: "As delivered",
              columns: ["Measure", "Result", "Prior", "Change"],
              rows: Object.entries(d.summary.current).map(([id, n]) => {
                const p = d.summary.prior[id],
                  delta = change(n, p),
                  u = unitOf(r, id);
                return [
                  id === "repeatBuyers" ? "Paid again" : trendLabel(r, id),
                  show(n, u),
                  show(p, u),
                  delta != null && delta <= -d.threshold
                    ? "Review " + show(delta, "%")
                    : show(delta, "%"),
                ];
              }),
              note: "Paid again includes a second purchase in the same period. Open for updated figures, comparisons and goals.",
            }}
          />
          <button
            onClick={() =>
              open(
                { period: "custom", start: d.starts, end: d.ends },
                d.threshold,
              )
            }
          >
            Open report
          </button>
        </details>
      ))}
    </details>
  );
}
export function FounderDesk({
  initial,
  initialQuery,
  update,
}: {
  initial: Report;
  initialQuery: Filter;
  update: Update;
}) {
  const [r, set] = useState(initial),
    [q, query] = useState(initialQuery),
    [section, go] = useState(0),
    [focus, choose] = useState(""),
    [busy, wait] = useState(false),
    [notice, tell] = useState(""),
    [threshold, alertAt] = useState<number | null>(null);
  const { a, b, compare, start, end } = r.period;
  async function reload(input: Filter, c?: Change, limit?: number) {
    if (busy) return;
    wait(true);
    tell("");
    try {
      const result = await update(
        input,
        c,
        c ? crypto.randomUUID() : undefined,
      );
      if (!result) throw Error();
      query(input);
      set(result);
      alertAt(limit ?? null);
      tell(c ? "Saved to owner history." : "");
    } catch {
      tell(
        "Could not confirm the update. Check dates, available history and owner access before retrying.",
      );
    } finally {
      wait(false);
    }
  }
  const save = (c: Change) => void reload(q, c);
  const navigate = (i: number) => {
    go(i);
    choose("");
  };
  const filtered = !!(
    q.source ||
    q.platform ||
    q.sport ||
    q.season ||
    q.week ||
    q.mode
  );
  const drill = r.metrics.find((x) => x.id === focus);
  const series = Object.keys(r.trends[0].points[0]?.values ?? {});
  const key = series.includes(focus)
    ? focus
    : ["gross", "new", "active", "gross", "volume", "players", "referred"][
        section
      ];
  const highlights = r.metrics.filter(
    (m) =>
      executive.includes(m.id) ||
      m.id === "repeatBuyers" ||
      m.id === "closedrecognised",
  );
  const declines = highlights.filter((m) => {
    const d = delta(m);
    return (
      d != null && (m.inverse ? d : -d) >= (threshold ?? r.delivery.threshold)
    );
  });
  const visible =
    section === 0
      ? executive.map((k) => r.metrics.find((m) => m.id === k)!)
      : r.metrics.filter((m) => m.section === section);
  const controls: [
    keyof Filter,
    string,
    readonly (string | number)[],
    Record<string, string>?,
  ][] = [
    ["source", "Channel", r.options.sources],
    ["platform", "Signup platform", r.options.platforms],
    ["sport", "Sport", r.options.sports, sports],
    ["mode", "Competition", Object.keys(modes), modes],
    ["season", "Season", r.options.seasons],
    ["week", "Round", r.options.weeks],
  ];
  const tile = (m: Metric) => {
    const target = r.targets.find((x) => x.metric === m.id);
    return (
      <button
        key={m.id}
        className="ci-tile"
        aria-pressed={m.id === focus}
        onClick={() => {
          choose(m.id === focus ? "" : m.id);
          document.getElementById("ci-top")?.scrollIntoView({ block: "start" });
        }}
      >
        <span>{m.name}</span>
        <strong>{show(m.value, m.unit)}</strong>
        <Delta m={m} />
        {m.previous != null && <small>Prior {show(m.previous, m.unit)}</small>}
        {target?.target != null && !filtered && (
          <small>
            {r.month} goal {show(target.target, m.unit)} ·{" "}
            {show(target.progress, "%")}
          </small>
        )}
      </button>
    );
  };
  return (
    <section
      className="ci"
      aria-label="Commercial intelligence"
      aria-busy={busy}
    >
      <div className="ci-hide ci-head">
        <div className="ci-row ci-brand">
          <small>OWNER &nbsp; / &nbsp; INSIGHTS</small>
          <a href="#owner-actions">Operations ↓</a>
        </div>
        <nav aria-label="Business sections">
          {short.map((s, i) => (
            <button
              key={s}
              aria-current={section === i ? "page" : undefined}
              onClick={() => navigate(i)}
            >
              {s}
            </button>
          ))}
        </nav>
        <div className="ci-row ci-selects">
          <select
            aria-label="Section"
            value={section}
            onChange={(e) => navigate(+e.target.value)}
          >
            {sections.map((s, i) => (
              <option key={s} value={i}>
                {short[i]}
              </option>
            ))}
          </select>
          <select
            aria-label="Date range"
            value={q.period ?? "30"}
            onChange={(e) => {
              const period = e.target.value;
              const updated = {
                ...q,
                period,
                month: undefined,
                start: undefined,
                end: undefined,
              };
              if (period === "custom") query({ ...updated, start: a, end: b });
              else void reload(updated);
            }}
          >
            {Object.entries(periods).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        {q.period === "custom" && (
          <form
            className="ci-form"
            onSubmit={(e) => {
              const d = data(e);
              void reload({
                ...q,
                start: d.start,
                end: d.end,
                month: undefined,
              });
            }}
          >
            <label>
              From
              <input
                required
                name="start"
                type="date"
                max={r.today}
                defaultValue={a}
              />
            </label>
            <label>
              To
              <input
                required
                name="end"
                type="date"
                max={r.today}
                defaultValue={b}
              />
            </label>
            <button>Apply dates</button>
          </form>
        )}
        <div className="ci-row ci-range">
          <div>
            <b>
              {date(a)} – {date(b)}
            </b>
            <small>
              Sydney · {b === r.today ? "partial today · " : ""}as of{" "}
              {r.stamp.slice(11, 16)}
              {compare
                ? " · vs " + date(start) + " – " + date(end)
                : " · no prior data"}
            </small>
          </div>
          <button onClick={() => void reload(q)}>Refresh</button>
        </div>
        <details>
          <summary>
            {filtered
              ? "Filters active · " +
                controls
                  .map(([k]) => q[k])
                  .filter(Boolean)
                  .join(" / ")
              : "Filters and reporting scope"}
          </summary>
          <p>
            Signup channel and platform filter customers. Sport filters packs,
            cards, trade breakdowns and teams. Format, season and round apply to
            competitions. Use the full company view for investor exports.
          </p>
          <form
            key={JSON.stringify(q)}
            className="ci-form"
            onSubmit={(e) => {
              const d = data(e);
              void reload({
                ...q,
                ...Object.fromEntries(
                  controls.map(([k]) => [k, d[k] || undefined]),
                ),
              });
            }}
          >
            {controls.map(([k, label, opts, names]) => (
              <label key={k}>
                {label}
                <select name={k} defaultValue={q[k] ?? ""}>
                  <option value="">All</option>
                  {opts.map((x) => (
                    <option key={x} value={x}>
                      {names?.[x] ?? x}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <button>Apply filters</button>
            <button
              type="button"
              onClick={() =>
                void reload({ period: q.period, start: q.start, end: q.end })
              }
            >
              Clear filters
            </button>
          </form>
        </details>
        <span role="status">{busy ? "Updating…" : notice}</span>
      </div>
      {section === 0 && (
        <Inbox
          r={r}
          save={save}
          open={(selection, limit) => void reload(selection, undefined, limit)}
        />
      )}
      <div id="ci-top" className="ci-row ci-hide">
        <h2>{sections[section]}</h2>
        {section > 0 && <button onClick={() => navigate(0)}>Overview</button>}
      </div>
      {section === 0 && declines.length > 0 && (
        <div className="ci-box">
          <h3>
            Review changes of {threshold ?? r.delivery.threshold}% or more
          </h3>
          {declines.map((m) => (
            <p key={m.id}>
              {m.name} · {show(delta(m), "%")} · Check{" "}
              {
                [
                  "",
                  "verification drop-off",
                  "cohort maturity and activity coverage",
                  "provider mix and receipt reviews",
                  "listing conversion",
                  "round schedule",
                  "channel mix",
                ][m.section]
              }
              .
            </p>
          ))}
        </div>
      )}
      {section === 0 && threshold && (
        <Grid
          item={{
            section: 0,
            name: "Founder summary",
            columns: ["Measure", "Actual", "Prior", "Change"],
            rows: highlights.map((m) => [
              m.name,
              show(m.value, m.unit),
              show(m.previous, m.unit),
              show(delta(m), "%"),
            ]),
            note: "Gross change is before fees. See Financials for confirmed revenue and Targets for the full monthly scorecard.",
          }}
        />
      )}
      {drill && (
        <div className="ci-box ci-focus">
          <div className="ci-row">
            <h3>{drill.name}</h3>
            <button aria-label="Close metric" onClick={() => choose("")}>
              ×
            </button>
          </div>
          <strong>{show(drill.value, drill.unit)}</strong>
          <Delta m={drill} />
          <p>{drill.note}</p>
          <p>Previous {show(drill.previous, drill.unit)}</p>
          {drill.id === "gross" && (
            <p>
              Currently under review{" "}
              {show(
                r.metrics.find((m) => m.id === "review")?.value ?? null,
                "AUD",
              )}
              . See provider receipts and internal reconciliation for the split.
            </p>
          )}
          {drill.id === "referred" && (
            <p>
              Each point uses referred registrations divided by all new
              registrations in that interval. Days without signups are left
              blank.
            </p>
          )}
          {section === 0 && (
            <button onClick={() => go(drill.section)}>
              Explore {sections[drill.section]} →
            </button>
          )}
        </div>
      )}
      {section === 3 && <Books r={r} save={save} />}
      {section === 0 && (
        <div className="ci-kpis">{visible.slice(0, 4).map(tile)}</div>
      )}
      {section <= 6 && <Trend key={key + a + b} defaultKey={key} r={r} />}
      {section <= 6 && (
        <>
          <div className="ci-kpis">
            {visible
              .slice(section === 0 ? 4 : 0)
              .filter((x) => section === 0 || x.value != null)
              .map(tile)}
          </div>
          {section !== 0 && visible.some((x) => x.value == null) && (
            <details className="ci-box">
              <summary>Unavailable or incomplete measures</summary>
              {visible
                .filter((x) => x.value == null)
                .map((m) => (
                  <p key={m.id}>
                    <b>{m.name}</b> · {m.note}
                  </p>
                ))}
            </details>
          )}
          {r.tables
            .filter((t) => t.section === section)
            .map((t) =>
              t.private ? (
                <details key={t.name}>
                  <summary>{t.name}</summary>
                  <Grid item={t} />
                </details>
              ) : (
                <Grid key={t.name} item={t} />
              ),
            )}
          <p>
            — Insufficient historical data or no applicable denominator.{" "}
            {section === 0 || section === 2
              ? "Anonymous native opens include internal accounts. First observed " +
                (r.tracking ?? "date unavailable") +
                "."
              : ""}{" "}
            Select a figure for its definition.
          </p>
        </>
      )}
      {section === 7 && (
        <Performance
          r={r}
          save={save}
          load={(args) => void reload({ ...q, ...args })}
        />
      )}
      {[3, 7].includes(section) && (
        <details className="ci-box">
          <summary>Owner change history</summary>
          {[...r.records].reverse().map((x) => (
            <p key={x.seq}>
              #{x.seq} · {x.time.slice(0, 16)} · {x.kind} ·{" "}
              {Object.entries(x.data)
                .map(([key, v]) => key + " " + String(v))
                .join(" · ")}
            </p>
          ))}
          {!r.records.length && <p>No manual entries recorded.</p>}
        </details>
      )}
      {section === 8 &&
        (filtered ? (
          <button
            onClick={() =>
              void reload({ period: q.period, start: q.start, end: q.end })
            }
          >
            Clear filters for company report
          </button>
        ) : (
          <Investor r={r} />
        ))}
    </section>
  );
}
