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
  /** Chance the change works and the test detects it, % */
  chance: number;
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
export const DEFAULT_CHANCE = 20;
/** Never run shorter than this: two full weekly cycles, so weekdays and weekends are both covered */
export const MIN_RUNTIME_DAYS = 14;
export const MAX_REALISTIC_LIFT = 50;
/** Past this runtime the test is killed */
export const KILL_RUNTIME_WEEKS = 12;
/** Past this runtime the test is too slow whatever the payoff */
export const BIGGER_RUNTIME_WEEKS = 6;
/** Past this runtime the payoff has to be strong to justify the wait */
export const SLOW_RUNTIME_WEEKS = 4;
/** "Strong payoff": expected net revenue over the horizon of at least this many times the cost */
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

export interface RecommendedRuntime {
  /** Time for the sample to fill at current traffic */
  sampleDays: number;
  sampleWeeks: number;
  /** Recommended runtime: the sample runtime, never under MIN_RUNTIME_DAYS */
  days: number;
  weeks: number;
  /** True when the sample fills before the minimum and the floor applies */
  floored: boolean;
}

/** Recommended runtime is max(sample-size runtime, 14 days). */
export function recommendedRuntime(
  totalSample: number,
  weeklyVisitors: number,
  allocationPct = 100,
): RecommendedRuntime {
  const sample = runtime(totalSample, weeklyVisitors, allocationPct);
  return {
    sampleDays: sample.days,
    sampleWeeks: sample.weeks,
    days: Math.max(sample.days, MIN_RUNTIME_DAYS),
    weeks: Math.max(sample.weeks, MIN_RUNTIME_DAYS / 7),
    floored: sample.days < MIN_RUNTIME_DAYS,
  };
}

/** Extra conversions per week once the winner is live on all traffic. */
export function extraConversionsPerWeek(visitors: number, baselinePct: number, liftPct: number): number {
  return visitors * (baselinePct / 100) * (liftPct / 100);
}

/**
 * Minimum relative lift (%) for expected extra revenue over the horizon to cover the cost:
 * cost / (chance x baseline weekly revenue x horizon).
 */
export function breakEvenLift(
  input: Pick<ExperimentInputs, "visitors" | "baseline" | "value" | "cost" | "horizon" | "chance">,
): number {
  const weighted =
    (input.chance / 100) * input.visitors * (input.baseline / 100) * input.value * input.horizon;
  if (!(weighted > 0)) return Number.POSITIVE_INFINITY;
  return (input.cost / weighted) * 100;
}

/** Expected net revenue: chance x gross incremental revenue, minus the cost paid either way. */
export function expectedNet(chancePct: number, grossRevenue: number, cost: number): number {
  return (chancePct / 100) * grossRevenue - cost;
}

export function decideVerdict(args: {
  expectedLift: number;
  breakEvenLift: number;
  /** Recommended runtime, weeks */
  runtimeWeeks: number;
  /** Chance x gross extra revenue over the horizon, minus cost */
  expectedNet: number;
  cost: number;
}): { verdict: Verdict; reason: VerdictReason } {
  if (args.expectedLift > MAX_REALISTIC_LIFT) return { verdict: "KILL IT", reason: "unrealistic-lift" };
  if (args.expectedNet < 0 || args.breakEvenLift > args.expectedLift) {
    return { verdict: "KILL IT", reason: "cannot-pay-back" };
  }
  if (args.runtimeWeeks > KILL_RUNTIME_WEEKS) return { verdict: "KILL IT", reason: "too-slow" };
  if (args.runtimeWeeks > BIGGER_RUNTIME_WEEKS) return { verdict: "GO BIGGER", reason: "slow-to-learn" };
  if (args.runtimeWeeks > SLOW_RUNTIME_WEEKS) {
    return args.expectedNet < STRONG_PAYOFF_MULTIPLE * args.cost
      ? { verdict: "GO BIGGER", reason: "slow-thin-payoff" }
      : { verdict: "RUN IT", reason: "slow-but-worth-it" };
  }
  return { verdict: "RUN IT", reason: "fast-and-pays" };
}

/** Lowest whole-percent chance in the supported 1-90 range that earns RUN IT.
 * Infinite when chance alone cannot fix this setup (including the runtime ceiling).
 */
export function chanceForRunIt(input: Pick<ExperimentInputs, "lift" | "cost">, grossRevenue: number, runtimeWeeks: number): number {
  for (let chance = 1; chance <= 90; chance++) {
    const result = decideVerdict({
      expectedLift: input.lift,
      breakEvenLift: 0,
      runtimeWeeks,
      expectedNet: expectedNet(chance, grossRevenue, input.cost),
      cost: input.cost,
    });
    if (result.verdict === "RUN IT") return chance;
  }
  return Number.POSITIVE_INFINITY;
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
  /** Recommended runtime, floored at the minimum */
  runtimeDays: number;
  runtimeWeeks: number;
  /** Days for the sample to fill, before the floor */
  sampleDays: number;
  floored: boolean;
  weeklyRevenue: number;
  /** True for the row at the user's own expected lift */
  yours: boolean;
}

export interface Levers {
  trafficFor2Weeks: number;
  trafficFor4Weeks: number;
  liftFor2Weeks: number;
  liftFor4Weeks: number;
  /** Most the experiment can cost and still break even on expected value */
  maxCost: number;
  /** Chance of winning (%) at which expected net is zero */
  breakEvenChance: number;
  /** Lowest supported whole-percent chance that earns RUN IT, or Infinity */
  runItChance: number;
  runtimeWeeksAtFullAllocation: number;
  runtimeWeeksWithTwoArms: number;
}

