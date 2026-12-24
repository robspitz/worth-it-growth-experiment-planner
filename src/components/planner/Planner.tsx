import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, ClipboardList, Download, Link2, Plus, RotateCcw, Trash2, Upload } from "lucide-react";
import {
  BIGGER_RUNTIME_WEEKS,
  KILL_RUNTIME_WEEKS,
  MAX_REALISTIC_LIFT,
  MIN_RUNTIME_DAYS,
  SLOW_RUNTIME_WEEKS,
  analyse,
  type Verdict,
} from "@/lib/experiment-stats";
import {
  CURRENCIES,
  CURRENCY_SYMBOL,
  DEFAULT_INPUTS,
  LIMITS,
  POWERS,
  PRESETS,
  VARIANT_COUNTS,
  assumptions,
  buildBrief,
  formatDays,
  formatMoney,
  formatMultiple,
  formatNumber,
  formatPercent,
  formatRoiPercent,
  formatWeeks,
  leverAdvice,
  liftedRate,
  parseGrowthLeakFragment,
  toQueryString,
  verdictSentence,
  withArticle,
  type PlannerInputs,
} from "@/lib/planner";
import {
  MAX_SCENARIOS,
  STORAGE_KEY,
  addScenario,
  parseStored,
  rankScenarios,
  type SavedScenario,
} from "@/lib/comparison";
import { Segmented, SliderField } from "./fields";

const VERDICT_KEY: Record<Verdict, "run" | "bigger" | "kill"> = {
  "RUN IT": "run",
  "GO BIGGER": "bigger",
  "KILL IT": "kill",
};

/** Saved scenarios show their own verdict colour, whatever the live verdict is. */
const VERDICT_CHIP: Record<Verdict, string> = {
  "RUN IT": "border-run text-run",
  "GO BIGGER": "border-bigger text-bigger",
  "KILL IT": "border-kill text-kill",
};

const BUTTON =
  "inline-flex h-11 items-center gap-2 border border-input px-4 font-mono text-xs uppercase tracking-widest transition-colors hover:border-signal hover:text-signal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-input disabled:hover:text-foreground";

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Phones get the share sheet (so the file can be saved), everything else a plain download. */
async function deliverFile(blob: Blob, filename: string) {
  const file = new File([blob], filename, { type: blob.type });
  const touch = window.matchMedia("(pointer: coarse)").matches;
  if (touch && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
    }
  }
  downloadBlob(blob, filename);
}

function shareLink(inputs: PlannerInputs): string {
  return `${window.location.origin}${window.location.pathname}?${toQueryString(inputs)}`;
}

/** Button that confirms its action for two seconds. `run` returns false when nothing happened. */
function ActionButton({
  label,
  doneLabel,
  icon,
  run,
  disabled,
}: {
  label: string;
  doneLabel: string;
  icon: ReactNode;
  run: () => boolean | Promise<boolean>;
  disabled?: boolean;
}) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={async () => {
        if (!(await run())) return;
        setDone(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setDone(false), 2000);
      }}
      className={BUTTON}
    >
      {done ? <Check className="size-4 text-signal" aria-hidden /> : icon}
      <span aria-live="polite">{done ? doneLabel : label}</span>
    </button>
  );
}

function SectionHeading({ id, index, title, note }: { id: string; index: string; title: string; note?: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t-2 border-foreground pt-3">
      <span className="font-mono text-xs text-signal">{index}</span>
      <h2 id={id} className="font-display text-2xl uppercase tracking-wide">
        {title}
      </h2>
      {note ? <p className="font-mono text-xs text-muted-foreground sm:ml-auto">{note}</p> : null}
    </div>
  );
}

/** Always open on desktop, a show/hide section on phones. */
function CollapsibleSection({
  id,
  index,
  title,
  note,
  open,
  onToggle,
  children,
}: {
  id: string;
  index: string;
  title: string;
  note: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <div className="flex items-baseline gap-x-4 border-t-2 border-foreground pt-3">
        <span className="font-mono text-xs text-signal">{index}</span>
        <h2 id={id} className="min-w-0 font-display text-2xl uppercase tracking-wide">
          {title}
        </h2>
        <p className="ml-auto hidden font-mono text-xs text-muted-foreground lg:block">{note}</p>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          onClick={onToggle}
          className="ml-auto inline-flex h-9 shrink-0 items-center gap-1 self-center font-mono text-xs uppercase tracking-widest text-muted-foreground hover:text-signal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal lg:hidden"
        >
          {open ? "Hide" : "Show"}
          <ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
      </div>
      <div id={`${id}-panel`} className={open ? "" : "hidden lg:block"}>
        {children}
      </div>
    </section>
  );
}

