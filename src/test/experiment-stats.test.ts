import { describe, expect, it } from "vitest";
import {
  analyse,
  breakEvenLift,
  decideVerdict,
  inverseNormalCdf,
  runtime,
  sampleSizePerVariant,
  type ExperimentInputs,
} from "@/lib/experiment-stats";
import { DEFAULT_INPUTS, PRESETS, parseSearch } from "@/lib/planner";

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
  it("is infinite when there is no lift to detect", () => {
    expect(sampleSizePerVariant(4, 0, 95)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("runtime", () => {
  it("divides the total sample by traffic, rounding days up", () => {
    expect(runtime(35886, 8000)).toEqual({ days: 32, weeks: 35886 / 8000 });
    expect(runtime(14000, 7000)).toEqual({ days: 14, weeks: 2 });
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

describe("analyse", () => {
  it("computes the money for the default scenario", () => {
    const a = analyse(defaults);
    expect(a.sampleTotal).toBe(35886);
    expect(a.runtimeDays).toBe(32);
    expect(a.extraConversionsPerWeek).toBeCloseTo(48, 9);
    expect(a.extraRevenuePerWeek).toBeCloseTo(14400, 6);
    expect(a.extraRevenueOverHorizon).toBeCloseTo(172800, 6);
    expect(a.paybackWeeks).toBeCloseTo(4000 / 14400, 9);
  });
  it("highlights the sensitivity row closest to the expected lift", () => {
    expect(analyse({ ...defaults, lift: 18 }).sensitivity.filter((r) => r.closest).map((r) => r.lift)).toEqual([20]);
    // 15% sits exactly between 10% and 20%: the tie goes to the more conservative row
    expect(analyse(defaults).sensitivity.filter((r) => r.closest).map((r) => r.lift)).toEqual([10]);
    expect(analyse({ ...defaults, lift: 6 }).sensitivity.filter((r) => r.closest).map((r) => r.lift)).toEqual([5]);
  });
});

describe("decideVerdict", () => {
  const base = { expectedLift: 15, breakEvenLift: 1, runtimeWeeks: 2 };
  it("RUN IT when it pays back and finishes within 4 weeks", () => {
    expect(decideVerdict(base).verdict).toBe("RUN IT");
    expect(decideVerdict({ ...base, runtimeWeeks: 4 }).verdict).toBe("RUN IT");
  });
  it("GO BIGGER when it pays back but takes over 4 weeks", () => {
    expect(decideVerdict({ ...base, runtimeWeeks: 4.1 }).verdict).toBe("GO BIGGER");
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
  it("the defaults and the three presets land on the expected verdicts", () => {
    expect(analyse(defaults).verdict).toBe("GO BIGGER");
    expect(PRESETS.map((p) => analyse(p.inputs).verdict)).toEqual(["GO BIGGER", "RUN IT", "KILL IT"]);
  });
});

describe("parseSearch", () => {
  it("clamps shared-link values and drops junk", () => {
    expect(parseSearch({ visitors: 5, lift: "250", baseline: "abc", confidence: 90, currency: "gbp", horizon: 99 })).toEqual({
      visitors: 100,
      lift: 100,
      confidence: 90,
      currency: "GBP",
      horizon: 52,
    });
  });
});
