import { describe, expect, it } from "vitest";
import { analyse } from "@/lib/experiment-stats";
import { buildBrief, DEFAULT_INPUTS, parseGrowthLeakFragment, parseSearch, toQueryString } from "@/lib/planner";

describe("Growth Leak handoff", () => {
  it.each([
    "#name=Checkout&metric=Signups&current=30&target=36",
    "#experiment=Checkout&metric=Signups&currentRate=0.30&targetRate=0.36",
    "#?title=Checkout&metric=Signups&from=30%25&to=36%25",
  ])("normalises rates and aliases: %s", (fragment) => {
    expect(parseGrowthLeakFragment(fragment, DEFAULT_INPUTS)).toEqual({
      experimentName: "Checkout", metric: "Signups", baseline: 30, lift: 20, valueRequired: true,
    });
  });
  it("reads partial handoffs without replacing unrelated inputs", () => {
    expect(parseGrowthLeakFragment("#title=Test%20the%20form", DEFAULT_INPUTS)).toEqual({ experimentName: "Test the form", valueRequired: true });
    expect(parseGrowthLeakFragment("#current=0.03", DEFAULT_INPUTS)).toEqual({ baseline: 3, valueRequired: true });
    expect(parseGrowthLeakFragment("#target=4.6", DEFAULT_INPUTS)).toEqual({ lift: 15, valueRequired: true });
  });
  it.each(["", "#verdict", "#other=thing", "#current=nope&target=Infinity", "#current=0&target=-3", "#name=%ZZ"])("ignores absent or invalid fragments: %s", (fragment) => {
    expect(parseGrowthLeakFragment(fragment, DEFAULT_INPUTS)).toBeNull();
  });
  it("keeps imported metadata in shareable links", () => {
    const inputs = { ...DEFAULT_INPUTS, ...parseGrowthLeakFragment("#name=Form%20test&metric=Signups&from=3&to=3.24", DEFAULT_INPUTS) };
    expect(inputs.lift).toBe(8);
    expect(parseSearch(Object.fromEntries(new URLSearchParams(toQueryString(inputs))))).toEqual(inputs);
  });
  it("clamps valid rates to the calculator's existing ranges", () => {
    expect(parseGrowthLeakFragment("#current=70&target=100", DEFAULT_INPUTS)).toEqual({ baseline: 50, lift: 100, valueRequired: true });
  });
});

describe("fresh-visitor currency", () => {
  it("defaults to USD, without altering numeric amounts when the currency changes", () => {
    expect(DEFAULT_INPUTS.currency).toBe("USD");
    for (const currency of ["GBP", "EUR", "USD"]) {
      expect({ ...DEFAULT_INPUTS, ...parseSearch({ currency }) }).toEqual({ ...DEFAULT_INPUTS, currency });
    }
  });
});


describe("handoff money and units", () => {
  it("imports explicit weekly traffic and per-customer revenue", () => {
    expect(parseGrowthLeakFragment("#visitors=1200&revenuePerCustomer=40", DEFAULT_INPUTS)).toEqual({ visitors: 1200, value: 40 });
  });
  it("converts monthly traffic to average weekly traffic", () => {
    const imported = parseGrowthLeakFragment("#traffic=52000&trafficPeriod=monthly&value=10&current=10&target=12", DEFAULT_INPUTS);
    const inputs = { ...DEFAULT_INPUTS, ...imported };
    expect(inputs.visitors).toBe(12000);
    expect(analyse(inputs).extraRevenuePerWeek).toBeCloseTo(2400);
  });
  it("does not turn a $2,000 monthly total into per-conversion revenue", () => {
    const imported = parseGrowthLeakFragment("#name=Fix&monthlyTraffic=5200&revenue=2000&revenueUnit=monthly", DEFAULT_INPUTS);
    expect(imported).toEqual({ experimentName: "Fix", visitors: 1200, valueRequired: true });
    const inputs = { ...DEFAULT_INPUTS, ...imported };
    const brief = buildBrief(inputs, analyse(inputs), "https://worthit.robspitz.com");
    expect(brief).toContain("Add your value per conversion to see the verdict");
    expect(brief).not.toContain("RUN IT");
    expect(brief).not.toContain("KILL IT");
  });
  it("preserves the hold through refresh and shared links", () => {
    const inputs = { ...DEFAULT_INPUTS, ...parseGrowthLeakFragment("#name=Fix&traffic=2000", DEFAULT_INPUTS) };
    expect(parseSearch(Object.fromEntries(new URLSearchParams(toQueryString(inputs))))).toEqual(inputs);
    expect(inputs.valueRequired).toBe(true);
  });
  it("ignores invalid revenue rather than releasing the hold", () => {
    expect(parseGrowthLeakFragment("#name=Fix&value=NaN", DEFAULT_INPUTS)?.valueRequired).toBe(true);
  });
});
