/**
 * Experiment statistics and ROI maths for "Worth It?".
 * Pure functions, no UI and no formatting. Percent inputs are whole percents
 * (4 means 4%), everything returned as a rate is also a whole percent.
 */

export type Confidence = 90 | 95;
export type Power = 70 | 80 | 90;
export type Verdict = "RUN IT" | "GO BIGGER" | "KILL IT";
export type VerdictReason =
  | "unrealistic-lift"
  | "cannot-pay-back"
  | "too-slow"
  | "slow-to-learn"
  | "slow-thin-payoff"
  | "slow-but-worth-it"
  | "fast-and-pays";

export interface ExperimentInputs {
  /** Weekly visitors to the page being tested */
  visitors: number;
  /** Share of those visitors entered into the experiment, % */
  allocation: number;
  /** Total arms including control, split equally */
  variants: number;
  /** Baseline conversion rate, % */
  baseline: number;
  /** Expected relative lift, % */
  lift: number;
  /** Revenue or LTV per conversion */
  value: number;
  /** Cost to build and run the experiment */
  cost: number;
  /** Payback horizon, weeks */
  horizon: number;
  confidence: Confidence;
  /** Statistical power, % */
  power: Power;
}

export const DEFAULT_POWER: Power = 80;
export const MAX_REALISTIC_LIFT = 50;
/** Past this runtime the test is killed */
export const KILL_RUNTIME_WEEKS = 12;
/** Past this runtime the test is too slow whatever the payoff */
export const BIGGER_RUNTIME_WEEKS = 6;
/** Past this runtime the payoff has to be strong to justify the wait */
export const SLOW_RUNTIME_WEEKS = 4;
/** "Strong payoff": net revenue over the horizon of at least this many times the cost */
export const STRONG_PAYOFF_MULTIPLE = 5;
export const SENSITIVITY_LIFTS = [2, 5, 10, 20] as const;

/** Inverse of the standard normal CDF (Acklam's rational approximation, error < 1.2e-9). */
export function inverseNormalCdf(p: number): number {
  if (!(p > 0 && p < 1)) return Number.NaN;
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2,
    -3.066479806614716e1, 2.506628277459239,
  ] as const;
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1,
    -1.328068155288572e1,
  ] as const;
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734,
    4.374664141464968, 2.938163982698783,
  ] as const;
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416,
  ] as const;
  const low = 0.02425;
  if (p < low) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (p > 1 - low) return -inverseNormalCdf(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return (
    ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
  );
}

/**
 * Visitors needed in each variant for a two-sided, two-proportion z-test.
 * n = (z_a/2 * sqrt(2 * pbar * (1 - pbar)) + z_b * sqrt(p1(1-p1) + p2(1-p2)))^2 / (p2 - p1)^2
 */
export function sampleSizePerVariant(
  baselinePct: number,
  relativeLiftPct: number,
  confidence: Confidence,
  powerPct: number = DEFAULT_POWER,
): number {
  const p1 = baselinePct / 100;
  const p2 = Math.min(1, p1 * (1 + relativeLiftPct / 100));
  const delta = Math.abs(p2 - p1);
  if (!(p1 > 0 && p1 < 1) || !(delta > 0)) return Number.POSITIVE_INFINITY;
  const zAlpha = inverseNormalCdf(1 - (1 - confidence / 100) / 2);
  const zBeta = inverseNormalCdf(powerPct / 100);
  const pBar = (p1 + p2) / 2;
  const root =
    zAlpha * Math.sqrt(2 * pBar * (1 - pBar)) + zBeta * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2));
  return Math.ceil((root * root) / (delta * delta));
}

/** Runtime with the allocated share of weekly traffic split equally across all arms. */
export function runtime(
  totalSample: number,
  weeklyVisitors: number,
  allocationPct = 100,
): { days: number; weeks: number } {
  const entering = weeklyVisitors * (allocationPct / 100);
  if (!(entering > 0) || !Number.isFinite(totalSample)) {
    return { days: Number.POSITIVE_INFINITY, weeks: Number.POSITIVE_INFINITY };
  }
  return {
    days: Math.ceil(totalSample / (entering / 7)),
    weeks: totalSample / entering,
  };
}

