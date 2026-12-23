import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ClipboardList, Link2, RotateCcw } from "lucide-react";
import {
  KILL_RUNTIME_WEEKS,
  MAX_REALISTIC_LIFT,
  POWER,
  SLOW_RUNTIME_WEEKS,
  analyse,
  type Verdict,
} from "@/lib/experiment-stats";
import {
  CURRENCIES,
  CURRENCY_SYMBOL,
  DEFAULT_INPUTS,
  LIMITS,
  PRESETS,
  buildSummary,
  formatDays,
  formatMoney,
  formatNumber,
  formatPercent,
  formatWeeks,
  toQueryString,
  verdictSentence,
  type PlannerInputs,
} from "@/lib/planner";
import { Segmented, SliderField } from "./fields";

const VERDICT_KEY: Record<Verdict, "run" | "bigger" | "kill"> = {
  "RUN IT": "run",
  "GO BIGGER": "bigger",
  "KILL IT": "kill",
};

const ASSUMPTIONS = [
  ["50/50 split", "All weekly traffic enters the test, half to each of two variants. More variants or a partial rollout means a longer run."],
  ["Two-sided test", "It checks for a change in either direction, so a variant that hurts conversion gets caught too."],
  ["80% power", "Even if the lift is real, 1 test in 5 will miss it."],
  ["No peeking correction", "The sample size only holds if you wait for the full sample. Stopping early on a good day inflates false wins."],
  ["Stable traffic and conversion", "No seasonality, campaigns or novelty effects are modelled. Real weeks are lumpier."],
  ["Constant revenue per conversion", "Every extra conversion is assumed to be worth the same as today's average."],
] as const;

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

function shareLink(inputs: PlannerInputs): string {
  return `${window.location.origin}${window.location.pathname}?${toQueryString(inputs)}`;
}

