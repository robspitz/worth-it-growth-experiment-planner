/** Inputs, presets, URL parsing, formatting and copy for the planner. Client-safe. */
import {
  DEFAULT_CHANCE,
  KILL_RUNTIME_WEEKS,
  MIN_RUNTIME_DAYS,
  MAX_REALISTIC_LIFT,
  analyse,
  type Analysis,
  type Confidence,
  type ExperimentInputs,
  type Power,
} from "./experiment-stats";

export type Currency = "EUR" | "GBP" | "USD";
export const CURRENCIES: readonly Currency[] = ["EUR", "GBP", "USD"];
export const CURRENCY_SYMBOL: Record<Currency, string> = { EUR: "€", GBP: "£", USD: "$" };
export const POWERS: readonly Power[] = [70, 80, 90];
export const VARIANT_COUNTS = [2, 3, 4, 5] as const;

export interface PlannerInputs extends ExperimentInputs {
  currency: Currency;
  experimentName?: string;
  metric?: string;
  /** An incomplete Growth Leak handoff must not use the example value. */
  valueRequired?: boolean;
}

export const DEFAULT_INPUTS: PlannerInputs = {
  visitors: 8000,
  allocation: 100,
  variants: 2,
  baseline: 4,
  lift: 15,
  chance: DEFAULT_CHANCE,
  value: 300,
  cost: 4000,
  horizon: 12,
  confidence: 95,
  power: 80,
  currency: "USD",
};

export type NumericKey =
  | "visitors"
  | "allocation"
  | "variants"
  | "baseline"
  | "lift"
  | "chance"
  | "value"
  | "cost"
  | "horizon";

export interface Limit {
  min: number;
  max: number;
  decimals: number;
}

export const LIMITS: Record<NumericKey, Limit> = {
  visitors: { min: 1, max: 10_000_000, decimals: 0 },
  allocation: { min: 5, max: 100, decimals: 0 },
  variants: { min: 2, max: 5, decimals: 0 },
  baseline: { min: 0.1, max: 50, decimals: 1 },
  lift: { min: 1, max: 100, decimals: 1 },
  chance: { min: 1, max: 90, decimals: 0 },
  value: { min: 1, max: 100_000, decimals: 0 },
  cost: { min: 100, max: 1_000_000, decimals: 0 },
  horizon: { min: 1, max: 52, decimals: 0 },
};

const NUMERIC_KEYS: readonly NumericKey[] = [
  "visitors",
  "allocation",
  "variants",
  "baseline",
  "lift",
  "chance",
  "value",
  "cost",
  "horizon",
];

export function clampTo(limit: Limit, n: number): number {
  const factor = 10 ** limit.decimals;
  const rounded = Math.round(n * factor) / factor;
  return Math.min(limit.max, Math.max(limit.min, rounded));
}

export interface Preset {
  name: string;
  inputs: Omit<PlannerInputs, "currency">;
}

/** Presets keep the default chance of winning unless one sets its own. */
const PRESET_BASE = { allocation: 100, variants: 2, power: 80, chance: DEFAULT_CHANCE } as const;

export const PRESETS: readonly Preset[] = [
  {
    name: "B2B SaaS trial",
    inputs: { ...PRESET_BASE, visitors: 3500, baseline: 2.5, lift: 20, value: 1800, cost: 6000, horizon: 26, confidence: 95 },
  },
  {
    name: "Ecommerce checkout",
    inputs: { ...PRESET_BASE, visitors: 60000, baseline: 3, lift: 8, value: 85, cost: 5000, horizon: 12, confidence: 95 },
  },
  {
    name: "Landing page signup",
    inputs: { ...PRESET_BASE, visitors: 2500, baseline: 12, lift: 10, value: 12, cost: 3500, horizon: 8, confidence: 90 },
  },
];

/**
 * Reads shared-link query params. Unknown or invalid values are dropped and numbers are clamped,
 * so links made before allocation, variants, power and chance of winning existed still load with the defaults.
 */