/** Extra conversions per week once the winner is live on all traffic. */
export function extraConversionsPerWeek(visitors: number, baselinePct: number, liftPct: number): number {
  return visitors * (baselinePct / 100) * (liftPct / 100);
}

/** Minimum relative lift (%) for extra revenue over the horizon to cover the cost. */
export function breakEvenLift(
  input: Pick<ExperimentInputs, "visitors" | "baseline" | "value" | "cost" | "horizon">,
): number {
  const baselineRevenueOverHorizon =
    input.visitors * (input.baseline / 100) * input.value * input.horizon;
  if (!(baselineRevenueOverHorizon > 0)) return Number.POSITIVE_INFINITY;
  return (input.cost / baselineRevenueOverHorizon) * 100;
}

export function decideVerdict(args: {
  expectedLift: number;
  breakEvenLift: number;
  runtimeWeeks: number;
  /** Gross extra revenue over the horizon minus cost */
  netRevenue: number;
  cost: number;
}): { verdict: Verdict; reason: VerdictReason } {
  if (args.expectedLift > MAX_REALISTIC_LIFT) return { verdict: "KILL IT", reason: "unrealistic-lift" };
  if (args.breakEvenLift > args.expectedLift) return { verdict: "KILL IT", reason: "cannot-pay-back" };
  if (args.runtimeWeeks > KILL_RUNTIME_WEEKS) return { verdict: "KILL IT", reason: "too-slow" };
  if (args.runtimeWeeks > BIGGER_RUNTIME_WEEKS) return { verdict: "GO BIGGER", reason: "slow-to-learn" };
  if (args.runtimeWeeks > SLOW_RUNTIME_WEEKS) {
    return args.netRevenue < STRONG_PAYOFF_MULTIPLE * args.cost
      ? { verdict: "GO BIGGER", reason: "slow-thin-payoff" }
      : { verdict: "RUN IT", reason: "slow-but-worth-it" };
  }
  return { verdict: "RUN IT", reason: "fast-and-pays" };
}

type RuntimeInputs = Pick<
  ExperimentInputs,
  "visitors" | "allocation" | "variants" | "baseline" | "lift" | "confidence" | "power"
>;

/** Weekly visitors to the page needed to finish in the target runtime, at the current allocation and arms. */
export function trafficForRuntime(input: RuntimeInputs, targetWeeks: number): number {
  const total = sampleSizePerVariant(input.baseline, input.lift, input.confidence, input.power) * input.variants;
  if (!Number.isFinite(total) || !(targetWeeks > 0) || !(input.allocation > 0)) return Number.POSITIVE_INFINITY;
  return Math.ceil(total / (targetWeeks * (input.allocation / 100)));
}

/**
 * Smallest relative lift (%) that finishes in the target runtime at current traffic.
 * Infinite when no lift can get there (the variant rate would have to pass 100%).
 */
export function liftForRuntime(input: RuntimeInputs, targetWeeks: number): number {
  const perVariantBudget = (input.visitors * (input.allocation / 100) * targetWeeks) / input.variants;
  const needs = (lift: number) => sampleSizePerVariant(input.baseline, lift, input.confidence, input.power);
  let hi = (100 / input.baseline - 1) * 100;
  if (!(hi > 0) || needs(hi) > perVariantBudget) return Number.POSITIVE_INFINITY;
  let lo = 0;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (needs(mid) > perVariantBudget) lo = mid;
    else hi = mid;
  }
  return hi;
}

export interface SensitivityRow {
  lift: number;
  runtimeDays: number;
  runtimeWeeks: number;
  weeklyRevenue: number;
  /** True for the row at the user's own expected lift */
  yours: boolean;
}

export interface Levers {
  trafficFor2Weeks: number;
  trafficFor4Weeks: number;
  liftFor2Weeks: number;
  liftFor4Weeks: number;
  /** Most the experiment can cost and still break even at the expected lift */
  maxCost: number;
  runtimeWeeksAtFullAllocation: number;
  runtimeWeeksWithTwoArms: number;
}

