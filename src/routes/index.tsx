import { useCallback, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Planner } from "@/components/planner/Planner";
import { DEFAULT_INPUTS, parseSearch, type PlannerInputs } from "@/lib/planner";

const TITLE = "Worth It? - Growth Experiment ROI Planner by Rob Spitz";
const DESCRIPTION =
  "Is this growth experiment worth running? Get sample size, runtime, break-even lift, payback time and a straight verdict: run it, go bigger, or kill it. Free, no signup.";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): Partial<PlannerInputs> => parseSearch(search),
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  // Shared links fill the form once, on load. After that the form drives the URL.
  const [initial] = useState<PlannerInputs>(() => ({ ...DEFAULT_INPUTS, ...search }));
  const syncUrl = useCallback(
    (inputs: PlannerInputs) => {
      void navigate({ to: ".", search: inputs, replace: true, resetScroll: false });
    },
    [navigate],
  );
  return <Planner initial={initial} onInputsChange={syncUrl} />;
}