export function parseSearch(search: Record<string, unknown>): Partial<PlannerInputs> {
  const out: Partial<PlannerInputs> = {};
  for (const key of NUMERIC_KEYS) {
    const raw = search[key];
    const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : Number.NaN;
    if (Number.isFinite(n)) out[key] = clampTo(LIMITS[key], n);
  }
  if (search["valueRequired"] === true || search["valueRequired"] === "true") out.valueRequired = true;
  const confidence = Number(search["confidence"]);
  if (confidence === 90 || confidence === 95) out.confidence = confidence satisfies Confidence;
  const power = Number(search["power"]);
  if (power === 70 || power === 80 || power === 90) out.power = power satisfies Power;
  const currency = search["currency"];
  if (typeof currency === "string") {
    const match = CURRENCIES.find((c) => c === currency.toUpperCase());
    if (match) out.currency = match;
  }
  for (const key of ["experimentName", "metric"] as const) {
    const raw = search[key];
    if (typeof raw === "string" && raw.trim()) out[key] = raw.trim().slice(0, 200);
  }
  return out;
}

/** Growth Leak sends query-style fragments. Invalid fields never overwrite inputs. */
export function parseGrowthLeakFragment(fragment: string, base: PlannerInputs): Partial<PlannerInputs> | null {
  const raw = fragment.replace(/^#\??/, "");
  if (!raw.includes("=") || /%(?![\da-f]{2})/i.test(raw.replace(/%(?=&|$)/g, ""))) return null;
  const params = new URLSearchParams(raw);
  const fields = new Map([...params].map(([key, value]) => [key.toLowerCase(), value]));
  const first = (keys: string[]) => keys.map((key) => fields.get(key)?.trim()).find(Boolean);
  const rate = (keys: string[]) => {
    const value = first(keys);
    if (!value || !/^\d+(?:\.\d+)?\s*%?$/.test(value)) return undefined;
    const n = Number(value.replace(/\s*%$/, ""));
    const percent = value.endsWith("%") || n > 1 ? n : n * 100;
    return percent > 0 && percent <= 100 ? percent : undefined;
  };
  const out: Partial<PlannerInputs> = {};
  const name = first(["name", "experiment", "title"]);
  const metric = first(["metric"]);
  if (name) out.experimentName = name.slice(0, 200);
  if (metric) out.metric = metric.slice(0, 200);
  const current = rate(["current", "currentrate", "from"]);
  const target = rate(["target", "targetrate", "to"]);
  if (current !== undefined) out.baseline = clampTo(LIMITS.baseline, current);
  if (target !== undefined) {
    out.lift = clampTo(LIMITS.lift, (target / (out.baseline ?? base.baseline) - 1) * 100);
  }
  const positive = (keys: string[]) => {
    const rawValue = first(keys);
    if (!rawValue) return undefined;
    const n = Number(rawValue.replace(/,/g, ""));
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };
  // An average month is 52/12 weeks, not four weeks.
  const monthlyTraffic = positive(["monthlyvisitors", "monthlytraffic", "visitorspermonth", "trafficpermonth"]);
  const weeklyTraffic = positive(["weeklyvisitors", "weeklytraffic", "visitorsperweek", "trafficperweek"]);
  const traffic = positive(["traffic", "visitors"]);
  const trafficPeriod = first(["trafficperiod", "trafficunit", "visitorsperiod", "visitorsunit", "period", "unit"])?.toLowerCase();
  const monthly = trafficPeriod === "monthly" || trafficPeriod === "month" || trafficPeriod === "per month";
  const weekly = !trafficPeriod || ["weekly", "week", "per week"].includes(trafficPeriod);
  const visitors = weeklyTraffic ?? (monthlyTraffic !== undefined ? monthlyTraffic * 12 / 52 :
    traffic !== undefined ? monthly ? traffic * 12 / 52 : weekly ? traffic : undefined : undefined);
  if (visitors !== undefined) out.visitors = clampTo(LIMITS.visitors, visitors);
  const perConversion = positive(["revenuepercustomer", "revenue-per-customer", "revenue_per_customer", "valueperconversion", "revenueperconversion", "valuepercustomer", "ltv"]);
  const revenuePeriod = first(["revenueperiod", "revenueunit", "valueperiod", "valueunit"])?.toLowerCase();
  // A monthly aggregate is not the value of one additional conversion.
  const aggregateRevenue = revenuePeriod && !["conversion", "customer", "per conversion", "per customer"].includes(revenuePeriod);
  const value = perConversion ?? (aggregateRevenue ? undefined : positive(["value", "revenue"]));
  if (value !== undefined) out.value = clampTo(LIMITS.value, value);
  if (!Object.keys(out).length) return null;
  if (value === undefined) out.valueRequired = true;
  return out;
}

export function toQueryString(inputs: PlannerInputs): string {
  const params = new URLSearchParams();
  for (const key of NUMERIC_KEYS) params.set(key, String(inputs[key]));
  params.set("confidence", String(inputs.confidence));
  params.set("power", String(inputs.power));
  params.set("currency", inputs.currency);
  if (inputs.valueRequired) params.set("valueRequired", "true");
  if (inputs.experimentName) params.set("experimentName", inputs.experimentName);
  if (inputs.metric) params.set("metric", inputs.metric);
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
  const abs = Math.abs(n);
  const decimals = abs < 100 && !Number.isInteger(abs) ? 2 : 0;
  return `${n < 0 ? "-" : ""}${CURRENCY_SYMBOL[currency]}${new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(abs)}`;
}

export function formatPercent(n: number): string {
  if (!Number.isFinite(n)) return "n/a";
  if (n > 1000) return ">1,000%";
  const decimals = Math.abs(n) < 1 ? 2 : Math.abs(n) < 100 ? 1 : 0;
  return `${formatNumber(n, decimals)}%`;
}

/** A converted conversion rate, always two decimals: 3% lifted by 8% reads as 3.24%. */
export function formatRate(n: number): string {
  if (!Number.isFinite(n)) return "n/a";
  return `${new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}%`;
}

/** The rate the baseline becomes at the expected lift. */
export function liftedRate(inputs: Pick<PlannerInputs, "baseline" | "lift">): string {
  return formatRate(inputs.baseline * (1 + inputs.lift / 100));
}

export function formatMultiple(n: number): string {
  if (!Number.isFinite(n)) return "n/a";
  return `${formatNumber(n, Math.abs(n) < 100 ? 1 : 0)}x`;
}

/** ROI as a percentage, uncapped: 28.4x reads as 2,840%. */
export function formatRoiPercent(multiple: number): string {
  if (!Number.isFinite(multiple)) return "n/a";
  return `${formatNumber(multiple * 100)}%`;
}

/** "a 15%" or "an 8%", so sentences read properly whatever the number. */
export function withArticle(formatted: string): string {
  return `${/^(8|11[.,%]|18[.,%])/.test(formatted) ? "an" : "a"} ${formatted}`;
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

function joinOr(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  if (parts.length === 2) return `${parts[0]} or ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")}, or ${parts[parts.length - 1]}`;
}

/** Ways to speed the test up. Only names levers that exist as inputs right now. */
function speedLevers(inputs: PlannerInputs): string {
  const levers = ["test a bolder change"];
  if (inputs.variants > 2) levers.push("cut variants");
  if (inputs.allocation < 100) levers.push("enter more of your traffic");
  levers.push("move it to a higher-traffic page");
  const sentence = joinOr(levers);
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`;
}

export function verdictSentence(inputs: PlannerInputs, a: Analysis): string {
  const lift = formatPercent(inputs.lift);
  const chance = withArticle(formatPercent(inputs.chance));
  const money = (n: number) => formatMoney(n, inputs.currency);
  switch (a.reason) {
    case "unrealistic-lift":
      return `A relative lift of ${lift} is a wish, not a forecast. Most tests land in single digits - plan on a number you could defend, then ask again.`;
    case "cannot-pay-back":
      return `At ${chance} chance of winning, you need ${withArticle(formatPercent(a.breakEvenLift))} lift just to earn back ${money(inputs.cost)} in ${formatWeeks(inputs.horizon)}, and you are expecting ${lift}. The expected return is negative - put the budget somewhere that can pay.`;
    case "too-slow":
      return `A trustworthy answer takes ${formatWeeks(a.runtimeWeeks)}. Anything past ${KILL_RUNTIME_WEEKS} weeks is a science project, not a test - this setup does not have the traffic for it.`;
    case "slow-to-learn":
      return `It pays back on expected value, but ${formatWeeks(a.runtimeWeeks)} is too slow to learn from, whatever the upside. ${speedLevers(inputs)}`;
    case "slow-thin-payoff":
      return `${formatWeeks(a.runtimeWeeks)} of waiting for ${money(a.expectedNetRevenue)} expected net at ${chance} chance of winning is a thin return on ${money(inputs.cost)}. Swing bigger: ${speedLevers(inputs).replace(/^./, (c) => c.toLowerCase())}`;
    case "slow-but-worth-it":
      return `${formatWeeks(a.runtimeWeeks)} is slower than ideal, but weighted for ${chance} chance of winning this still returns ${money(a.expectedNetRevenue)} net on a ${money(inputs.cost)} bet - ${formatMultiple(a.expectedRoiMultiple)} your money, on expected value. Worth the wait - run it.`;
    case "fast-and-pays":
      return `${
        a.runtimeFloored
          ? `Sample is in after ${formatDays(a.sampleRuntimeDays)}, so run the full ${MIN_RUNTIME_DAYS}`
          : `Answer in ${formatDays(a.runtimeDays)}`
      }, break-even at ${withArticle(formatPercent(a.breakEvenLift))} lift, ${money(a.expectedNetRevenue)} expected net at ${chance} chance of winning. Stop debating and run it.`;
  }
}

export interface LeverItem {
  label: string;
  value: string;
  note: string;
}

export interface LeverAdvice {
  title: string;
  headline: string;
  items: LeverItem[];
}

/** "What would make this a clear yes?" - the biggest lever, with numbers from the current inputs. */
export function leverAdvice(inputs: PlannerInputs, a: Analysis): LeverAdvice {
  const money = (n: number) => formatMoney(n, inputs.currency);
  const L = a.levers;
  const lift = formatPercent(inputs.lift);
  const chance = formatPercent(inputs.chance);

  const traffic = (weeks: 2 | 4): LeverItem => {
    const needed = weeks === 2 ? L.trafficFor2Weeks : L.trafficFor4Weeks;
    return {
      label: `Traffic for a ${weeks}-week runtime`,
      value: `${formatNumber(needed)} / week`,
      note: `${formatMultiple(needed / inputs.visitors)} your ${formatNumber(inputs.visitors)} weekly visitors`,
    };
  };
  const liftFor = (weeks: 2 | 4): LeverItem => {
    const needed = weeks === 2 ? L.liftFor2Weeks : L.liftFor4Weeks;
    return {
      label: `Lift for a ${weeks}-week runtime`,
      value: formatPercent(needed),
      note:
        needed > MAX_REALISTIC_LIFT
          ? "At current traffic - not a realistic ask"
          : `At current traffic - you expect ${lift}`,
    };
  };
  const maxCost: LeverItem = {
    label: "Maximum justifiable cost",
    value: money(L.maxCost),
    note: `Break-even spend at ${withArticle(lift)} lift and ${withArticle(chance)} chance of winning over ${formatWeeks(inputs.horizon)} - you plan ${money(inputs.cost)}`,
  };
  const runItChance: LeverItem = {
    label: "Win chance needed for RUN IT",
    value: Number.isFinite(L.runItChance) ? formatPercent(L.runItChance) : "Not achievable by chance alone",
    note: Number.isFinite(L.runItChance)
      ? `At your current lift, cost and ${formatWeeks(a.runtimeWeeks)} runtime - only use this chance if evidence supports it. It includes the change working and the test detecting it.`
      : a.runtimeWeeks > 6
        ? "Runtime must come down to 6 weeks or less first, whatever the payoff."
        : "No chance within the 1-90% input range makes this setup a RUN IT. Change the lift or cost too.",
  };
  const free: LeverItem[] = [];
  if (inputs.allocation < 100) {
    free.push({
      label: "Runtime at 100% allocation",
      value: formatWeeks(L.runtimeWeeksAtFullAllocation),
      note: `Down from ${formatWeeks(a.runtimeWeeks)} at ${formatPercent(inputs.allocation)} of traffic`,
    });
  }
  if (inputs.variants > 2) {
    free.push({
      label: "Runtime with 2 arms",
      value: formatWeeks(L.runtimeWeeksWithTwoArms),
      note: `Down from ${formatWeeks(a.runtimeWeeks)} with ${inputs.variants} arms`,
    });
  }

  const speedHeadline = (target: 2 | 4, alreadyYes: boolean): string => {
    const lead = alreadyYes ? "Already a yes. " : "";
    if (inputs.allocation < 100 && L.runtimeWeeksAtFullAllocation <= target) {
      return `${lead}Enter 100% of your traffic and this runs in ${formatWeeks(L.runtimeWeeksAtFullAllocation)}. That is the cheapest fix you have.`;
    }
    if (inputs.variants > 2 && L.runtimeWeeksWithTwoArms <= target) {
      return `${lead}Cut to 2 arms and this runs in ${formatWeeks(L.runtimeWeeksWithTwoArms)}. Every extra arm is costing you time.`;
    }
    if (!alreadyYes) {
      // A free lever that flips the verdict on its own beats buying traffic.
      if (inputs.allocation < 100 && analyse({ ...inputs, allocation: 100 }).verdict === "RUN IT") {
        return `Enter 100% of your traffic and this becomes a RUN IT - ${formatWeeks(L.runtimeWeeksAtFullAllocation)} instead of ${formatWeeks(a.runtimeWeeks)}. That is the cheapest fix you have.`;
      }
      if (inputs.variants > 2 && analyse({ ...inputs, variants: 2 }).verdict === "RUN IT") {
        return `Cut to 2 arms and this becomes a RUN IT - ${formatWeeks(L.runtimeWeeksWithTwoArms)} instead of ${formatWeeks(a.runtimeWeeks)}. Every extra arm is costing you time.`;
      }
    }
    const neededTraffic = target === 2 ? L.trafficFor2Weeks : L.trafficFor4Weeks;
    const neededLift = target === 2 ? L.liftFor2Weeks : L.liftFor4Weeks;
    const x = formatMultiple(neededTraffic / inputs.visitors);
    const need = alreadyYes ? "You would need" : "You need";
    if (neededLift > MAX_REALISTIC_LIFT) {
      return `${lead}${need} ${x} the traffic to learn in ${target} weeks. Lift alone will not get you there.`;
    }
    return `${lead}${need} ${x} the traffic, or ${withArticle(formatPercent(neededLift))} lift, to learn in ${target} weeks.`;
  };

  switch (a.reason) {
    case "unrealistic-lift": {
      const sane = analyse({ ...inputs, lift: 20 });
      return {
        title: "What would make this a clear yes?",
        headline: `Bring the lift down to ${MAX_REALISTIC_LIFT}% or less - a number you could defend in a review. At 20% this test takes ${formatWeeks(sane.runtimeWeeks)} and returns ${money(sane.expectedNetRevenue)} expected net.`,
        items: [
          {
            label: "Same test at a 20% lift",
            value: sane.verdict,
            note: `${formatWeeks(sane.runtimeWeeks)} runtime, ${money(sane.expectedNetRevenue)} expected net`,
          },
          maxCost,
        ],
      };
    }
    case "cannot-pay-back":
      return {
        title: "What would make this a clear yes?",
        headline: `Get the cost under ${money(L.maxCost)}, or find ${withArticle(formatPercent(a.breakEvenLift))} lift. Until one of those is true, the expected return is negative.`,
        items: [
          runItChance,
          maxCost,
          {
            label: "Lift needed to break even",
            value: formatPercent(a.breakEvenLift),
            note: `At ${withArticle(chance)} chance of winning over ${formatWeeks(inputs.horizon)} - you expect ${lift}`,
          },
          {
            label: "Chance of winning needed to break even",
            value: L.breakEvenChance > 100 ? "n/a" : formatPercent(L.breakEvenChance),
            note:
              L.breakEvenChance > 100
                ? "Even a certain win would not cover the cost"
                : `At ${withArticle(lift)} lift - you put it at ${chance}`,
          },
        ],
      };
    case "too-slow":
    case "slow-to-learn":
      return {
        title: "What would make this a clear yes?",
        headline: speedHeadline(4, false),
        items: [...free, traffic(4), traffic(2), liftFor(4), maxCost],
      };
    case "slow-thin-payoff":
      return {
        title: "What would make this a clear yes?",
        headline: Number.isFinite(L.runItChance)
          ? `At ${withArticle(formatPercent(L.runItChance))} win chance, this becomes a RUN IT at your current ${formatWeeks(a.runtimeWeeks)} runtime. Only raise the estimate if evidence supports it - otherwise reduce cost or improve the change. ${speedHeadline(4, false)}`
          : `Chance alone will not make this a RUN IT within the 1-90% range. Reduce cost or improve the change. ${speedHeadline(4, false)}`,
        items: [runItChance, ...free, traffic(4), traffic(2), liftFor(4), maxCost],
      };
    case "slow-but-worth-it":
      return {
        title: "What would make this faster?",
        headline: speedHeadline(4, true),
        items: [...free, traffic(4), traffic(2), liftFor(4), maxCost],
      };
    case "fast-and-pays":
      if (a.runtimeWeeks <= 2) {
        return {
          title: "What would make this faster?",
          headline: a.runtimeFloored
            ? `Nothing to fix. The sample is in after ${formatDays(a.sampleRuntimeDays)}, you run the ${MIN_RUNTIME_DAYS}-day minimum, and you could spend up to ${money(L.maxCost)} before the expected return goes negative.`
            : `Nothing to fix. You get an answer in ${formatDays(a.runtimeDays)} and could spend up to ${money(L.maxCost)} before the expected return goes negative.`,
          items: [...free, maxCost],
        };
      }
      return {
        title: "What would make this faster?",
        headline: speedHeadline(2, true),
        items: [...free, traffic(2), liftFor(2), maxCost],
      };
  }
}

/** Honest limitations, written against the current inputs. */
export function assumptions(inputs: PlannerInputs): readonly (readonly [string, string])[] {
  const missed = 100 - inputs.power;
  const chance = formatPercent(inputs.chance);
  return [
    [
      `Expected value at ${withArticle(chance)} chance of winning`,
      `Chance means the change works and the test detects it - include missed real wins in your estimate. We do not multiply by power again. Most tests do not win. The headline money is the win multiplied by ${withArticle(chance)} chance of getting it, minus the cost, which you pay either way. It is the average over many tests like this one - this single test either wins or it does not. A losing test is counted as earning nothing, not as doing damage.`,
    ],
    [
      `${MIN_RUNTIME_DAYS}-day minimum runtime`,
      `Recommended runtime is the longer of the sample-size runtime and ${MIN_RUNTIME_DAYS} days. Even when the sample fills sooner, run two full weekly cycles so weekday and weekend behaviour are both covered. Verdict, payback and the comparison all use the recommended runtime.`,
    ],
    [
      `${formatPercent(inputs.allocation)} of traffic enters the test`,
      inputs.allocation < 100
        ? `Only ${formatNumber((inputs.visitors * inputs.allocation) / 100)} of ${formatNumber(inputs.visitors)} weekly visitors are in the experiment, so it runs longer. The rest see the page as it is today. Revenue is still counted on all traffic once the winning variant goes live.`
        : "Every weekly visitor to the page is in the experiment. Hold some back and the runtime stretches in proportion.",
    ],
    [
      `${inputs.variants} arms, split equally`,
      `Control plus ${inputs.variants - 1} ${inputs.variants === 2 ? "variant" : "variants"}, each getting the same share. Sample per arm stays the same, so more arms means slower learning.${inputs.variants > 2 ? " No multiple-comparison correction is applied - with several variants the real false-win rate is higher than the confidence level suggests." : ""}`,
    ],
    [
      `${inputs.power}% power`,
      `Power is the chance the test spots a lift that is really there. At ${inputs.power}%, about ${missed} in 100 real wins of this size will be missed. Higher power needs more visitors.`,
    ],
    [
      `${inputs.confidence}% confidence, two-sided`,
      `If the change does nothing, about ${100 - inputs.confidence} in 100 tests will still show a difference by chance. Two-sided means a variant that hurts conversion gets caught too.`,
    ],
    [
      "No peeking correction",
      "The sample size only holds if you wait for the full sample. Stopping early on a good day inflates false wins.",
    ],
    [
      "Stable traffic and conversion",
      "No seasonality, campaigns or novelty effects are modelled. Real weeks are lumpier.",
    ],
    [
      "Constant revenue per conversion",
      "Every extra conversion is assumed to be worth the same as today's average.",
    ],
    [
      "Payback starts when the test ends",
      "No revenue is counted during the test itself. The winning variant is assumed to go live on all traffic the day the test ends.",
    ],
  ];
}

/** Markdown brief for Slack, Notion or leadership. */
export function buildBrief(inputs: PlannerInputs, a: Analysis, link: string): string {
  if (inputs.valueRequired) return [
    "# Experiment brief - Worth It?", "", "Add your value per conversion to see the verdict", "", link,
  ].join("\n");
  const money = (n: number) => formatMoney(n, inputs.currency);
  const horizon = formatWeeks(inputs.horizon);
  const chance = formatPercent(inputs.chance);
  const lever = leverAdvice(inputs, a);
  return [
    "# Experiment brief - Worth It?",
    "",
    `## Verdict: ${a.verdict}`,
    verdictSentence(inputs, a),
    "",
    "## Hypothesis",
    ...(inputs.experimentName ? [`- Experiment: ${inputs.experimentName}`] : []),
    ...(inputs.metric ? [`- Metric: ${inputs.metric}`] : []),
    `- Weekly visitors to the page: ${formatNumber(inputs.visitors)}`,
    `- Traffic entered into the experiment: ${formatPercent(inputs.allocation)}`,
    `- Variants: ${inputs.variants} arms including control, equal split`,
    `- Baseline conversion rate: ${formatPercent(inputs.baseline)}`,
    `- Expected relative lift: ${formatPercent(inputs.lift)} (to ${liftedRate(inputs)})`,
    `- Chance this test wins: ${chance}`,
    `- Value per conversion: ${money(inputs.value)}`,
    `- Experiment cost: ${money(inputs.cost)}`,
    `- Payback horizon: ${horizon}`,
    `- Confidence ${inputs.confidence}%, power ${inputs.power}%`,
    "",
    "## Sample and runtime",
    `- Sample size: ${formatNumber(a.samplePerVariant)} per variant, ${formatNumber(a.sampleTotal)} total`,
    a.runtimeFloored
      ? `- Recommended runtime: ${formatDays(a.runtimeDays)} (${formatWeeks(a.runtimeWeeks)}) - sample reached in ${formatDays(a.sampleRuntimeDays)}, run ${MIN_RUNTIME_DAYS} days minimum to cover two full weekly cycles`
      : `- Recommended runtime: ${formatDays(a.runtimeDays)} (${formatWeeks(a.runtimeWeeks)})`,
    "",
    `## Financial impact (expected value at ${withArticle(chance)} chance of winning)`,
    `- Expected ROI over ${horizon}: ${formatMultiple(a.expectedRoiMultiple)} (${formatRoiPercent(a.expectedRoiMultiple)})`,
    `- Expected net revenue over ${horizon}: ${money(a.expectedNetRevenue)} (${chance} x ${money(a.extraRevenueOverHorizon)} gross, minus ${money(inputs.cost)} cost)`,
    `- Expected cost recovery: ${formatMultiple(a.expectedCostRecoveryMultiple)} the cost`,
    "",
    "## If it wins",
    `- ROI over ${horizon}: ${formatMultiple(a.roiMultiple)} (${formatRoiPercent(a.roiMultiple)})`,
    `- Net incremental revenue over ${horizon}: ${money(a.netRevenueOverHorizon)} (${money(a.extraRevenueOverHorizon)} gross minus ${money(inputs.cost)} cost)`,
    `- Extra revenue per week once the winner is live: ${money(a.extraRevenuePerWeek)}`,
    "",
    "## Break-even",
    `- Break-even relative lift at ${withArticle(chance)} chance of winning: ${formatPercent(a.breakEvenLift)}`,
    `- Payback once the winner is live: ${formatWeeks(a.paybackWeeks)} of the win`,
    `- Payback from test start: ${formatWeeks(a.paybackFromStartWeeks)}, including the test, if it wins`,
    `- Maximum justifiable cost on expected value: ${money(a.levers.maxCost)}`,
    "",
    "## Biggest lever",
    lever.headline,
    ...lever.items.map((item) => `- ${item.label}: ${item.value} (${item.note})`),
    "",
    "## Assumptions",
    ...assumptions(inputs).map(([title, body]) => `- ${title}: ${body}`),
    "",
    "## Link",
    link,
    "",
  ].join("\n");
}
