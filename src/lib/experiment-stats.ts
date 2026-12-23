/**
 * Experiment statistics and ROI maths for "Worth It?".
 * Pure functions, no UI and no formatting. Percent inputs are whole percents
 * (4 means 4%), everything returned as a rate is also a whole percent.
 */

export type Confidence = 90 | 95;
export type Verdict = "RUN IT" | "GO BIGGER" | "KILL IT";
export type VerdictReason =
  | "unrealistic-lift"
  | "cannot-pay-back"
  | "too-slow"
  | "slow-but-pays"
  | "fast-and-pays";

export interface ExperimentInputs {
  /** Weekly visitors to the page being tested */
  visitors: number;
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
}

export const POWER = 0.8;
export const MAX_REALISTIC_LIFT = 50;
export const KILL_RUNTIME_WEEKS = 12;
export const SLOW_RUNTIME_WEEKS = 4;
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
  power: number = POWER,
): number {
  const p1 = baselinePct / 100;
  const p2 = Math.min(1, p1 * (1 + relativeLiftPct / 100));
  const delta = Math.abs(p2 - p1);
  if (!(p1 > 0 && p1 < 1) || !(delta > 0)) return Number.POSITIVE_INFINITY;
  const zAlpha = inverseNormalCdf(1 - (1 - confidence / 100) / 2);
  const zBeta = inverseNormalCdf(power);
  const pBar = (p1 + p2) / 2;
  const root =
    zAlpha * Math.sqrt(2 * pBar * (1 - pBar)) + zBeta * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2));
  return Math.ceil((root * root) / (delta * delta));
}

/** Runtime with all weekly traffic in the test, split 50/50 across two variants. */
export function runtime(totalSample: number, weeklyVisitors: number): { days: number; weeks: number } {
  if (!(weeklyVisitors > 0) || !Number.isFinite(totalSample)) {
    return { days: Number.POSITIVE_INFINITY, weeks: Number.POSITIVE_INFINITY };
  }
  return {
    days: Math.ceil(totalSample / (weeklyVisitors / 7)),
    weeks: totalSample / weeklyVisitors,
  };
}

/** Extra conversions per week once the winner is live on all traffic. */
export function extraConversionsPerWeek(visitors: number, baselinePct: number, liftPct: number): number {
  return visitors * (baselinePct / 100) * (liftPct / 100);
}

/** Minimum relative lift (%) for extra revenue over the horizon to cover the cost. */
export function breakEvenLift(input: Pick<ExperimentInputs, "visitors" | "baseline" | "value" | "cost" | "horizon">): number {
  const baselineRevenueOverHorizon =
    input.visitors * (input.baseline / 100) * input.value * input.horizon;
  if (!(baselineRevenueOverHorizon > 0)) return Number.POSITIVE_INFINITY;
  return (input.cost / baselineRevenueOverHorizon) * 100;
}

export function decideVerdict(args: {
  expectedLift: number;
  breakEvenLift: number;
  runtimeWeeks: number;
}): { verdict: Verdict; reason: VerdictReason } {
  if (args.expectedLift > MAX_REALISTIC_LIFT) return { verdict: "KILL IT", reason: "unrealistic-lift" };
  if (args.breakEvenLift > args.expectedLift) return { verdict: "KILL IT", reason: "cannot-pay-back" };
  if (args.runtimeWeeks > KILL_RUNTIME_WEEKS) return { verdict: "KILL IT", reason: "too-slow" };
  if (args.runtimeWeeks > SLOW_RUNTIME_WEEKS) return { verdict: "GO BIGGER", reason: "slow-but-pays" };
  return { verdict: "RUN IT", reason: "fast-and-pays" };
}

export interface SensitivityRow {
  lift: number;
  runtimeDays: number;
  runtimeWeeks: number;
  weeklyRevenue: number;
  closest: boolean;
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
  breakEvenLift: number;
  paybackWeeks: number;
  verdict: Verdict;
  reason: VerdictReason;
  sensitivity: SensitivityRow[];
}

export function analyse(input: ExperimentInputs): Analysis {
  const samplePerVariant = sampleSizePerVariant(input.baseline, input.lift, input.confidence);
  const sampleTotal = samplePerVariant * 2;
  const time = runtime(sampleTotal, input.visitors);
  const conversions = extraConversionsPerWeek(input.visitors, input.baseline, input.lift);
  const revenue = conversions * input.value;
  const needed = breakEvenLift(input);
  const { verdict, reason } = decideVerdict({
    expectedLift: input.lift,
    breakEvenLift: needed,
    runtimeWeeks: time.weeks,
  });

  let closestLift: number = SENSITIVITY_LIFTS[0];
  for (const lift of SENSITIVITY_LIFTS) {
    if (Math.abs(lift - input.lift) < Math.abs(closestLift - input.lift)) closestLift = lift;
  }
  const sensitivity = SENSITIVITY_LIFTS.map((lift): SensitivityRow => {
    const t = runtime(sampleSizePerVariant(input.baseline, lift, input.confidence) * 2, input.visitors);
    return {
      lift,
      runtimeDays: t.days,
      runtimeWeeks: t.weeks,
      weeklyRevenue: extraConversionsPerWeek(input.visitors, input.baseline, lift) * input.value,
      closest: lift === closestLift,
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
    extraRevenueOverHorizon: revenue * input.horizon,
    breakEvenLift: needed,
    paybackWeeks: revenue > 0 ? input.cost / revenue : Number.POSITIVE_INFINITY,
    verdict,
    reason,
    sensitivity,
  };
}
