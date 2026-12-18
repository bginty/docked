export const sections = [
  "Overview",
  "Customer Growth",
  "Engagement & Retention",
  "Revenue & Financials",
  "Marketplace",
  "Competitions",
  "Marketing & Acquisition",
  "Targets & Performance",
  "Investor Reports",
] as const;
export const periods: Record<string, string> = {
  today: "Today",
  yesterday: "Yesterday",
  7: "Last 7 days",
  30: "Last 30 days",
  90: "Last 90 days",
  month: "This month",
  last: "Previous month",
  year: "Year to date",
  all: "All time",
  custom: "Custom dates",
};
export const channels = [
  "Google Ads",
  "Meta Ads",
  "TikTok Ads",
  "Influencer",
  "Sporting partner",
  "Organic",
  "Direct",
  "Referral",
  "Other",
  "Unknown",
] as const;
export const categories = [
  "Supabase",
  "Hosting",
  "Sports data",
  "Software",
  "SMS and email",
  "Payment processing",
  "Marketing",
  "Influencers",
  "Competition prizes",
  "Legal and compliance",
  "Contractors",
  "Development",
  "Other operating",
] as const;
export const financialFields = {
  recognised: "Recognised revenue",
  expenses: "Operating expenses incl. variable",
  variable: "Variable costs",
  fees: "Provider fees",
  deposits: "Net settlements received",
  outflows: "Cash paid excluding withheld fees",
  tax: "GST / taxes",
  owed: "Outstanding settlements",
  committed: "Outstanding commitments",
};
export const goals = {
  registered: ["Total registered", 150, 400, 1000],
  active: ["Active customers", 90, 240, 600],
  paying: ["Paying customers", 30, 80, 200],
  gross: ["Gross purchases", 2500, 6000, 15000],
  opens: ["App opens", 1500, 4000, 10000],
  share: ["Active share", 60],
  week4: ["Week 4 return", 40],
  conversion: ["Payer conversion", 25],
  repeat: ["30-day repeat", 40],
  referred: ["Referral share", 30],
  paidCost: ["Paid cost per verified", 10],
  payback: ["CAC payback", 3],
} as const;
export const sports: Record<string, string> = {
  afl: "Aussie Rules",
  nrl: "Rugby League",
  nfl: "American Football",
};
export const modes: Record<string, string> = {
  OPEN: "All Star",
  SALARY_CAP: "Traditional",
  CORE_ONLY: "Core",
};
export type Goal = keyof typeof goals;
export type Filter = {
  period?: string;
  start?: string;
  end?: string;
  month?: string;
  source?: string;
  platform?: string;
  sport?: string;
  season?: string;
  week?: string;
  mode?: string;
};
export type Expense = {
  category: string;
  cost: number;
  frequency: string;
  channel: string;
  start: string;
  end?: string;
  replaces?: number;
};
export type Closing = Record<keyof typeof financialFields, number> & {
  month: string;
};
export type Delivery = {
  daily: boolean;
  weekly: boolean;
  monthly: boolean;
  threshold: number;
};
export type Change =
  | { kind: "target"; data: { month: string; metric: Goal; value: number } }
  | { kind: "expense"; data: Expense }
  | { kind: "close"; data: Closing }
  | { kind: "delivery"; data: Delivery };
export type Audit = Change & { seq: number; time: string };
export type Dispatch = {
  starts: string;
  ends: string;
  cadence: string;
  generated: string;
  threshold: number;
  summary: { current: Record<string, number>; prior: Record<string, number> };
};
export type Unit = "AUD" | "%" | "credits" | "hours" | "months" | "";
export type Value = number | null;
export type Metric = {
  id: string;
  name: string;
  unit: Unit;
  section: number;
  note: string;
  value: Value;
  previous: Value;
  inverse: boolean;
};
export type Table = {
  section: number;
  name: string;
  columns: string[];
  rows: (string | number | null)[][];
  note: string;
  private?: boolean;
};
export const show = (n: Value, unit: Unit = "") =>
  n == null
    ? "—"
    : (Object.is(n, -0) ? 0 : n).toLocaleString("en-AU", {
        maximumFractionDigits: 2,
        ...(unit === "AUD"
          ? { currency: "AUD", style: "currency" as const }
          : {}),
      }) + (unit === "%" ? "%" : unit && unit !== "AUD" ? " " + unit : "");
export const change = (v: Value, p: Value) =>
  v == null || p == null || p === 0 ? null : (100 * (v - p)) / Math.abs(p);
export function roundModel(pre: number, raise: number, share: number) {
  if (
    ![pre, raise, share].every(Number.isFinite) ||
    pre <= 0 ||
    raise < 0 ||
    share < 0 ||
    share > 100
  )
    return null;
  const post = pre + raise,
    investor = (100 * raise) / post,
    remaining = (pre / post) * share;
  return {
    post,
    investor,
    remaining,
    dilution: share - remaining,
    others: ((100 - share) * pre) / post,
  };
}
