/** Inputs, presets, URL parsing, formatting and copy for the planner. Client-safe. */
import {
  KILL_RUNTIME_WEEKS,
  POWER,
  type Analysis,
  type Confidence,
  type ExperimentInputs,
} from "./experiment-stats";

export type Currency = "EUR" | "GBP" | "USD";
export const CURRENCIES: readonly Currency[] = ["EUR", "GBP", "USD"];
export const CURRENCY_SYMBOL: Record<Currency, string> = { EUR: "€", GBP: "£", USD: "$" };

export interface PlannerInputs extends ExperimentInputs {
  currency: Currency;
}

export const DEFAULT_INPUTS: PlannerInputs = {
  visitors: 8000,
  baseline: 4,
  lift: 15,
  value: 300,
  cost: 4000,
  horizon: 12,
  confidence: 95,
  currency: "EUR",
};

export type NumericKey = "visitors" | "baseline" | "lift" | "value" | "cost" | "horizon";

export interface Limit {
  min: number;
  max: number;
  decimals: number;
}

export const LIMITS: Record<NumericKey, Limit> = {
  visitors: { min: 100, max: 10_000_000, decimals: 0 },
  baseline: { min: 0.1, max: 50, decimals: 1 },
  lift: { min: 1, max: 100, decimals: 1 },
  value: { min: 1, max: 100_000, decimals: 0 },
  cost: { min: 100, max: 1_000_000, decimals: 0 },
  horizon: { min: 1, max: 52, decimals: 0 },
};

const NUMERIC_KEYS: readonly NumericKey[] = ["visitors", "baseline", "lift", "value", "cost", "horizon"];

export function clampTo(limit: Limit, n: number): number {
  const factor = 10 ** limit.decimals;
  const rounded = Math.round(n * factor) / factor;
  return Math.min(limit.max, Math.max(limit.min, rounded));
}

export interface Preset {
  name: string;
  inputs: Omit<PlannerInputs, "currency">;
}

export const PRESETS: readonly Preset[] = [
  {
    name: "B2B SaaS trial",
    inputs: { visitors: 3500, baseline: 2.5, lift: 20, value: 1800, cost: 6000, horizon: 26, confidence: 95 },
  },
  {
    name: "Ecommerce checkout",
    inputs: { visitors: 60000, baseline: 3, lift: 8, value: 85, cost: 5000, horizon: 12, confidence: 95 },
  },
  {
    name: "Landing page signup",
    inputs: { visitors: 2500, baseline: 12, lift: 10, value: 12, cost: 3500, horizon: 8, confidence: 90 },
  },
];

/** Reads shared-link query params. Unknown or invalid values are dropped, numbers are clamped. */
export function parseSearch(search: Record<string, unknown>): Partial<PlannerInputs> {
  const out: Partial<PlannerInputs> = {};
  for (const key of NUMERIC_KEYS) {
    const raw = search[key];
    const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : Number.NaN;
    if (Number.isFinite(n)) out[key] = clampTo(LIMITS[key], n);
  }
  const confidence = Number(search["confidence"]);
  if (confidence === 90 || confidence === 95) out.confidence = confidence satisfies Confidence;
  const currency = search["currency"];
  if (typeof currency === "string") {
    const match = CURRENCIES.find((c) => c === currency.toUpperCase());
    if (match) out.currency = match;
  }
  return out;
}

export function toQueryString(inputs: PlannerInputs): string {
  const params = new URLSearchParams();
  for (const key of NUMERIC_KEYS) params.set(key, String(inputs[key]));
  params.set("confidence", String(inputs.confidence));
  params.set("currency", inputs.currency);
  return params.toString();
}

/* ---------- formatting (fixed locale so server and browser agree) ---------- */

const LOCALE = "en-GB";

export function formatNumber(n: number, maxDecimals = 0): string {
  if (!Number.isFinite(n)) return "n/a";
  return new Intl.NumberFormat(LOCALE, { maximumFractionDigits: maxDecimals }).format(n);
}