export interface Analysis {
  samplePerVariant: number;
  sampleTotal: number;
  runtimeDays: number;
  runtimeWeeks: number;
  extraConversionsPerWeek: number;
  extraRevenuePerWeek: number;
  extraConversionsOverHorizon: number;
  extraRevenueOverHorizon: number;
  /** Gross extra revenue over the horizon minus cost */
  netRevenueOverHorizon: number;
  /** Net revenue divided by cost */
  roiMultiple: number;
  /** Gross extra revenue divided by cost */
  costRecoveryMultiple: number;
  breakEvenLift: number;
  /** Weeks of the win needed after shipping */
  paybackWeeks: number;
  /** Runtime plus payback: weeks from test start until the cost is covered */
  paybackFromStartWeeks: number;
  /** Net revenue over the horizon per week of runtime */
  impactEfficiency: number;
  verdict: Verdict;
  reason: VerdictReason;
  sensitivity: SensitivityRow[];
  levers: Levers;
}

export function analyse(input: ExperimentInputs): Analysis {
  const samplePerVariant = sampleSizePerVariant(input.baseline, input.lift, input.confidence, input.power);
  const sampleTotal = samplePerVariant * input.variants;
  const time = runtime(sampleTotal, input.visitors, input.allocation);
  const conversions = extraConversionsPerWeek(input.visitors, input.baseline, input.lift);
  const revenue = conversions * input.value;
  const gross = revenue * input.horizon;
  const net = gross - input.cost;
  const needed = breakEvenLift(input);
  const paybackWeeks = revenue > 0 ? input.cost / revenue : Number.POSITIVE_INFINITY;
  const { verdict, reason } = decideVerdict({
    expectedLift: input.lift,
    breakEvenLift: needed,
    runtimeWeeks: time.weeks,
    netRevenue: net,
    cost: input.cost,
  });

  const lifts = [...new Set<number>([...SENSITIVITY_LIFTS, input.lift])].sort((a, b) => a - b);
  const sensitivity = lifts.map((lift): SensitivityRow => {
    const t = runtime(
      sampleSizePerVariant(input.baseline, lift, input.confidence, input.power) * input.variants,
      input.visitors,
      input.allocation,
    );
    return {
      lift,
      runtimeDays: t.days,
      runtimeWeeks: t.weeks,
      weeklyRevenue: extraConversionsPerWeek(input.visitors, input.baseline, lift) * input.value,
      yours: lift === input.lift,
    };
  });

  return {
    samplePerVariant,
    sampleTotal,
    runtimeDays: time.days,
    runtimeWeeks: time.weeks,
    extraConversionsPerWeek: conversions,
    extraRevenuePerWeek: revenue,
    extraConversionsOverHorizon: conversions * input.horizon,
    extraRevenueOverHorizon: gross,
    netRevenueOverHorizon: net,
    roiMultiple: input.cost > 0 ? net / input.cost : Number.POSITIVE_INFINITY,
    costRecoveryMultiple: input.cost > 0 ? gross / input.cost : Number.POSITIVE_INFINITY,
    breakEvenLift: needed,
    paybackWeeks,
    paybackFromStartWeeks: time.weeks + paybackWeeks,
    impactEfficiency: time.weeks > 0 ? net / time.weeks : Number.NEGATIVE_INFINITY,
    verdict,
    reason,
    sensitivity,
    levers: {
      trafficFor2Weeks: trafficForRuntime(input, 2),
      trafficFor4Weeks: trafficForRuntime(input, 4),
      liftFor2Weeks: liftForRuntime(input, 2),
      liftFor4Weeks: liftForRuntime(input, 4),
      maxCost: gross,
      runtimeWeeksAtFullAllocation: runtime(sampleTotal, input.visitors, 100).weeks,
      runtimeWeeksWithTwoArms: runtime(samplePerVariant * 2, input.visitors, input.allocation).weeks,
    },
  };
}
