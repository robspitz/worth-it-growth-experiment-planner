/** Saved scenarios for the comparison table. Kept only in the visitor's browser. */
import { analyse, type Analysis } from "./experiment-stats";
import { DEFAULT_INPUTS, parseSearch, type PlannerInputs } from "./planner";

export const MAX_SCENARIOS = 6;
export const STORAGE_KEY = "worth-it:comparison:v1";

export interface SavedScenario {
  id: string;
  name: string;
  inputs: PlannerInputs;
}

export interface RankedScenario extends SavedScenario {
  analysis: Analysis;
  rank: number;
}

/** Best first: expected net revenue over the horizon per week of recommended runtime. */
export function rankScenarios(scenarios: readonly SavedScenario[]): RankedScenario[] {
  return scenarios
    .map((scenario) => ({ ...scenario, analysis: analyse(scenario.inputs) }))
    .sort((a, b) => b.analysis.impactEfficiency - a.analysis.impactEfficiency)
    .map((scenario, i) => ({ ...scenario, rank: i + 1 }));
}

/** Adds a scenario unless the table is full. Returns the same list when full. */
export function addScenario(scenarios: readonly SavedScenario[], scenario: SavedScenario): SavedScenario[] {
  if (scenarios.length >= MAX_SCENARIOS) return [...scenarios];
  return [...scenarios, scenario];
}

/** Parses stored JSON defensively: anything malformed is dropped, inputs are clamped. */
export function parseStored(raw: string | null): SavedScenario[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const out: SavedScenario[] = [];
    for (const entry of data) {
      if (typeof entry !== "object" || entry === null) continue;
      const record = entry as Record<string, unknown>;
      const id = record["id"];
      const name = record["name"];
      const inputs = record["inputs"];
      if (typeof id !== "string" || typeof name !== "string" || typeof inputs !== "object" || inputs === null) continue;
      out.push({ id, name, inputs: { ...DEFAULT_INPUTS, ...parseSearch(inputs as Record<string, unknown>) } });
    }
    return out.slice(0, MAX_SCENARIOS);
  } catch {
    return [];
  }
}