function Stat({
  label,
  value,
  note,
  secondary,
  emphasis,
  size = "lg",
}: {
  label: string;
  value: string;
  note: string;
  /** Second line under the value, e.g. the "if it wins" figure */
  secondary?: string;
  emphasis?: boolean;
  size?: "lg" | "md";
}) {
  return (
    <div className="min-w-0 border-b border-border py-5">
      <dt className="font-mono text-[0.7rem] uppercase tracking-widest text-muted-foreground">{label}</dt>
      <dd
        className={`mt-1 break-words font-display leading-none tabular-nums ${
          size === "lg" ? "text-[clamp(1.9rem,8.5vw,2.6rem)] sm:text-6xl" : "text-[clamp(1.8rem,8vw,2.25rem)] sm:text-5xl"
        } ${emphasis ? "text-signal" : ""}`}
      >
        {value}
      </dd>
      {secondary ? (
        <dd className="mt-2 font-mono text-sm leading-snug tabular-nums text-foreground">{secondary}</dd>
      ) : null}
      <dd className="mt-2 font-mono text-xs leading-relaxed text-muted-foreground">{note}</dd>
    </div>
  );
}

function ChoiceRow({ children, hint }: { children: ReactNode; hint: ReactNode }) {
  return (
    <div className="border-t border-border py-5">
      {children}
      <p className="mt-2 text-sm text-muted-foreground">{hint}</p>
    </div>
  );
}

interface PlannerProps {
  initial: PlannerInputs;
  /** Called (debounced) when inputs change, so the page URL can follow */
  onInputsChange: (inputs: PlannerInputs) => void;
}

