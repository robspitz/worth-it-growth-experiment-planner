import { describe, expect, it } from "vitest";
import {
  analyse,
  breakEvenLift,
  decideVerdict,
  inverseNormalCdf,
  liftForRuntime,
  runtime,
  sampleSizePerVariant,
  trafficForRuntime,
  type ExperimentInputs,
} from "@/lib/experiment-stats";
import {
  DEFAULT_INPUTS,
  PRESETS,
  buildBrief,
  leverAdvice,
  parseSearch,
  toQueryString,
  verdictSentence,
  type PlannerInputs,
} from "@/lib/planner";
import { MAX_SCENARIOS, addScenario, parseStored, rankScenarios, type SavedScenario } from "@/lib/comparison";

const defaults: ExperimentInputs = DEFAULT_INPUTS;

describe("inverseNormalCdf", () => {
  it("matches the standard z values", () => {
    expect(inverseNormalCdf(0.975)).toBeCloseTo(1.959964, 5);
    expect(inverseNormalCdf(0.95)).toBeCloseTo(1.644854, 5);
    expect(inverseNormalCdf(0.8)).toBeCloseTo(0.841621, 5);
    expect(inverseNormalCdf(0.5)).toBeCloseTo(0, 9);
  });
});

describe("sampleSizePerVariant", () => {
  // Reference values from the textbook two-proportion formula, checked independently with scipy.
  it("20% baseline to 25% at 95% confidence and 80% power needs 1,094 per variant", () => {
    expect(sampleSizePerVariant(20, 25, 95)).toBe(1094);
  });
  it("the same test at 90% confidence needs 862 per variant", () => {
    expect(sampleSizePerVariant(20, 25, 90)).toBe(862);
  });
  it("10% baseline with a 20% relative lift needs 3,841 per variant", () => {
    expect(sampleSizePerVariant(10, 20, 95)).toBe(3841);
  });
  it("50% baseline with a 10% relative lift needs 1,565 per variant", () => {
    expect(sampleSizePerVariant(50, 10, 95)).toBe(1565);
  });
  it("the default scenario (4% baseline, 15% lift) needs 17,943 at 95% and 14,134 at 90%", () => {
    expect(sampleSizePerVariant(4, 15, 95)).toBe(17943);
    expect(sampleSizePerVariant(4, 15, 90)).toBe(14134);
  });
  it("scales with power: the default scenario needs 14,110 at 70% and 24,020 at 90%", () => {
    expect(sampleSizePerVariant(4, 15, 95, 80)).toBe(17943);
    expect(sampleSizePerVariant(4, 15, 95, 70)).toBe(14110);
    expect(sampleSizePerVariant(4, 15, 95, 90)).toBe(24020);
  });
  it("20% to 25% at 90% power needs 1,464, and 10% to 12% at 90% confidence and 70% power needs 2,303", () => {
    expect(sampleSizePerVariant(20, 25, 95, 90)).toBe(1464);
    expect(sampleSizePerVariant(10, 20, 90, 70)).toBe(2303);
  });
  it("is infinite when there is no lift to detect", () => {
    expect(sampleSizePerVariant(4, 0, 95)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("runtime", () => {
  it("divides the total sample by traffic, rounding days up", () => {
    expect(runtime(35886, 8000)).toEqual({ days: 32, weeks: 35886 / 8000 });
    expect(runtime(14000, 7000)).toEqual({ days: 14, weeks: 2 });
  });
  it("uses only the allocated share of traffic", () => {
    expect(runtime(14000, 7000, 50)).toEqual({ days: 28, weeks: 4 });
    expect(analyse({ ...defaults, allocation: 50 }).runtimeWeeks).toBeCloseTo(analyse(defaults).runtimeWeeks * 2, 9);
    expect(analyse({ ...defaults, allocation: 25 }).runtimeDays).toBe(126);
  });
  it("allocation changes runtime but not the money once shipped", () => {
    const half = analyse({ ...defaults, allocation: 50 });
    expect(half.extraRevenuePerWeek).toBeCloseTo(14400, 6);
    expect(half.samplePerVariant).toBe(17943);
  });
});

describe("variants", () => {
  it("keeps sample per variant, scales total sample and runtime with the number of arms", () => {
    const two = analyse(defaults);
    const four = analyse({ ...defaults, variants: 4 });
    expect(four.samplePerVariant).toBe(17943);
    expect(four.sampleTotal).toBe(17943 * 4);
    expect(four.runtimeWeeks).toBeCloseTo(two.runtimeWeeks * 2, 9);
    expect(analyse({ ...defaults, variants: 3 }).sampleTotal).toBe(53829);
  });
});

describe("breakEvenLift", () => {
  it("is cost divided by baseline revenue over the horizon", () => {
    // 8,000 x 4% x 300 x 12 weeks = 1,152,000 baseline revenue; 4,000 / 1,152,000 = 0.347%
    expect(breakEvenLift(defaults)).toBeCloseTo(0.3472, 4);
  });
  it("at exactly the break-even lift, revenue over the horizon equals the cost", () => {
    const lift = breakEvenLift(defaults);
    expect(analyse({ ...defaults, lift }).extraRevenueOverHorizon).toBeCloseTo(defaults.cost, 6);
  });
});

describe("financial impact", () => {
  const a = analyse(defaults);
  it("computes the money for the default scenario", () => {
    expect(a.sampleTotal).toBe(35886);
    expect(a.runtimeDays).toBe(32);
    expect(a.extraConversionsPerWeek).toBeCloseTo(48, 9);
    expect(a.extraRevenuePerWeek).toBeCloseTo(14400, 6);
    expect(a.extraRevenueOverHorizon).toBeCloseTo(172800, 6);
  });
  it("net revenue is gross minus cost, ROI is net divided by cost", () => {
    expect(a.netRevenueOverHorizon).toBeCloseTo(168800, 6);
    expect(a.roiMultiple).toBeCloseTo(42.2, 9);
    expect(a.costRecoveryMultiple).toBeCloseTo(43.2, 9);
  });
  it("ROI is negative when the win cannot cover the cost", () => {
    const loss = analyse({ ...defaults, value: 5 });
    expect(loss.netRevenueOverHorizon).toBeCloseTo(2880 - 4000, 6);
    expect(loss.roiMultiple).toBeCloseTo(-0.28, 9);
  });
  it("shows payback both ways: after shipping, and from test start including the runtime", () => {
    expect(a.paybackWeeks).toBeCloseTo(4000 / 14400, 9);
    expect(a.paybackFromStartWeeks).toBeCloseTo(35886 / 8000 + 4000 / 14400, 9);
  });
  it("impact efficiency is net revenue per week of runtime", () => {
    expect(a.impactEfficiency).toBeCloseTo(168800 / (35886 / 8000), 6);
  });
});

describe("sensitivity", () => {
  it("adds a row for the user's own lift alongside 2, 5, 10 and 20%", () => {
    const rows = analyse(defaults).sensitivity;
    expect(rows.map((r) => r.lift)).toEqual([2, 5, 10, 15, 20]);
    expect(rows.filter((r) => r.yours).map((r) => r.lift)).toEqual([15]);
  });
  it("does not duplicate a row when the user's lift is one of the fixed ones", () => {
    const rows = analyse({ ...defaults, lift: 10 }).sensitivity;
    expect(rows.map((r) => r.lift)).toEqual([2, 5, 10, 20]);
    expect(rows.filter((r) => r.yours).map((r) => r.lift)).toEqual([10]);
  });
});

describe("decideVerdict", () => {
  const base = { expectedLift: 15, breakEvenLift: 1, runtimeWeeks: 2, netRevenue: 100_000, cost: 4000 };
  it("RUN IT when it pays back and finishes within 4 weeks, whatever the payoff multiple", () => {
    expect(decideVerdict(base)).toEqual({ verdict: "RUN IT", reason: "fast-and-pays" });
    expect(decideVerdict({ ...base, runtimeWeeks: 4, netRevenue: 1000 }).verdict).toBe("RUN IT");
  });
  it("RUN IT between 4 and 6 weeks when net revenue is at least 5x cost", () => {
    expect(decideVerdict({ ...base, runtimeWeeks: 4.5 })).toEqual({ verdict: "RUN IT", reason: "slow-but-worth-it" });
    expect(decideVerdict({ ...base, runtimeWeeks: 6, netRevenue: 20_000 }).verdict).toBe("RUN IT");
  });
  it("GO BIGGER between 4 and 6 weeks when net revenue is less than 5x cost", () => {
    expect(decideVerdict({ ...base, runtimeWeeks: 4.5, netRevenue: 19_999 })).toEqual({
      verdict: "GO BIGGER",
      reason: "slow-thin-payoff",
    });
  });
  it("GO BIGGER over 6 weeks however big the payoff", () => {
    expect(decideVerdict({ ...base, runtimeWeeks: 6.1, netRevenue: 10_000_000 })).toEqual({
      verdict: "GO BIGGER",
      reason: "slow-to-learn",
    });
    expect(decideVerdict({ ...base, runtimeWeeks: 12 }).verdict).toBe("GO BIGGER");
  });
  it("KILL IT when break-even lift is higher than the expected lift", () => {
    expect(decideVerdict({ ...base, breakEvenLift: 15.1 })).toEqual({ verdict: "KILL IT", reason: "cannot-pay-back" });
  });
  it("KILL IT when the expected lift is above 50%", () => {
    expect(decideVerdict({ ...base, expectedLift: 51 })).toEqual({ verdict: "KILL IT", reason: "unrealistic-lift" });
    expect(decideVerdict({ ...base, expectedLift: 50 }).verdict).toBe("RUN IT");
  });
  it("KILL IT when runtime exceeds 12 weeks", () => {
    expect(decideVerdict({ ...base, runtimeWeeks: 12.1 })).toEqual({ verdict: "KILL IT", reason: "too-slow" });
  });
  it("the defaults are RUN IT because the payoff justifies 4.5 weeks", () => {
    const a = analyse(defaults);
    expect(a.verdict).toBe("RUN IT");
    expect(a.reason).toBe("slow-but-worth-it");
    expect(verdictSentence(DEFAULT_INPUTS, a)).toContain("4.5 weeks");
  });
  it("the three presets land on three different verdicts", () => {
    expect(PRESETS.map((p) => analyse(p.inputs).verdict)).toEqual(["GO BIGGER", "RUN IT", "KILL IT"]);
  });
});

describe("biggest lever", () => {
  it("traffic needed for a 2-week and 4-week runtime", () => {
    // 35,886 total sample: 17,943 a week for 2 weeks, 8,972 a week for 4 weeks
    expect(trafficForRuntime(defaults, 2)).toBe(17943);
    expect(trafficForRuntime(defaults, 4)).toBe(8972);
    expect(trafficForRuntime({ ...defaults, allocation: 50 }, 4)).toBe(17943);
    expect(trafficForRuntime({ ...defaults, variants: 4 }, 4)).toBe(17943);
  });
  it("lift needed for a 4-week runtime is the smallest lift that fits", () => {
    const lift = liftForRuntime(defaults, 4);
    expect(lift).toBeGreaterThan(15);
    expect(lift).toBeLessThan(17);
    expect(analyse({ ...defaults, lift }).runtimeWeeks).toBeLessThanOrEqual(4);
    expect(analyse({ ...defaults, lift: lift - 0.05 }).runtimeWeeks).toBeGreaterThan(4);
  });
  it("lift needed is infinite when no lift can finish in time", () => {
    expect(liftForRuntime({ ...defaults, visitors: 100, allocation: 5, variants: 5, baseline: 50 }, 2)).toBe(Number.POSITIVE_INFINITY);
  });
  it("maximum justifiable cost is the gross revenue over the horizon at the expected lift", () => {
    expect(analyse(defaults).levers.maxCost).toBeCloseTo(172800, 6);
    expect(analyse({ ...defaults, cost: 172800 }).netRevenueOverHorizon).toBeCloseTo(0, 6);
  });
  it("reports the runtime the free levers would give", () => {
    const a = analyse({ ...defaults, allocation: 50, variants: 4 });
    expect(a.levers.runtimeWeeksAtFullAllocation).toBeCloseTo(a.runtimeWeeks / 2, 9);
    expect(a.levers.runtimeWeeksWithTwoArms).toBeCloseTo(a.runtimeWeeks / 2, 9);
  });
});

describe("copy only names levers that exist", () => {
  const slow: PlannerInputs = { ...DEFAULT_INPUTS, visitors: 4000 };
  it("does not suggest cutting variants with 2 arms", () => {
    const a = analyse(slow);
    expect(a.verdict).toBe("GO BIGGER");
    expect(verdictSentence(slow, a)).not.toMatch(/variants|arms/);
    expect(leverAdvice(slow, a).headline).toContain("2.2x the traffic");
  });
  it("suggests cutting variants once there are more than 2", () => {
    const three: PlannerInputs = { ...DEFAULT_INPUTS, variants: 3 };
    const a = analyse(three);
    expect(a.verdict).toBe("GO BIGGER");
    expect(verdictSentence(three, a)).toContain("cut variants");
    expect(leverAdvice(three, a).headline).toContain("Cut to 2 arms and this becomes a RUN IT");
  });
  it("for a test that cannot pay back, the lever is cost or lift, not speed", () => {
    const preset = PRESETS[2];
    if (!preset) throw new Error("missing preset");
    const inputs: PlannerInputs = { ...preset.inputs, currency: "EUR" };
    const advice = leverAdvice(inputs, analyse(inputs));
    expect(advice.headline).toContain("€2,880");
    expect(advice.items.map((i) => i.label)).toEqual(["Maximum justifiable cost", "Lift needed to break even"]);
  });
  it("reads properly whatever the number: an 8% lift, a 15% lift, ROI percent uncapped", () => {
    const eight: PlannerInputs = { ...DEFAULT_INPUTS, visitors: 60000, lift: 8 };
    const brief = buildBrief(eight, analyse(eight), "link");
    expect(brief).not.toMatch(/\ba 8%/);
    expect(buildBrief(DEFAULT_INPUTS, analyse(DEFAULT_INPUTS), "link")).toContain("42.2x (4,220%)");
  });
  it("uses hyphens, never long dashes, in the brief", () => {
    const brief = buildBrief(DEFAULT_INPUTS, analyse(DEFAULT_INPUTS), "https://example.test/?x=1");
    expect(brief).not.toMatch(/[\u2013\u2014]/);
    expect(brief).toContain("## Verdict: RUN IT");
    expect(brief).toContain("https://example.test/?x=1");
  });
});

describe("shared links", () => {
  it("clamps values and drops junk", () => {
    expect(
      parseSearch({ visitors: 5, lift: "250", baseline: "abc", confidence: 90, currency: "gbp", horizon: 99, variants: 9, allocation: 1, power: 85 }),
    ).toEqual({ visitors: 100, lift: 100, confidence: 90, currency: "GBP", horizon: 52, variants: 5, allocation: 5 });
  });
  it("old links without allocation, variants and power still load with the defaults", () => {
    const old = { visitors: 60000, baseline: 3, lift: 8, value: 85, cost: 5000, horizon: 12, confidence: 95, currency: "USD" };
    const inputs = { ...DEFAULT_INPUTS, ...parseSearch(old) };
    expect(inputs).toMatchObject({ visitors: 60000, allocation: 100, variants: 2, power: 80, currency: "USD" });
  });
  it("round-trips every input", () => {
    const inputs: PlannerInputs = { ...DEFAULT_INPUTS, allocation: 40, variants: 3, power: 90, currency: "GBP" };
    const parsed = parseSearch(Object.fromEntries(new URLSearchParams(toQueryString(inputs))));
    expect({ ...DEFAULT_INPUTS, ...parsed }).toEqual(inputs);
  });
});

describe("comparison", () => {
  const scenario = (id: string, overrides: Partial<PlannerInputs>): SavedScenario => ({
    id,
    name: id,
    inputs: { ...DEFAULT_INPUTS, ...overrides },
  });
  it("ranks by net revenue over the horizon per week of runtime, best first", () => {
    const ranked = rankScenarios([
      scenario("slow", { allocation: 25 }),
      scenario("default", {}),
      scenario("loser", { value: 5 }),
    ]);
    expect(ranked.map((s) => s.id)).toEqual(["default", "slow", "loser"]);
    expect(ranked.map((s) => s.rank)).toEqual([1, 2, 3]);
  });
  it("holds at most 6 scenarios", () => {
    let list: SavedScenario[] = [];
    for (let i = 0; i < 8; i++) list = addScenario(list, scenario(`s${i}`, {}));
    expect(list).toHaveLength(MAX_SCENARIOS);
    expect(MAX_SCENARIOS).toBe(6);
  });
  it("reads stored scenarios defensively", () => {
    expect(parseStored("not json")).toEqual([]);
    expect(parseStored(JSON.stringify([{ id: "a", name: "A", inputs: { visitors: 1, lift: 20 } }, { nope: true }]))).toEqual([
      { id: "a", name: "A", inputs: { ...DEFAULT_INPUTS, visitors: 100, lift: 20 } },
    ]);
  });
});