function CopyButton({ label, icon, getText }: { label: string; icon: ReactNode; getText: () => string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  return (
    <button
      type="button"
      onClick={async () => {
        if (!(await copyText(getText()))) return;
        setCopied(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 2000);
      }}
      className="inline-flex h-11 items-center gap-2 border border-input px-4 font-mono text-xs uppercase tracking-widest transition-colors hover:border-signal hover:text-signal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
    >
      {copied ? <Check className="size-4 text-signal" aria-hidden /> : icon}
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </button>
  );
}

function SectionHeading({ index, title, note }: { index: string; title: string; note?: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t-2 border-foreground pt-3">
      <span className="font-mono text-xs text-signal">{index}</span>
      <h2 className="font-display text-2xl uppercase tracking-wide">{title}</h2>
      {note ? <p className="font-mono text-xs text-muted-foreground sm:ml-auto">{note}</p> : null}
    </div>
  );
}

function Stat({ label, value, note, emphasis }: { label: string; value: string; note: string; emphasis?: boolean }) {
  return (
    <div className="min-w-0 border-b border-border py-5">
      <dt className="font-mono text-[0.7rem] uppercase tracking-widest text-muted-foreground">{label}</dt>
      <dd
        className={`mt-1 break-words font-display text-[2.6rem] leading-none tabular-nums sm:text-6xl ${emphasis ? "text-signal" : ""}`}
      >
        {value}
      </dd>
      <dd className="mt-2 font-mono text-xs leading-relaxed text-muted-foreground">{note}</dd>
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
  const analysis = useMemo(() => analyse(inputs), [inputs]);
  const money = (n: number) => formatMoney(n, inputs.currency);
  const symbol = CURRENCY_SYMBOL[inputs.currency];
  const sentence = verdictSentence(inputs, analysis);
  const verdictKey = VERDICT_KEY[analysis.verdict];

  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const t = setTimeout(() => onInputsChange(inputs), 250);
    return () => clearTimeout(t);
  }, [inputs, onInputsChange]);

  const set = <K extends keyof PlannerInputs>(key: K, value: PlannerInputs[K]) =>
    setInputs((prev) => ({ ...prev, [key]: value }));

  const activePreset = PRESETS.find((p) =>
    (Object.keys(p.inputs) as (keyof typeof p.inputs)[]).every((k) => p.inputs[k] === inputs[k]),
  );
  const maxWeeklyRevenue = Math.max(...analysis.sensitivity.map((r) => r.weeklyRevenue));
  const headroom = inputs.lift / analysis.breakEvenLift;

  return (
    <div
      data-verdict={verdictKey}
      className="min-h-screen bg-background pb-24 text-foreground lg:pb-0"
      style={{
        backgroundImage:
          "radial-gradient(70rem 34rem at 85% -12rem, color-mix(in oklab, var(--signal) 13%, transparent), transparent 70%)",
      }}
    >
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <header className="pt-6 sm:pt-8">
          <div className="flex items-center justify-between gap-4 border-b border-border pb-4 font-mono text-[0.7rem] uppercase tracking-widest text-muted-foreground">
            <span>Growth Experiment ROI Planner</span>
            <span className="text-right">Free - no signup - runs in your browser</span>
          </div>
          <h1 className="mt-8 font-display text-[clamp(4.5rem,17vw,13rem)] uppercase leading-[0.85] tracking-tight sm:mt-12">
            Worth It<span className="text-signal">?</span>
          </h1>
          <p className="mt-6 max-w-2xl text-xl leading-snug text-muted-foreground sm:text-2xl">
            Should you run this experiment - or kill it before it eats your budget?
          </p>
        </header>

        <main className="mt-12 grid gap-x-14 gap-y-12 pb-20 lg:mt-16 lg:grid-cols-12">
          {/* ---------- Inputs ---------- */}
          <section aria-labelledby="inputs-heading" className="lg:col-span-5">
            <div className="lg:sticky lg:top-6">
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

              <div role="group" aria-label="Presets" className="mt-4 flex flex-wrap gap-2 pb-5">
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

              <SliderField
                label="Weekly visitors to the page being tested"
                hint="Only people who actually see the change."
                value={inputs.visitors}
                limit={LIMITS.visitors}
                scale="log"
                valueText={`${formatNumber(inputs.visitors)} visitors per week`}
                onChange={(v) => set("visitors", v)}
              />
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
                hint={`Relative, not points: ${formatPercent(inputs.baseline)} becomes ${formatPercent(inputs.baseline * (1 + inputs.lift / 100))}.`}
                value={inputs.lift}
                limit={LIMITS.lift}
                step={0.5}
                suffix="%"
                valueText={formatPercent(inputs.lift)}
                onChange={(v) => set("lift", v)}
              />
              <SliderField
                label="Revenue or LTV per conversion"
                hint="What one extra conversion is worth to you."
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
                valueText={formatWeeks(inputs.horizon)}
                onChange={(v) => set("horizon", v)}
              />
              <div className="flex flex-wrap items-end justify-between gap-4 border-y border-border py-5">
                <Segmented
                  legend="Confidence level"
                  options={[
                    { value: 90, label: "90%" },
                    { value: 95, label: "95%" },
                  ]}
                  value={inputs.confidence}
                  onChange={(c) => set("confidence", c)}
                />
                <p className="font-mono text-xs text-muted-foreground">
                  Power fixed at {POWER * 100}% <span className="text-signal">(assumption)</span>
                </p>
              </div>
            </div>
          </section>

          {/* ---------- Outputs ---------- */}
          <div className="@container space-y-14 lg:col-span-7">
            <section id="verdict" aria-labelledby="verdict-heading" className="scroll-mt-6">
              <h2 id="verdict-heading" className="font-mono text-[0.7rem] uppercase tracking-widest text-muted-foreground">
                The verdict
              </h2>
              <div role="status" aria-live="polite" aria-atomic="true">
                <div className="mt-5 flex justify-start pl-1">
                  <p
                    key={analysis.verdict}
                    data-testid="verdict"
                    className="-rotate-2 whitespace-nowrap border-[5px] border-signal px-[0.22em] pb-[0.06em] pt-[0.1em] font-display text-[clamp(3rem,18cqw,9.5rem)] uppercase leading-none text-signal outline-2 outline-offset-[5px] outline-signal motion-safe:animate-stamp"
                  >
                    {analysis.verdict}
                  </p>
                </div>
                <p className="mt-9 max-w-2xl text-xl leading-snug sm:text-2xl">{sentence}</p>
              </div>
              <div className="mt-7 flex flex-wrap gap-3">
                <CopyButton
                  label="Copy link"
                  icon={<Link2 className="size-4" aria-hidden />}
                  getText={() => shareLink(inputs)}
                />
                <CopyButton
                  label="Copy summary"
                  icon={<ClipboardList className="size-4" aria-hidden />}
                  getText={() => buildSummary(inputs, analysis, shareLink(inputs))}
                />
              </div>
            </section>

            <section aria-labelledby="test-heading">
              <div id="test-heading">
                <SectionHeading
                  index="01"
                  title="The test"
                  note={`${inputs.confidence}% confidence - ${POWER * 100}% power - 50/50 split`}
                />
              </div>
              <dl className="grid grid-cols-2 gap-x-8">
                <Stat
                  label="Sample per variant"
                  value={formatNumber(analysis.samplePerVariant)}
                  note={`Visitors needed in each arm to detect ${formatPercent(inputs.baseline)} to ${formatPercent(inputs.baseline * (1 + inputs.lift / 100))}`}
                />
                <Stat
                  label="Total sample"
                  value={formatNumber(analysis.sampleTotal)}
                  note="Control plus one variant"
                />
                <Stat
                  label="Runtime in days"
                  value={formatNumber(analysis.runtimeDays)}
                  emphasis
                  note={`At ${formatNumber(inputs.visitors)} visitors per week`}
                />
                <Stat
                  label="Runtime in weeks"
                  value={formatNumber(analysis.runtimeWeeks, 1)}
                  emphasis
                  note={`Over ${SLOW_RUNTIME_WEEKS} is slow - over ${KILL_RUNTIME_WEEKS} is dead`}
                />
              </dl>
            </section>

            <section aria-labelledby="lift-heading">
              <div id="lift-heading">
                <SectionHeading index="02" title="If the lift is real" note={`${formatPercent(inputs.lift)} relative lift, shipped to all traffic`} />
              </div>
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
                  label={`Extra conversions over ${formatWeeks(inputs.horizon)}`}
                  value={formatNumber(analysis.extraConversionsOverHorizon, 0)}
                  note="Across the payback horizon"
                />
                <Stat
                  label={`Extra revenue over ${formatWeeks(inputs.horizon)}`}
                  value={money(analysis.extraRevenueOverHorizon)}
                  note={`Against a cost of ${money(inputs.cost)}`}
                />
              </dl>
            </section>

            <section aria-labelledby="bar-heading">
              <div id="bar-heading">
                <SectionHeading index="03" title="The bar to clear" note={`Cost ${money(inputs.cost)} - horizon ${formatWeeks(inputs.horizon)}`} />
              </div>
              <dl className="grid grid-cols-2 gap-x-8">
                <Stat
                  label="Break-even relative lift"
                  value={formatPercent(analysis.breakEvenLift)}
                  emphasis
                  note={
                    headroom >= 1
                      ? `You expect ${formatPercent(inputs.lift)} - ${formatNumber(headroom, 1)}x the lift you need`
                      : `You expect ${formatPercent(inputs.lift)} - short of what you need`
                  }
                />
                <Stat
                  label="Payback time"
                  value={formatWeeks(analysis.paybackWeeks)}
                  emphasis
                  note={
                    analysis.paybackWeeks < 2
                      ? `Of the win needed to cover the cost - about ${formatDays(Math.ceil(analysis.paybackWeeks * 7))}`
                      : "Of the win needed to cover the cost"
                  }
                />
              </dl>
            </section>

            <section aria-labelledby="sensitivity-heading">
              <div id="sensitivity-heading">
                <SectionHeading index="04" title="What if the lift is different" note="Same traffic, baseline and confidence" />
              </div>
              <table className="mt-2 w-full border-collapse text-left">
                <caption className="sr-only">Runtime and extra weekly revenue at 2%, 5%, 10% and 20% relative lift</caption>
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
                      data-closest={row.closest}
                      className={`border-t border-border ${row.closest ? "bg-surface" : ""}`}
                    >
                      <th
                        scope="row"
                        className={`w-[22%] border-l-4 py-4 pl-3 pr-3 font-display text-3xl font-normal tabular-nums sm:text-4xl ${
                          row.closest ? "border-signal text-signal" : "border-transparent"
                        }`}
                      >
                        {row.lift}%
                        {row.closest ? (
                          <span className="block pt-1 font-mono text-[0.6rem] uppercase tracking-widest">
                            Closest to yours
                          </span>
                        ) : null}
                      </th>
                      <td className="w-[30%] py-4 pr-3 align-middle font-mono text-sm tabular-nums sm:text-base">
                        <span className={row.runtimeWeeks > KILL_RUNTIME_WEEKS ? "text-muted-foreground line-through decoration-1" : ""}>
                          {formatWeeks(row.runtimeWeeks)}
                        </span>
                        <span className="block text-xs text-muted-foreground">{formatDays(row.runtimeDays)}</span>
                      </td>
                      <td className="py-4 pr-3 align-middle">
                        <span className="font-mono text-sm tabular-nums sm:text-base">{money(row.weeklyRevenue)}</span>
                        <span
                          aria-hidden
                          className={`mt-2 block h-2 ${row.closest ? "bg-signal" : "bg-muted-foreground/50"}`}
                          style={{ width: `${Math.max(2, (row.weeklyRevenue / maxWeeklyRevenue) * 100)}%` }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 font-mono text-xs text-muted-foreground">
                Struck-through runtimes are past {KILL_RUNTIME_WEEKS} weeks. Small lifts are cheap to promise and expensive to prove.
              </p>
            </section>

            <section aria-labelledby="assumptions-heading">
              <div id="assumptions-heading">
                <SectionHeading index="05" title="Assumptions" note="Honest limitations, plainly stated" />
              </div>
              <ul className="mt-2 grid gap-x-8 sm:grid-cols-2">
                {ASSUMPTIONS.map(([title, body]) => (
                  <li key={title} className="border-b border-border py-4">
                    <p className="font-semibold">{title}</p>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                Sample size uses a two-proportion z-test. An expected lift above {MAX_REALISTIC_LIFT}% is
                treated as unrealistic. This is a planning tool - it tells you whether to start, not what you
                will find.
              </p>
            </section>
          </div>
        </main>

        <footer className="border-t border-border py-8 text-sm text-muted-foreground">
          <p>
            Built by{" "}
            <a
              href="https://robspitz.com"
              target="_blank"
              rel="noopener"
              className="font-semibold text-foreground underline decoration-signal decoration-2 underline-offset-4 hover:text-signal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
            >
              Rob Spitz
            </a>{" "}
            - growth and marketing leader specialising in product launches and go-to-market.
          </p>
          <p className="mt-2 font-mono text-xs">No tracking. No accounts. Nothing leaves your browser.</p>
        </footer>
      </div>

      {/* Phone: keep the verdict in view while adjusting inputs */}
      <a
        href="#verdict"
        aria-hidden
        tabIndex={-1}
        className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-4 border-t-2 border-signal bg-background/95 px-5 py-3 backdrop-blur-sm lg:hidden"
      >
        <span className="font-display text-3xl uppercase leading-none text-signal">{analysis.verdict}</span>
        <span className="text-right font-mono text-xs leading-tight text-muted-foreground">
          {formatDays(analysis.runtimeDays)} to run
          <span className="block">break-even {formatPercent(analysis.breakEvenLift)}</span>
        </span>
      </a>
    </div>
  );
}
