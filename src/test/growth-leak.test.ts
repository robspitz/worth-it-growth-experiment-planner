import { describe, expect, it } from "vitest";
import { DEFAULT_INPUTS, parseGrowthLeakFragment, parseSearch, toQueryString } from "@/lib/planner";

describe("Growth Leak handoff", () => {
  it.each([
    "#name=Checkout&metric=Signups&current=30&target=36",
    "#experiment=Checkout&metric=Signups&currentRate=0.30&targetRate=0.36",
    "#?title=Checkout&metric=Signups&from=30%25&to=36%25",
  ])("normalises rates and aliases: %s", (fragment) => {
    expect(parseGrowthLeakFragment(fragment, DEFAULT_INPUTS)).toEqual({
      experimentName: "Checkout", metric: "Signups", baseline: 30, lift: 20,
    });
  });
  it("reads partial handoffs without replacing unrelated inputs", () => {
    expect(parseGrowthLeakFragment("#title=Test%20the%20form", DEFAULT_INPUTS)).toEqual({ experimentName: "Test the form" });
    expect(parseGrowthLeakFragment("#current=0.03", DEFAULT_INPUTS)).toEqual({ baseline: 3 });
    expect(parseGrowthLeakFragment("#target=4.6", DEFAULT_INPUTS)).toEqual({ lift: 15 });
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
    expect(parseGrowthLeakFragment("#current=70&target=100", DEFAULT_INPUTS)).toEqual({ baseline: 50, lift: 100 });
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