export interface Analysis {
  samplePerVariant: number;
  sampleTotal: number;
  /** Time for the sample to fill at current traffic */
  sampleRuntimeDays: number;
  sampleRuntimeWeeks: number;
  /** Recommended runtime: max(sample runtime, 14 days). Verdict and payback use this. */
  runtimeDays: number;
  runtimeWeeks: number;
  runtimeFloored: boolean;
  extraConversionsPerWeek: number;
  extraRevenuePerWeek: number;
  extraConversionsOverHorizon: number;
  extraRevenueOverHorizon: number;
  /** If it wins: gross extra revenue over the horizon minus cost */
  netRevenueOverHorizon: number;
  /** If it wins: net revenue divided by cost */
  roiMultiple: number;
  /** If it wins: gross extra revenue divided by cost */
  costRecoveryMultiple: number;
  /** Chance x gross extra revenue over the horizon */
  expectedRevenueOverHorizon: number;
  /** Chance x gross extra revenue over the horizon, minus cost */
  expectedNetRevenue: number;
  /** Expected net divided by cost */
  expectedRoiMultiple: number;
  /** Expected gross divided by cost */
  expectedCostRecoveryMultiple: number;
  breakEvenLift: number;
  /** Weeks of the win needed after shipping */
  paybackWeeks: number;
  /** Recommended runtime plus payback: weeks from test start until the cost is covered, if it wins */
  paybackFromStartWeeks: number;
  /** Expected net revenue over the horizon per week of recommended runtime */
  impactEfficiency: number;
  verdict: Verdict;
  reason: VerdictReason;
  sensitivity: SensitivityRow[];
  levers: Levers;
}

export function analyse(input: ExperimentInputs): Analysis {
  const samplePerVariant = sampleSizePerVariant(input.baseline, input.lift, input.confidence, input.power);
  const sampleTotal = samplePerVariant * input.variants;
  const time = recommendedRuntime(sampleTotal, input.visitors, input.allocation);
  const conversions = extraConversionsPerWeek(input.visitors, input.baseline, input.lift);
  const revenue = conversions * input.value;
  const gross = revenue * input.horizon;
  const net = gross - input.cost;
  const expectedGross = (input.chance / 100) * gross;
  const expected = expectedNet(input.chance, gross, input.cost);
  const needed = breakEvenLift(input);
  const paybackWeeks = revenue > 0 ? input.cost / revenue : Number.POSITIVE_INFINITY;
  const { verdict, reason } = decideVerdict({
    expectedLift: input.lift,
    breakEvenLift: needed,
    runtimeWeeks: time.weeks,
    expectedNet: expected,
    cost: input.cost,
  });

  const lifts = [...new Set<number>([...SENSITIVITY_LIFTS, input.lift])].sort((a, b) => a - b);
  const sensitivity = lifts.map((lift): SensitivityRow => {
    const t = recommendedRuntime(
      sampleSizePerVariant(input.baseline, lift, input.confidence, input.power) * input.variants,
      input.visitors,
      input.allocation,
    );
    return {
      lift,
      runtimeDays: t.days,
      runtimeWeeks: t.weeks,
      sampleDays: t.sampleDays,
      floored: t.floored,
      weeklyRevenue: extraConversionsPerWeek(input.visitors, input.baseline, lift) * input.value,
      yours: lift === input.lift,
    };
  });

  return {
    samplePerVariant,
    sampleTotal,
    sampleRuntimeDays: time.sampleDays,
    sampleRuntimeWeeks: time.sampleWeeks,
    runtimeDays: time.days,
    runtimeWeeks: time.weeks,
    runtimeFloored: time.floored,
    extraConversionsPerWeek: conversions,
    extraRevenuePerWeek: revenue,
    extraConversionsOverHorizon: conversions * input.horizon,
    extraRevenueOverHorizon: gross,
    netRevenueOverHorizon: net,
    roiMultiple: input.cost > 0 ? net / input.cost : Number.POSITIVE_INFINITY,
    costRecoveryMultiple: input.cost > 0 ? gross / input.cost : Number.POSITIVE_INFINITY,
    expectedRevenueOverHorizon: expectedGross,
    expectedNetRevenue: expected,
    expectedRoiMultiple: input.cost > 0 ? expected / input.cost : Number.POSITIVE_INFINITY,
    expectedCostRecoveryMultiple: input.cost > 0 ? expectedGross / input.cost : Number.POSITIVE_INFINITY,
    breakEvenLift: needed,
    paybackWeeks,
    paybackFromStartWeeks: time.weeks + paybackWeeks,
    impactEfficiency: time.weeks > 0 ? expected / time.weeks : Number.NEGATIVE_INFINITY,
    verdict,
    reason,
    sensitivity,
    levers: {
      trafficFor2Weeks: trafficForRuntime(input, 2),
      trafficFor4Weeks: trafficForRuntime(input, 4),
      liftFor2Weeks: liftForRuntime(input, 2),
      liftFor4Weeks: liftForRuntime(input, 4),
      maxCost: expectedGross,
      breakEvenChance: gross > 0 ? (input.cost / gross) * 100 : Number.POSITIVE_INFINITY,
      runItChance: chanceForRunIt(input, gross, time.weeks),
      runtimeWeeksAtFullAllocation: recommendedRuntime(sampleTotal, input.visitors, 100).weeks,
      runtimeWeeksWithTwoArms: recommendedRuntime(samplePerVariant * 2, input.visitors, input.allocation).weeks,
    },
  };
}
