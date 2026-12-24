import { describe, expect, it } from "vitest";
import {
  analyse,
  breakEvenLift,
  chanceForRunIt,
  decideVerdict,
  expectedNet,
  recommendedRuntime,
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
  assumptions,
  buildBrief,
  formatRate,
  leverAdvice,
  liftedRate,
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

describe("runtime floor", () => {
  it("recommended runtime is max(sample runtime, 14 days)", () => {
    expect(recommendedRuntime(8000, 14000)).toEqual({ sampleDays: 4, sampleWeeks: 8000 / 14000, days: 14, weeks: 2, floored: true });
    expect(recommendedRuntime(14000, 7000)).toEqual({ sampleDays: 14, sampleWeeks: 2, days: 14, weeks: 2, floored: false });
    expect(recommendedRuntime(35886, 8000)).toEqual({ sampleDays: 32, sampleWeeks: 35886 / 8000, days: 32, weeks: 35886 / 8000, floored: false });
  });
  it("a fast test shows both the sample runtime and the 14-day recommendation", () => {
    const fast = analyse({ ...defaults, visitors: 80000 });
    expect(fast.sampleRuntimeDays).toBe(4);
    expect(fast.runtimeDays).toBe(14);
    expect(fast.runtimeWeeks).toBe(2);
    expect(fast.runtimeFloored).toBe(true);
  });
  it("payback from test start uses the recommended runtime", () => {
    const fast = analyse({ ...defaults, visitors: 80000 });
    expect(fast.paybackFromStartWeeks).toBeCloseTo(2 + 4000 / 144000, 9);
  });
  it("sensitivity runtimes are floored at 14 days too", () => {
    const rows = analyse({ ...defaults, visitors: 80000 }).sensitivity;
    expect(rows.every((r) => r.runtimeDays >= 14 && r.runtimeWeeks >= 2)).toBe(true);
    const twenty = rows.find((r) => r.lift === 20);
    expect(twenty).toMatchObject({ runtimeDays: 14, runtimeWeeks: 2, floored: true });
    expect(twenty?.sampleDays).toBeLessThan(14);
    expect(rows.find((r) => r.lift === 2)?.floored).toBe(false);
  });
  it("the unfloored defaults are unchanged", () => {
    const a = analyse(defaults);
    expect(a.runtimeFloored).toBe(false);
    expect(a.runtimeDays).toBe(a.sampleRuntimeDays);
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
  it("is cost divided by (chance x baseline revenue over the horizon)", () => {
    // 8,000 x 4% x 300 x 12 weeks = 1,152,000 baseline revenue; 4,000 / (20% x 1,152,000) = 1.736%
    expect(breakEvenLift(defaults)).toBeCloseTo(1.7361, 4);
    // A certain win needs only 4,000 / 1,152,000 = 0.347%
    expect(breakEvenLift({ ...defaults, chance: 100 })).toBeCloseTo(0.3472, 4);
    expect(breakEvenLift({ ...defaults, chance: 10 })).toBeCloseTo(3.4722, 4);
  });
  it("at exactly the break-even lift, expected revenue over the horizon equals the cost", () => {
    const lift = breakEvenLift(defaults);
    const a = analyse({ ...defaults, lift });
    expect(a.expectedRevenueOverHorizon).toBeCloseTo(defaults.cost, 6);
    expect(a.expectedNetRevenue).toBeCloseTo(0, 6);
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
  it("expected value at the 20% default: 20% x 172,800 - 4,000 = 30,560 net, 7.64x ROI", () => {
    expect(DEFAULT_INPUTS.chance).toBe(20);
    expect(expectedNet(20, 172800, 4000)).toBeCloseTo(30560, 6);
    expect(a.expectedRevenueOverHorizon).toBeCloseTo(34560, 6);
    expect(a.expectedNetRevenue).toBeCloseTo(30560, 6);
    expect(a.expectedRoiMultiple).toBeCloseTo(7.64, 9);
    expect(a.expectedCostRecoveryMultiple).toBeCloseTo(8.64, 9);
  });
  it("expected net scales with the chance of winning and goes negative when the chance is too low", () => {
    expect(analyse({ ...defaults, chance: 50 }).expectedNetRevenue).toBeCloseTo(82400, 6);
    // Ecommerce-style thin win: 5% x 28,800 gross = 1,440, minus 4,000
    expect(analyse({ ...defaults, value: 50, chance: 5 }).expectedNetRevenue).toBeCloseTo(-2560, 6);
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
  it("impact efficiency is expected net revenue per week of recommended runtime", () => {
    expect(a.impactEfficiency).toBeCloseTo(30560 / (35886 / 8000), 6);
    const fast = analyse({ ...defaults, visitors: 80000 });
    expect(fast.impactEfficiency).toBeCloseTo(fast.expectedNetRevenue / 2, 6);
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
  const base = { expectedLift: 15, breakEvenLift: 1, runtimeWeeks: 2, expectedNet: 100_000, cost: 4000 };
  it("RUN IT when it pays back and finishes within 4 weeks, whatever the payoff multiple", () => {
    expect(decideVerdict(base)).toEqual({ verdict: "RUN IT", reason: "fast-and-pays" });
    expect(decideVerdict({ ...base, runtimeWeeks: 4, expectedNet: 1000 }).verdict).toBe("RUN IT");
  });
  it("RUN IT between 4 and 6 weeks when expected net revenue is at least 5x cost", () => {
    expect(decideVerdict({ ...base, runtimeWeeks: 4.5 })).toEqual({ verdict: "RUN IT", reason: "slow-but-worth-it" });
    expect(decideVerdict({ ...base, runtimeWeeks: 6, expectedNet: 20_000 }).verdict).toBe("RUN IT");
  });
  it("GO BIGGER between 4 and 6 weeks when expected net revenue is less than 5x cost", () => {
    expect(decideVerdict({ ...base, runtimeWeeks: 4.5, expectedNet: 19_999 })).toEqual({
      verdict: "GO BIGGER",
      reason: "slow-thin-payoff",
    });
  });
  it("GO BIGGER over 6 weeks however big the payoff", () => {
    expect(decideVerdict({ ...base, runtimeWeeks: 6.1, expectedNet: 10_000_000 })).toEqual({
      verdict: "GO BIGGER",
      reason: "slow-to-learn",
    });
    expect(decideVerdict({ ...base, runtimeWeeks: 12 }).verdict).toBe("GO BIGGER");
  });
  it("KILL IT when break-even lift is higher than the expected lift", () => {
    expect(decideVerdict({ ...base, breakEvenLift: 15.1 })).toEqual({ verdict: "KILL IT", reason: "cannot-pay-back" });
  });
  it("KILL IT when expected net is negative", () => {
    expect(decideVerdict({ ...base, expectedNet: -1 })).toEqual({ verdict: "KILL IT", reason: "cannot-pay-back" });
    expect(decideVerdict({ ...base, expectedNet: 0 }).verdict).toBe("RUN IT");
  });
  it("uses expected net, not the if-it-wins net: a win worth 3.3x the cost is killed at a 20% chance", () => {
    // If it wins: 17,280 gross on a 4,000 cost. Expected: 20% x 17,280 - 4,000 = -544.
    const a = analyse({ ...defaults, value: 30 });
    expect(a.netRevenueOverHorizon).toBeCloseTo(13280, 6);
    expect(a.expectedNetRevenue).toBeCloseTo(-544, 6);
    expect(a.verdict).toBe("KILL IT");
    expect(a.reason).toBe("cannot-pay-back");
    expect(analyse({ ...defaults, value: 30, chance: 30 }).verdict).not.toBe("KILL IT");
  });
  it("weighs the payoff on expected net: 4.5 weeks is RUN IT at 20% but GO BIGGER at 10%", () => {
    // 10% x 172,800 - 4,000 = 13,280, under 5 x 4,000
    expect(analyse({ ...defaults, chance: 10 }).reason).toBe("slow-thin-payoff");
    expect(analyse({ ...defaults, chance: 20 }).reason).toBe("slow-but-worth-it");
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
    const sentence = verdictSentence(DEFAULT_INPUTS, a);
    expect(sentence).toContain("4.5 weeks");
    expect(sentence).toContain("20% chance of winning");
    expect(sentence).toContain("7.6x");
    expect(sentence).toContain("$30,560");
  });
  it("the three presets land on three different verdicts", () => {
    expect(PRESETS.map((p) => analyse(p.inputs).verdict)).toEqual(["GO BIGGER", "RUN IT", "KILL IT"]);
  });
});

describe("biggest lever", () => {
  it("5% chance needs 14% to earn RUN IT at the default 4.5-week runtime, not just break even", () => {
    const inputs = { ...DEFAULT_INPUTS, chance: 5 };
    const a = analyse(inputs);
    expect(a.reason).toBe("slow-thin-payoff");
    expect(a.levers.runItChance).toBe(14);
    expect(analyse({ ...inputs, chance: 13 }).verdict).toBe("GO BIGGER");
    expect(analyse({ ...inputs, chance: 14 }).verdict).toBe("RUN IT");
    expect(leverAdvice(inputs, a).headline).toContain("a 14% win chance");
    expect(leverAdvice(inputs, a).items[0]?.label).toBe("Win chance needed for RUN IT");
    expect(buildBrief(inputs, a, "link")).toContain("14% win chance");
  });
  it("a fast test only needs to break even, and uses the smallest supported whole-percent chance", () => {
    expect(chanceForRunIt(defaults, 172800, 4)).toBe(3);
    expect(chanceForRunIt(defaults, 400000, 2)).toBe(1);
    expect(chanceForRunIt(defaults, 4000, 2)).toBe(Number.POSITIVE_INFINITY);
  });
  it("chance cannot override the six-week ceiling or unrealistic lift", () => {
    expect(chanceForRunIt(defaults, 10000000, 6.1)).toBe(Number.POSITIVE_INFINITY);
    expect(chanceForRunIt({ ...defaults, lift: 51 }, 10000000, 2)).toBe(Number.POSITIVE_INFINITY);
    const preset = PRESETS[0];
    if (!preset) throw new Error("missing preset");
    const a = analyse(preset.inputs);
    expect(a.expectedRoiMultiple).toBeCloseTo(26.3, 1);
    expect(a.runtimeWeeks).toBeCloseTo(9.6, 1);
    expect(a.verdict).toBe("GO BIGGER");
    expect(a.levers.runItChance).toBe(Number.POSITIVE_INFINITY);
  });
  it("negative returns also show whether chance alone can earn RUN IT", () => {
    const inputs = { ...DEFAULT_INPUTS, chance: 1 };
    const a = analyse(inputs);
    expect(a.verdict).toBe("KILL IT");
    expect(a.levers.runItChance).toBe(14);
    expect(leverAdvice(inputs, a).items[0]?.value).toBe("14%");
  });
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
  it("maximum justifiable cost is the expected revenue over the horizon", () => {
    expect(analyse(defaults).levers.maxCost).toBeCloseTo(34560, 6);
    expect(analyse({ ...defaults, cost: 34560 }).expectedNetRevenue).toBeCloseTo(0, 6);
  });
  it("break-even chance is cost divided by the gross win", () => {
    expect(analyse(defaults).levers.breakEvenChance).toBeCloseTo((4000 / 172800) * 100, 9);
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
    // 2,880 gross if it wins, 20% chance: 576 is the most this test can cost
    expect(advice.headline).toContain("€576");
    expect(advice.items.map((i) => i.label)).toEqual([
      "Win chance needed for RUN IT",
      "Maximum justifiable cost",
      "Lift needed to break even",
      "Chance of winning needed to break even",
    ]);
  });
  it("reads properly whatever the number: an 8% lift, a 15% lift, ROI percent uncapped", () => {
    const eight: PlannerInputs = { ...DEFAULT_INPUTS, visitors: 60000, lift: 8 };
    const brief = buildBrief(eight, analyse(eight), "link");
    expect(brief).not.toMatch(/\ba 8%/);
    const defaultBrief = buildBrief(DEFAULT_INPUTS, analyse(DEFAULT_INPUTS), "link");
    expect(defaultBrief).toContain("42.2x (4,220%)");
    expect(defaultBrief).toContain("Expected ROI over 12 weeks: 7.6x (764%)");
    expect(defaultBrief).toContain("Chance this test wins: 20%");
    expect(defaultBrief).toContain("Expected net revenue over 12 weeks: $30,560");
  });
  it("never tells anyone to skip the test and launch", () => {
    const scenarios: PlannerInputs[] = [
      DEFAULT_INPUTS,
      { ...DEFAULT_INPUTS, visitors: 80000 },
      { ...DEFAULT_INPUTS, visitors: 4000 },
      { ...DEFAULT_INPUTS, value: 5 },
      { ...DEFAULT_INPUTS, lift: 60 },
    ];
    for (const inputs of scenarios) {
      const a = analyse(inputs);
      const copy = [verdictSentence(inputs, a), leverAdvice(inputs, a).headline, buildBrief(inputs, a, "link")].join(" ");
      expect(copy).not.toMatch(/\bship/i);
    }
    const fast: PlannerInputs = { ...DEFAULT_INPUTS, visitors: 80000 };
    expect(verdictSentence(fast, analyse(fast))).toContain("Stop debating and run it.");
  });
  it("shows converted rates with two decimals", () => {
    expect(liftedRate({ baseline: 3, lift: 8 })).toBe("3.24%");
    expect(liftedRate({ baseline: 4, lift: 15 })).toBe("4.60%");
    expect(formatRate(12.5)).toBe("12.50%");
  });
  it("assumptions explain expected value and the weekly cycle", () => {
    const titles = assumptions(DEFAULT_INPUTS).map(([title]) => title);
    expect(titles).toContain("Expected value at a 20% chance of winning");
    expect(titles).toContain("14-day minimum runtime");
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
    expect(parseSearch({ chance: 99 })).toEqual({ chance: 90 });
    expect(parseSearch({ chance: "1" })).toEqual({ chance: 1 });
    expect(parseSearch({ chance: "2" })).toEqual({ chance: 2 });
    expect(parseSearch({ chance: "0" })).toEqual({ chance: 1 });
  });
  it("old links without a chance of winning load at 20%", () => {
    const old = { visitors: 60000, allocation: 50, variants: 3, baseline: 3, lift: 8, value: 85, cost: 5000, horizon: 12, confidence: 95, power: 90, currency: "EUR" };
    expect({ ...DEFAULT_INPUTS, ...parseSearch(old) }).toMatchObject({ chance: 20, allocation: 50, variants: 3, power: 90 });
  });
  it("presets keep the 20% default chance", () => {
    expect(PRESETS.map((p) => p.inputs.chance)).toEqual([20, 20, 20]);
  });
  it("old links without allocation, variants and power still load with the defaults", () => {
    const old = { visitors: 60000, baseline: 3, lift: 8, value: 85, cost: 5000, horizon: 12, confidence: 95, currency: "USD" };
    const inputs = { ...DEFAULT_INPUTS, ...parseSearch(old) };
    expect(inputs).toMatchObject({ visitors: 60000, allocation: 100, variants: 2, power: 80, currency: "USD" });
  });
  it("round-trips every input", () => {
    const inputs: PlannerInputs = { ...DEFAULT_INPUTS, allocation: 40, variants: 3, power: 90, chance: 35, currency: "GBP" };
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
  it("ranks by expected net revenue per week of runtime, best first", () => {
    const ranked = rankScenarios([
      scenario("slow", { allocation: 25 }),
      scenario("default", {}),
      scenario("loser", { value: 5 }),
    ]);
    expect(ranked.map((s) => s.id)).toEqual(["default", "slow", "loser"]);
    expect(ranked.map((s) => s.rank)).toEqual([1, 2, 3]);
  });
  it("a likelier, smaller win can outrank a bigger long shot", () => {
    // Long shot: 10% x 172,800 - 4,000 = 13,280. Safer: 60% x half the value (86,400) - 4,000 = 47,840. Same runtime.
    const ranked = rankScenarios([scenario("long shot", { chance: 10 }), scenario("safer", { value: 150, chance: 60 })]);
    expect(ranked.map((s) => s.id)).toEqual(["safer", "long shot"]);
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