export function formatMoney(n: number, currency: Currency): string {
  if (!Number.isFinite(n)) return "n/a";
  const decimals = Math.abs(n) < 100 && !Number.isInteger(n) ? 2 : 0;
  return `${CURRENCY_SYMBOL[currency]}${new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n)}`;
}

export function formatPercent(n: number): string {
  if (!Number.isFinite(n)) return "n/a";
  if (n > 1000) return ">1,000%";
  const decimals = n < 1 ? 2 : n < 100 ? 1 : 0;
  return `${formatNumber(n, decimals)}%`;
}

export function formatWeeks(weeks: number): string {
  if (!Number.isFinite(weeks)) return "n/a";
  if (weeks > 104) return `${formatNumber(weeks / 52, 1)} years`;
  const value = formatNumber(weeks, weeks < 10 ? 1 : 0);
  return `${value} ${value === "1" ? "week" : "weeks"}`;
}

export function formatDays(days: number): string {
  if (!Number.isFinite(days)) return "n/a";
  return `${formatNumber(days)} ${days === 1 ? "day" : "days"}`;
}

/* ---------- copy ---------- */

export function verdictSentence(inputs: PlannerInputs, a: Analysis): string {
  const lift = formatPercent(inputs.lift);
  switch (a.reason) {
    case "unrealistic-lift":
      return `A ${lift} relative lift is a wish, not a forecast. Most tests land in single digits - plan on a number you could defend, then ask again.`;
    case "cannot-pay-back":
      return `You need a ${formatPercent(a.breakEvenLift)} lift just to earn back ${formatMoney(inputs.cost, inputs.currency)} in ${formatWeeks(inputs.horizon)}, and you are expecting ${lift}. It cannot pay back - put the budget somewhere that can.`;
    case "too-slow":
      return `A trustworthy answer takes ${formatWeeks(a.runtimeWeeks)}. Anything past ${KILL_RUNTIME_WEEKS} weeks is a science project, not a test - this page does not have the traffic for it.`;
    case "slow-but-pays":
      return `It pays back, but ${formatWeeks(a.runtimeWeeks)} is too slow to learn from. Test a bolder change, cut variants, or move it to a higher-traffic page.`;
    case "fast-and-pays":
      return `Answer in ${formatDays(a.runtimeDays)}, break-even at a ${formatPercent(a.breakEvenLift)} lift, cost covered after ${formatWeeks(a.paybackWeeks)} of the win. Stop debating and ship it.`;
  }
}

export function buildSummary(inputs: PlannerInputs, a: Analysis, link: string): string {
  const money = (n: number) => formatMoney(n, inputs.currency);
  return [
    "Worth It? - experiment ROI check",
    `Verdict: ${a.verdict}`,
    verdictSentence(inputs, a),
    "",
    "Inputs",
    `- Weekly visitors: ${formatNumber(inputs.visitors)}`,
    `- Baseline conversion rate: ${formatPercent(inputs.baseline)}`,
    `- Expected relative lift: ${formatPercent(inputs.lift)}`,
    `- Value per conversion: ${money(inputs.value)}`,
    `- Experiment cost: ${money(inputs.cost)}`,
    `- Payback horizon: ${formatWeeks(inputs.horizon)}`,
    `- Confidence: ${inputs.confidence}% (power ${POWER * 100}%)`,
    "",
    "Results",
    `- Sample size: ${formatNumber(a.samplePerVariant)} per variant (${formatNumber(a.sampleTotal)} total)`,
    `- Runtime: ${formatDays(a.runtimeDays)} (${formatWeeks(a.runtimeWeeks)}) at a 50/50 split`,
    `- If the lift is real: ${money(a.extraRevenuePerWeek)} extra per week, ${money(a.extraRevenueOverHorizon)} over ${formatWeeks(inputs.horizon)}`,
    `- Break-even lift: ${formatPercent(a.breakEvenLift)}`,
    `- Payback time: ${formatWeeks(a.paybackWeeks)}`,
    "",
    link,
  ].join("\n");
}