export function Planner({ initial, onInputsChange }: PlannerProps) {
  const [inputs, setInputs] = useState<PlannerInputs>(initial);
  const [fromGrowthLeak, setFromGrowthLeak] = useState(false);
  useEffect(() => {
    const imported = parseGrowthLeakFragment(window.location.hash, initial);
    if (!imported) return;
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    setInputs((prev) => ({ ...prev, ...imported }));
    setFromGrowthLeak(true);
  }, [initial]);
  const analysis = useMemo(() => analyse(inputs), [inputs]);
  const lever = useMemo(() => leverAdvice(inputs, analysis), [inputs, analysis]);
  const pendingValue = inputs.valueRequired === true;
  const money = (n: number) => pendingValue ? "Add value" : formatMoney(n, inputs.currency);
  const symbol = CURRENCY_SYMBOL[inputs.currency];
  const sentence = verdictSentence(inputs, analysis);
  const verdictKey = pendingValue ? "pending" : VERDICT_KEY[analysis.verdict];
  const horizon = formatWeeks(inputs.horizon);
  const entering = (inputs.visitors * inputs.allocation) / 100;
  const chance = formatPercent(inputs.chance);
  const lifted = liftedRate(inputs);
  /** Until a number changes, the verdict on screen is the built-in example. */
  const isExample = (Object.keys(DEFAULT_INPUTS) as (keyof PlannerInputs)[]).every(
    (k) => k === "currency" || inputs[k] === DEFAULT_INPUTS[k],
  );

  /* URL follows the form */
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const t = setTimeout(() => onInputsChange(inputs), 250);
    return () => clearTimeout(t);
  }, [inputs, onInputsChange]);

  /* Compact verdict bar appears once the stamp scrolls out of view */
  const stampRef = useRef<HTMLParagraphElement | null>(null);
  const [stampVisible, setStampVisible] = useState(true);
  useEffect(() => {
    const node = stampRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setStampVisible(entry?.isIntersecting ?? true));
    observer.observe(node);
    return () => observer.disconnect();
  }, [analysis.verdict]);

  /* Comparison, kept in this browser only */
  const [scenarios, setScenarios] = useState<SavedScenario[]>([]);
  const [stored, setStored] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [assumptionsOpen, setAssumptionsOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState<Record<string, boolean>>({});
  const nameId = useId();
  useEffect(() => {
    try {
      setScenarios(parseStored(window.localStorage.getItem(STORAGE_KEY)));
    } catch {
      /* storage blocked: comparison works for this visit only */
    }
    setStored(true);
  }, []);
  useEffect(() => {
    if (!stored) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(scenarios));
    } catch {
      /* storage blocked */
    }
  }, [scenarios, stored]);
  const ranked = useMemo(() => rankScenarios(scenarios), [scenarios]);
  const full = scenarios.length >= MAX_SCENARIOS;

  const set = <K extends keyof PlannerInputs>(key: K, value: PlannerInputs[K]) =>
    setInputs((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "value") delete next.valueRequired;
      return next;
    });

  const activePreset = PRESETS.find((p) =>
    (Object.keys(p.inputs) as (keyof typeof p.inputs)[]).every((k) => p.inputs[k] === inputs[k]),
  );
  const maxWeeklyRevenue = Math.max(...analysis.sensitivity.map((r) => r.weeklyRevenue));
  const headroom = inputs.lift / analysis.breakEvenLift;
  const brief = () => buildBrief(inputs, analysis, shareLink(inputs));

  return (
    <div
      data-verdict={verdictKey}
      className="min-h-screen bg-background text-foreground"
      style={{
        backgroundImage:
          "radial-gradient(70rem 34rem at 85% -12rem, color-mix(in oklab, var(--signal) 13%, transparent), transparent 70%)",
      }}
    >
      {/* Compact verdict, pinned to the top so nothing at the bottom of the screen can cover it */}
      <a
        href="#verdict"
        aria-hidden
        tabIndex={-1}
        data-testid="verdict-bar"
        className={`fixed inset-x-0 top-0 z-30 border-b-2 border-signal bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur-sm transition-transform duration-200 ${
          stampVisible ? "-translate-y-full" : "translate-y-0"
        }`}
      >
        <span className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-2.5 sm:px-8">
          <span className="shrink-0 font-display text-2xl uppercase leading-none text-signal sm:text-3xl">
            {pendingValue ? "Add value" : analysis.verdict}
          </span>
          <span className="min-w-0 text-right font-mono text-xs leading-tight text-muted-foreground">
            {pendingValue ? "Add your value per conversion to see the verdict" : <>
            {formatDays(analysis.runtimeDays)} to run
            <span className="block sm:inline">
              <span className="hidden sm:inline"> - </span>expected net {money(analysis.expectedNetRevenue)}
            </span>
            </>}
          </span>
        </span>
      </a>

      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <header className="pt-6 sm:pt-8">
          <div className="flex items-center justify-between gap-4 border-b border-border pb-4 font-mono text-[0.7rem] uppercase tracking-widest text-muted-foreground">
            <span>Growth Experiment ROI Planner</span>
            <span className="text-right">Free - no signup - runs in your browser</span>
          </div>
          <h1 className="mt-8 overflow-visible whitespace-nowrap py-1 pr-2 font-display text-[clamp(3.25rem,15.5vw,12.5rem)] uppercase leading-[1.05] tracking-tight sm:mt-12">
            Worth It<span className="inline-block pl-[0.02em] text-signal">?</span>
          </h1>
          <p className="mt-6 max-w-2xl text-xl leading-snug text-muted-foreground sm:text-2xl">
            Should you run this experiment - or kill it before it eats your budget?
          </p>
          <p className="mt-4 font-mono text-xs uppercase tracking-widest text-muted-foreground">
            by{" "}
            <a
              href="https://robspitz.com"
              target="_blank"
              rel="noopener"
              className="text-foreground underline decoration-signal decoration-2 underline-offset-4 hover:text-signal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
            >
              Rob Spitz
            </a>
          </p>
        </header>
        {fromGrowthLeak && (
          <p role="status" className="mt-5 text-sm text-muted-foreground">
            Pre-filled from Growth Leak - check the numbers
            <span className="mt-2 block text-sm">Traffic is weekly here. Monthly traffic is converted using 12 months / 52 weeks. Value is per conversion, not a monthly revenue total.</span>
          </p>
        )}

        <main className="mt-10 grid gap-x-14 gap-y-10 pb-16 lg:mt-14 lg:grid-cols-12 lg:grid-rows-[auto_auto_1fr]">
          {/* ---------- Presets: first on phones, top left on desktop ---------- */}
          <div className="min-w-0 lg:col-span-5 lg:col-start-1 lg:row-start-1">
            <p id="presets-label" className="font-mono text-[0.7rem] uppercase tracking-widest text-muted-foreground">
              Start from a preset - or enter your own numbers
            </p>
            <div role="group" aria-labelledby="presets-label" className="mt-3 flex flex-wrap gap-2">
              {PRESETS.map((preset) => {
                  const active = activePreset === preset;
                  return (
                    <button
                      key={preset.name}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setInputs((prev) => ({ ...preset.inputs, currency: prev.currency }))}
                      className={`h-10 border px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal ${
                        active
                          ? "border-signal bg-signal text-signal-foreground"
                          : "border-input hover:border-signal hover:text-signal"
                      }`}
                    >
                      {preset.name}
                    </button>
                  );
                })}
            </div>
          </div>

          {/* ---------- Verdict and money: after the presets on phones, top right on desktop ---------- */}
          <div className="@container min-w-0 space-y-12 lg:col-span-7 lg:col-start-6 lg:row-span-2 lg:row-start-1">
            <section id="verdict" aria-labelledby="verdict-heading" className="scroll-mt-20">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <h2 id="verdict-heading" className="font-mono text-[0.7rem] uppercase tracking-widest text-muted-foreground">
                  The verdict
                </h2>
                {isExample && !pendingValue ? (
                  <p
                    data-testid="example-label"
                    className="border border-signal px-2 py-1 font-mono text-[0.7rem] uppercase tracking-widest text-signal"
                  >
                    Example - enter your numbers <span className="lg:hidden">below</span>
                    <span className="hidden lg:inline">on the left</span>
                  </p>
                ) : null}
              </div>
              <div role="status" aria-live="polite" aria-atomic="true">
                <div className="mt-5 flex justify-start pl-1">
                  <p
                    key={pendingValue ? "Add value" : analysis.verdict}
                    ref={stampRef}
                    data-testid="verdict"
                    className="-rotate-2 whitespace-nowrap border-[5px] border-signal px-[0.22em] pb-[0.06em] pt-[0.1em] font-display text-[clamp(3rem,18cqw,9.5rem)] uppercase leading-none text-signal outline-2 outline-offset-[5px] outline-signal motion-safe:animate-stamp"
                  >
                    {pendingValue ? "Add value" : analysis.verdict}
                  </p>
                </div>
                <p data-testid="verdict-sentence" className="mt-9 max-w-2xl text-xl leading-snug sm:text-2xl">
                  {pendingValue ? "Add your value per conversion to see the verdict" : sentence}
                </p>
              </div>
              <div className="mt-7 flex flex-wrap gap-3">
                <ActionButton
                  label="Copy link"
                  doneLabel="Copied"
                  icon={<Link2 className="size-4" aria-hidden />}
                  run={() => copyText(shareLink(inputs))}
                />
                <ActionButton
                  label="Copy experiment brief"
                  doneLabel="Copied"
                  icon={<ClipboardList className="size-4" aria-hidden />}
                  disabled={pendingValue}
                  run={() => copyText(brief())}
                />
                <ActionButton
                  label="Download brief (.md)"
                  disabled={pendingValue}
                  doneLabel="Downloaded"
                  icon={<Download className="size-4" aria-hidden />}
                  run={async () => {
                    await deliverFile(new Blob([brief()], { type: "text/markdown;charset=utf-8" }), "worth-it-experiment-brief.md");
                    return true;
                  }}
                />
                <ActionButton
                  label={full ? `Comparison full (${MAX_SCENARIOS})` : "Add to comparison"}
                  doneLabel="Added"
                  disabled={full || pendingValue}
                  icon={<Plus className="size-4" aria-hidden />}
                  run={() => {
                    if (full || pendingValue) return false;
                    setScenarios((prev) =>
                      addScenario(prev, {
                        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                        name: inputs.experimentName || activePreset?.name || `Scenario ${prev.length + 1}`,
                        inputs,
                      }),
                    );
                    setCompareOpen(true);
                    return true;
                  }}
                />
              </div>
            </section>

            <section aria-labelledby="money-heading" className="border-2 border-signal bg-surface px-5 pb-1 pt-4 sm:px-7">
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="font-mono text-xs text-signal">01</span>
                <h2 id="money-heading" className="font-display text-3xl uppercase tracking-wide text-signal">
                  The money
                </h2>
                <p className="font-mono text-xs text-muted-foreground sm:ml-auto">
                  Expected over {horizon}, at {withArticle(chance)} chance of winning
                </p>
              </div>
              {pendingValue ? <p className="py-6 text-lg">Add your value per conversion to see the verdict</p> : <dl className="mt-1 grid grid-cols-2 gap-x-8 [&>div:nth-last-child(-n+2)]:border-b-0">
                <Stat
                  label="Expected ROI"
                  value={formatMultiple(analysis.expectedRoiMultiple)}
                  emphasis
                  secondary={`If it wins: ${formatMultiple(analysis.roiMultiple)}`}
                  note={`${formatRoiPercent(analysis.expectedRoiMultiple)} return - expected net divided by cost`}
                />
                <Stat
                  label="Expected net revenue"
                  value={money(analysis.expectedNetRevenue)}
                  emphasis
                  secondary={`If it wins: ${money(analysis.netRevenueOverHorizon)}`}
                  note={`${chance} chance x ${money(analysis.extraRevenueOverHorizon)} gross, minus ${money(inputs.cost)} cost`}
                />
                <Stat
                  label="Expected cost recovery"
                  value={formatMultiple(analysis.expectedCostRecoveryMultiple)}
                  secondary={`If it wins: ${formatMultiple(analysis.costRecoveryMultiple)}`}
                  note={
                    analysis.expectedCostRecoveryMultiple >= 1
                      ? `Chance-weighted revenue covers the cost ${formatMultiple(analysis.expectedCostRecoveryMultiple).replace("x", "")} times over`
                      : "Chance-weighted revenue does not cover the cost"
                  }
                />
                <Stat
                  label="Weekly revenue if it wins"
                  value={money(analysis.extraRevenuePerWeek)}
                  secondary={`Expected: ${money(Math.round((analysis.extraRevenuePerWeek * inputs.chance) / 100))}`}
                  note="Extra per week once the winning variant is live on all traffic"
                />
              </dl>}
            </section>
          </div>

          {/* ---------- Inputs ---------- */}
          <section
            aria-labelledby="inputs-heading"
            className="min-w-0 lg:col-span-5 lg:col-start-1 lg:row-span-2 lg:row-start-2"
          >
            <div className="flex items-baseline justify-between gap-4 border-t-2 border-foreground pt-3">
              <h2 id="inputs-heading" className="font-display text-2xl uppercase tracking-wide">
                Your experiment
              </h2>
              <button
                type="button"
                onClick={() => setInputs((prev) => ({ ...DEFAULT_INPUTS, currency: prev.currency }))}
                className="inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-widest text-muted-foreground hover:text-signal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
              >
                <RotateCcw className="size-3.5" aria-hidden />
                Reset
              </button>
            </div>
            <div className="h-4" />
            {(fromGrowthLeak || inputs.experimentName || inputs.metric) && (
              <div className="mb-6 space-y-4">
                <label className="block text-sm text-muted-foreground">
                  Experiment name
                  <input
                    type="text"
                    maxLength={200}
                    value={inputs.experimentName ?? ""}
                    onChange={(e) => set("experimentName", e.target.value)}
                    className="mt-2 block w-full border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-signal"
                  />
                </label>
                <label className="block text-sm text-muted-foreground">
                  Metric
                  <input
                    type="text"
                    maxLength={200}
                    value={inputs.metric ?? ""}
                    onChange={(e) => set("metric", e.target.value)}
                    className="mt-2 block w-full border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-signal"
                  />
                </label>
              </div>
            )}

            <SliderField
              label="Weekly visitors to the page being tested"
              hint="Everyone who reaches the page in a normal week."
              value={inputs.visitors}
              limit={LIMITS.visitors}
              scale="log"
              valueText={`${formatNumber(inputs.visitors)} visitors per week`}
              onChange={(v) => set("visitors", v)}
            />
            <SliderField
              label="Traffic entered into the experiment"
              hint={`${formatNumber(entering)} of ${formatNumber(inputs.visitors)} weekly visitors enter the test. Less traffic in means a longer run.`}
              value={inputs.allocation}
              limit={LIMITS.allocation}
              step={5}
              suffix="%"
              valueText={formatPercent(inputs.allocation)}
              onChange={(v) => set("allocation", v)}
            />
            <ChoiceRow
              hint={
                inputs.variants > 2
                  ? `Control plus ${inputs.variants - 1} variants, split equally. More arms means slower learning, and no multiple-comparison correction is applied.`
                  : "Control plus one variant, split equally. More arms means slower learning."
              }
            >
              <Segmented
                legend="Number of variants, including control"
                options={VARIANT_COUNTS.map((n) => ({ value: n as number, label: String(n) }))}
                value={inputs.variants}
                onChange={(n) => set("variants", n)}
              />
            </ChoiceRow>
            <SliderField
              label="Baseline conversion rate"
              hint="What the page converts at today."
              value={inputs.baseline}
              limit={LIMITS.baseline}
              step={0.1}
              suffix="%"
              valueText={formatPercent(inputs.baseline)}
              onChange={(v) => set("baseline", v)}
            />
            <SliderField
              label="Expected relative lift"
              hint={`Relative, not points: ${formatPercent(inputs.baseline)} becomes ${lifted}.`}
              value={inputs.lift}
              limit={LIMITS.lift}
              step={0.5}
              suffix="%"
              valueText={formatPercent(inputs.lift)}
              onChange={(v) => set("lift", v)}
            />
            {(fromGrowthLeak || inputs.experimentName || inputs.metric) && (
              <SliderField
                label="Target conversion rate"
                hint="The target becomes the expected relative lift above. Check both before running the test."
                value={inputs.baseline * (1 + inputs.lift / 100)}
                limit={{ min: inputs.baseline * 1.01, max: Math.min(100, inputs.baseline * 2), decimals: 2 }}
                step={0.01}
                suffix="%"
                valueText={lifted}
                onChange={(v) => set("lift", (v / inputs.baseline - 1) * 100)}
              />
            )}
            <SliderField
              label="Chance this test wins"
              hint="Chance the change works and the test detects it. Most tests do not win. Be honest - 10-30% is normal."
              value={inputs.chance}
              limit={LIMITS.chance}
              step={1}
              suffix="%"
              valueText={chance}
              onChange={(v) => set("chance", v)}
            />
            <SliderField
              label="Revenue or LTV per conversion"
              hint={pendingValue ? "Growth Leak did not supply a value. Enter what one extra conversion is worth, not a monthly revenue total." : "What one extra conversion is worth to you."}
              missing={pendingValue}
              value={inputs.value}
              limit={LIMITS.value}
              scale="log"
              prefix={symbol}
              valueText={money(inputs.value)}
              onChange={(v) => set("value", v)}
              aside={
                <Segmented
                  legend="Currency"
                  hideLegend
                  options={CURRENCIES.map((c) => ({ value: c, label: c }))}
                  value={inputs.currency}
                  onChange={(c) => set("currency", c)}
                />
              }
            />
            <SliderField
              label="Experiment cost to build and run"
              hint="Design, build, tooling and the hours nobody counts."
              value={inputs.cost}
              limit={LIMITS.cost}
              scale="log"
              prefix={symbol}
              valueText={money(inputs.cost)}
              onChange={(v) => set("cost", v)}
            />
            <SliderField
              label="Payback horizon"
              hint="How long the win gets to earn its cost back."
              value={inputs.horizon}
              limit={LIMITS.horizon}
              suffix="wks"
              valueText={horizon}
              onChange={(v) => set("horizon", v)}
            />
            <div className="grid grid-cols-2 gap-x-6 border-y border-border py-5">
              <Segmented
                legend="Confidence level"
                options={[
                  { value: 90, label: "90%" },
                  { value: 95, label: "95%" },
                ]}
                value={inputs.confidence}
                onChange={(c) => set("confidence", c)}
              />
              <Segmented
                legend="Power"
                options={POWERS.map((p) => ({ value: p, label: `${p}%` }))}
                value={inputs.power}
                onChange={(p) => set("power", p)}
              />
              <p className="col-span-2 mt-3 text-sm text-muted-foreground">
                Confidence guards against false wins. Power is the chance of spotting a real one - at{" "}
                {inputs.power}% you miss about {100 - inputs.power} in 100.
              </p>
            </div>
          </section>

          {/* ---------- Detail ---------- */}
          <div className="min-w-0 space-y-14 lg:col-span-7 lg:col-start-6 lg:row-start-3">
            {!pendingValue && <section aria-labelledby="lever-heading" className="border border-input px-5 py-5 sm:px-7">
              <h2 id="lever-heading" className="font-mono text-[0.7rem] uppercase tracking-widest text-signal">
                {lever.title}
              </h2>
              <p data-testid="lever-headline" className="mt-3 text-2xl font-semibold leading-snug sm:text-3xl">
                {lever.headline}
              </p>
              <dl className="mt-5 grid gap-x-8 sm:grid-cols-2">
                {lever.items.map((item) => (
                  <div key={item.label} className="min-w-0 border-t border-border py-4">
                    <dt className="font-mono text-[0.7rem] uppercase tracking-widest text-muted-foreground">
                      {item.label}
                    </dt>
                    <dd className="mt-1 break-words font-display text-3xl leading-none tabular-nums sm:text-4xl">
                      {item.value}
                    </dd>
                    <dd className="mt-2 font-mono text-xs leading-relaxed text-muted-foreground">{item.note}</dd>
                  </div>
                ))}
              </dl>
            </section>

            }
            <section aria-labelledby="test-heading">
              <SectionHeading
                id="test-heading"
                index="02"
                title="The test"
                note={`${inputs.confidence}% confidence - ${inputs.power}% power - ${inputs.variants} arms`}
              />
              <dl className="grid grid-cols-2 gap-x-8">
                <Stat
                  label="Sample per variant"
                  value={formatNumber(analysis.samplePerVariant)}
                  note={`Visitors needed in each arm to detect ${formatPercent(inputs.baseline)} to ${lifted}`}
                />
                <Stat
                  label="Total sample"
                  value={formatNumber(analysis.sampleTotal)}
                  note={`${inputs.variants} arms x ${formatNumber(analysis.samplePerVariant)}`}
                />
                <Stat
                  label="Runtime in days"
                  value={formatNumber(analysis.runtimeDays)}
                  emphasis
                  note={
                    analysis.runtimeFloored
                      ? `Sample reached in ${formatDays(analysis.sampleRuntimeDays)} - run ${MIN_RUNTIME_DAYS} days minimum to cover two full weekly cycles (weekday and weekend behaviour).`
                      : `At ${formatNumber(entering)} visitors entering per week`
                  }
                />
                <Stat
                  label="Runtime in weeks"
                  value={formatNumber(analysis.runtimeWeeks, 1)}
                  emphasis
                  note={`Over ${SLOW_RUNTIME_WEEKS} needs a strong payoff - over ${BIGGER_RUNTIME_WEEKS} is slow - over ${KILL_RUNTIME_WEEKS} is dead`}
                />
              </dl>
            </section>

            <CollapsibleSection
                id="lift-heading"
                index="03"
                title="If the lift is real"
                note={`${formatPercent(inputs.lift)} relative lift, winner live on all traffic`}
                open={detailOpen["lift-heading"] ?? false}
                onToggle={() => setDetailOpen((prev) => ({ ...prev, ["lift-heading"]: !prev["lift-heading"] }))}
              >
              {pendingValue ? <p className="py-6">Add your value per conversion to see the verdict</p> : <>
              <dl className="grid grid-cols-2 gap-x-8">
                <Stat
                  label="Extra conversions per week"
                  value={formatNumber(analysis.extraConversionsPerWeek, 1)}
                  note="Visitors x baseline x lift"
                />
                <Stat
                  label="Extra revenue per week"
                  value={money(analysis.extraRevenuePerWeek)}
                  note={`Extra conversions x ${money(inputs.value)}`}
                />
                <Stat
                  label={`Extra conversions over ${horizon}`}
                  value={formatNumber(analysis.extraConversionsOverHorizon, 0)}
                  note="Across the payback horizon"
                />
                <Stat
                  label={`Extra revenue over ${horizon}`}
                  value={money(analysis.extraRevenueOverHorizon)}
                  note={`Gross, before the ${money(inputs.cost)} cost`}
                />
              </dl>
              </>}
            </CollapsibleSection>

            <CollapsibleSection
                id="bar-heading"
                index="04"
                title="The bar to clear"
                note={`Cost ${money(inputs.cost)} - horizon ${horizon}`}
                open={detailOpen["bar-heading"] ?? false}
                onToggle={() => setDetailOpen((prev) => ({ ...prev, ["bar-heading"]: !prev["bar-heading"] }))}
              >
              {pendingValue ? <p className="py-6">Add your value per conversion to see the verdict</p> : <>
              <dl className="grid grid-cols-2 gap-x-8">
                <Stat
                  label="Break-even relative lift"
                  value={formatPercent(analysis.breakEvenLift)}
                  emphasis
                  size="md"
                  note={
                    headroom >= 1
                      ? `At ${withArticle(chance)} chance of winning. You expect ${formatPercent(inputs.lift)} - ${formatMultiple(headroom)} the lift you need`
                      : `At ${withArticle(chance)} chance of winning. You expect ${formatPercent(inputs.lift)} - short of what you need`
                  }
                />
                <Stat
                  label="Maximum justifiable cost"
                  value={money(analysis.levers.maxCost)}
                  size="md"
                  note={`Spend more than this and the expected return over ${horizon} goes negative`}
                />
                <Stat
                  label="Payback once the winner is live"
                  value={formatWeeks(analysis.paybackWeeks)}
                  emphasis
                  size="md"
                  note={
                    analysis.paybackWeeks < 2
                      ? `Of the win needed to cover the cost, if it wins - about ${formatDays(Math.ceil(analysis.paybackWeeks * 7))}`
                      : "Of the win needed to cover the cost, if it wins"
                  }
                />
                <Stat
                  label="Payback from test start"
                  value={formatWeeks(analysis.paybackFromStartWeeks)}
                  emphasis
                  size="md"
                  note={`About ${formatWeeks(Math.ceil(analysis.paybackFromStartWeeks))} from today, including the ${formatWeeks(analysis.runtimeWeeks).replace(/s$/, "")} test, if it wins`}
                />
              </dl>
              </>}
            </CollapsibleSection>

            <CollapsibleSection
                id="sensitivity-heading"
                index="05"
                title="What if the lift is different"
                note="Same traffic, baseline, arms and confidence"
                open={detailOpen["sensitivity-heading"] ?? false}
                onToggle={() => setDetailOpen((prev) => ({ ...prev, ["sensitivity-heading"]: !prev["sensitivity-heading"] }))}
              >
              {pendingValue ? <p className="py-6">Add your value per conversion to see the verdict</p> : <>
              <table className="mt-2 w-full border-collapse text-left">
                <caption className="sr-only">
                  Runtime and extra weekly revenue at 2%, 5%, 10% and 20% relative lift, and at your expected lift
                </caption>
                <thead>
                  <tr className="font-mono text-[0.7rem] uppercase tracking-widest text-muted-foreground">
                    <th scope="col" className="py-3 pr-3 font-normal">Lift</th>
                    <th scope="col" className="py-3 pr-3 font-normal">Runtime</th>
                    <th scope="col" className="py-3 font-normal">Extra revenue per week</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.sensitivity.map((row) => (
                    <tr
                      key={row.lift}
                      data-yours={row.yours}
                      className={`border-t border-border ${row.yours ? "bg-surface" : ""}`}
                    >
                      <th
                        scope="row"
                        className={`w-[24%] border-l-4 py-4 pl-3 pr-3 font-display text-3xl font-normal tabular-nums sm:text-4xl ${
                          row.yours ? "border-signal text-signal" : "border-transparent"
                        }`}
                      >
                        {formatPercent(row.lift)}
                        {row.yours ? (
                          <span className="block pt-1 font-mono text-[0.6rem] uppercase tracking-widest">Your lift</span>
                        ) : null}
                      </th>
                      <td className="w-[30%] py-4 pr-3 align-middle font-mono text-sm tabular-nums sm:text-base">
                        <span
                          className={
                            row.runtimeWeeks > KILL_RUNTIME_WEEKS ? "text-muted-foreground line-through decoration-1" : ""
                          }
                        >
                          {formatWeeks(row.runtimeWeeks)}
                          {row.floored ? " *" : ""}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {row.floored
                            ? `${MIN_RUNTIME_DAYS} days min - sample in ${formatDays(row.sampleDays)}`
                            : formatDays(row.runtimeDays)}
                        </span>
                      </td>
                      <td className="py-4 pr-3 align-middle">
                        <span className="font-mono text-sm tabular-nums sm:text-base">{money(row.weeklyRevenue)}</span>
                        <span
                          aria-hidden
                          className={`mt-2 block h-2 ${row.yours ? "bg-signal" : "bg-muted-foreground/50"}`}
                          style={{ width: `${Math.max(2, (row.weeklyRevenue / maxWeeklyRevenue) * 100).toFixed(2)}%` }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 font-mono text-xs text-muted-foreground">
                Struck-through runtimes are past {KILL_RUNTIME_WEEKS} weeks. Small lifts are cheap to promise and
                expensive to prove.
              </p>
              <p className="mt-2 font-mono text-xs text-muted-foreground">
                * Runtimes are floored at {MIN_RUNTIME_DAYS} days. Where the sample fills sooner, the test still runs
                two full weekly cycles to cover weekday and weekend behaviour.
              </p>
              </>}
            </CollapsibleSection>

            <div>
              <CollapsibleSection
                id="compare-heading"
                index="06"
                title="Compare experiments"
                note={`${scenarios.length} of ${MAX_SCENARIOS} saved - in this browser only`}
                open={compareOpen}
                onToggle={() => setCompareOpen((o) => !o)}
              >
                {ranked.length === 0 ? (
                  <p className="border-b border-border py-5 text-muted-foreground">
                    Nothing saved yet. Set up a scenario, press "Add to comparison", then change the inputs and add
                    the next one. The best use of your budget rises to the top.
                  </p>
                ) : (
                  <>
                    <p className="py-3 font-mono text-xs text-muted-foreground">
                      Ranked by expected net revenue per week of runtime - the most chance-weighted money for
                      the least waiting comes first.
                    </p>
                    <ol>
                      {ranked.map((s) => {
                        const cash = (n: number) => formatMoney(n, s.inputs.currency);
                        return (
                          <li key={s.id} data-testid="scenario" className="border-t border-border py-4">
                            <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
                              <span className="w-8 font-display text-4xl leading-none tabular-nums text-muted-foreground">
                                {s.rank}
                              </span>
                              <input
                                id={`${nameId}-${s.id}`}
                                aria-label={`Name of scenario ranked ${s.rank}`}
                                value={s.name}
                                maxLength={40}
                                onChange={(e) =>
                                  setScenarios((prev) =>
                                    prev.map((p) => (p.id === s.id ? { ...p, name: e.target.value } : p)),
                                  )
                                }
                                className="h-10 w-full min-w-0 border-b border-dashed border-input bg-transparent text-lg font-semibold outline-hidden focus:border-solid focus:border-signal"
                              />
                              <span
                                className={`shrink-0 border-2 px-2 py-1 font-display text-base uppercase leading-none ${VERDICT_CHIP[s.analysis.verdict]}`}
                              >
                                {s.analysis.verdict}
                              </span>
                            </div>
                            <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 pl-11 font-mono text-sm tabular-nums sm:grid-cols-5">
                              {(
                                [
                                  ["Runtime", formatWeeks(s.analysis.runtimeWeeks)],
                                  ["Expected net", cash(s.analysis.expectedNetRevenue)],
                                  ["Expected ROI", formatMultiple(s.analysis.expectedRoiMultiple)],
                                  ["Break-even lift", formatPercent(s.analysis.breakEvenLift)],
                                  ["Expected net per test week", cash(Math.round(s.analysis.impactEfficiency))],
                                ] as const
                              ).map(([label, value]) => (
                                <div key={label} className="min-w-0">
                                  <dt className="text-[0.65rem] uppercase tracking-widest text-muted-foreground">
                                    {label}
                                  </dt>
                                  <dd className="mt-0.5 break-words">{value}</dd>
                                </div>
                              ))}
                            </dl>
                            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 pl-11">
                              <button
                                type="button"
                                onClick={() => {
                                  setInputs(s.inputs);
                                  document.getElementById("verdict")?.scrollIntoView({ block: "start" });
                                }}
                                className="inline-flex h-9 items-center gap-1.5 font-mono text-xs uppercase tracking-widest hover:text-signal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
                              >
                                <Upload className="size-3.5" aria-hidden />
                                Load into calculator
                                <span className="sr-only">: {s.name}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setScenarios((prev) => prev.filter((p) => p.id !== s.id))}
                                className="inline-flex h-9 items-center gap-1.5 font-mono text-xs uppercase tracking-widest text-muted-foreground hover:text-signal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
                              >
                                <Trash2 className="size-3.5" aria-hidden />
                                Remove
                                <span className="sr-only">: {s.name}</span>
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                    <p className="border-t border-border pt-3 font-mono text-xs text-muted-foreground">
                      Saved in this browser only. Nothing is sent anywhere.
                    </p>
                  </>
                )}
              </CollapsibleSection>
            </div>

            <CollapsibleSection
              id="assumptions-heading"
              index="07"
              title="Assumptions"
              note="Honest limitations, plainly stated"
              open={assumptionsOpen}
              onToggle={() => setAssumptionsOpen((o) => !o)}
            >
              <ul className="mt-2 grid gap-x-8 sm:grid-cols-2">
                {assumptions(inputs).map(([title, body]) => (
                  <li key={title} className="border-b border-border py-4">
                    <p className="font-semibold">{title}</p>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                Sample size uses a two-proportion z-test. An expected lift above {MAX_REALISTIC_LIFT}% is treated as
                unrealistic. This is a planning tool - it tells you whether to start, not what you will find.
              </p>
            </CollapsibleSection>
          </div>
        </main>

        <footer className="border-t border-border pb-[calc(8rem+env(safe-area-inset-bottom))] pt-8 text-sm text-muted-foreground sm:pb-24">
          <p>
            <a
              href="https://robspitz.com"
              target="_blank"
              rel="noopener"
              className="font-semibold text-foreground underline decoration-signal decoration-2 underline-offset-4 hover:text-signal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
            >
              Built by Rob Spitz | Rob Spitz Labs
            </a>
          </p>
          <p className="mt-3 max-w-xl">Should you run that test? Do the maths before the sprint.</p>
          <nav aria-label="Rob Spitz Labs tools" className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs">
            <a href="https://growthleak.robspitz.com" className="py-2 underline underline-offset-4 hover:text-signal focus-visible:outline-signal">Growth Leak</a>
            <a href="https://launch.robspitz.com" className="py-2 underline underline-offset-4 hover:text-signal focus-visible:outline-signal">Launch Countdown</a>
          </nav>
          <p className="mt-2 font-mono text-xs">No accounts. Calculations run in your browser. Saved comparisons stay on this device.</p>
        </footer>
      </div>
    </div>
  );
}
