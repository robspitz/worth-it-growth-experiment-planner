import { useId, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { clampTo, formatNumber, type Limit } from "@/lib/planner";

const MANTISSAS = [
  1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 2, 2.2, 2.5, 2.8, 3, 3.5, 4, 4.5, 5, 5.5, 6, 7, 8, 9,
];

/** Round-number stops on a log scale, so a wide range stays usable on one slider. */
function logStops(min: number, max: number): number[] {
  const stops: number[] = [];
  for (let exp = Math.floor(Math.log10(min)); exp <= Math.ceil(Math.log10(max)); exp++) {
    for (const m of MANTISSAS) {
      const v = Number((m * 10 ** exp).toPrecision(3));
      if (v >= min && v <= max) stops.push(v);
    }
  }
  if (stops[stops.length - 1] !== max) stops.push(max);
  return stops;
}

function nearestIndex(stops: number[], value: number): number {
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  stops.forEach((stop, i) => {
    const distance = Math.abs(Math.log(stop) - Math.log(value));
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  });
  return best;
}

interface SliderFieldProps {
  label: string;
  hint: string;
  value: number;
  limit: Limit;
  onChange: (value: number) => void;
  /** Slider step for linear scales */
  step?: number;
  scale?: "linear" | "log";
  prefix?: string;
  suffix?: string;
  valueText: string;
  /** Extra control shown next to the label, e.g. the currency selector */
  aside?: ReactNode;
  missing?: boolean;
}

export function SliderField({
  label,
  hint,
  value,
  limit,
  onChange,
  step = 1,
  scale = "linear",
  prefix,
  suffix,
  valueText,
  aside,
  missing = false,
}: SliderFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const stops = useMemo(() => (scale === "log" ? logStops(limit.min, limit.max) : []), [scale, limit]);

  const commit = (n: number) => onChange(clampTo(limit, n));

  const isLog = scale === "log";
  const sliderMin = isLog ? 0 : limit.min;
  const sliderMax = isLog ? stops.length - 1 : limit.max;
  const sliderValue = isLog ? nearestIndex(stops, value) : value;
  const fill = ((sliderValue - sliderMin) / (sliderMax - sliderMin)) * 100;
  const nudge = isLog ? Math.max(1, 10 ** (Math.floor(Math.log10(value)) - 1)) : step;

  return (
    <div className="border-t border-border py-5">
      <div className="flex items-start justify-between gap-3">
        <label htmlFor={id} className="min-w-0 text-[0.95rem] font-semibold leading-snug">
          {label}
        </label>
        {aside}
      </div>
      <div className="mt-3 flex items-center gap-4" style={{ "--fill": `${fill.toFixed(2)}%` } as CSSProperties}>
        <input
          type="range"
          className="range min-w-0 flex-1"
          aria-label={`${label} slider`}
          aria-valuetext={valueText}
          min={sliderMin}
          max={sliderMax}
          step={isLog ? 1 : step}
          value={sliderValue}
          onChange={(e) => {
            const n = Number(e.target.value);
            commit(isLog ? (stops[n] ?? value) : n);
          }}
        />
        <div className="flex h-11 w-32 shrink-0 items-center gap-1 border border-input bg-background px-3 font-mono text-base tabular-nums focus-within:border-signal focus-within:ring-1 focus-within:ring-signal">
          {prefix ? <span className="text-muted-foreground">{prefix}</span> : null}
          <input
            id={id}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            aria-describedby={`${id}-hint`}
            className="w-full min-w-0 bg-transparent text-right outline-hidden"
            placeholder={missing ? "Add value" : undefined}
            value={draft ?? (missing ? "" : formatNumber(value, limit.decimals))}
            onFocus={(e) => {
              setDraft(missing ? "" : String(value));
              e.target.select();
            }}
            onChange={(e) => {
              const raw = e.target.value;
              setDraft(raw);
              const thousands = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw.trim());
              const n = Number(thousands ? raw.replace(/,/g, "") : raw.replace(",", "."));
              if (raw.trim() !== "" && Number.isFinite(n)) commit(n);
            }}
            onBlur={() => setDraft(null)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                const next = clampTo(limit, value + (e.key === "ArrowUp" ? nudge : -nudge));
                onChange(next);
                setDraft(String(next));
              }
            }}
          />
          {suffix ? <span className="text-muted-foreground">{suffix}</span> : null}
        </div>
      </div>
      <p id={`${id}-hint`} className="mt-2 text-sm text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}

interface SegmentedProps<T extends string | number> {
  legend: string;
  hideLegend?: boolean;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

export function Segmented<T extends string | number>({
  legend,
  hideLegend,
  options,
  value,
  onChange,
}: SegmentedProps<T>) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className={hideLegend ? "sr-only" : "mb-3 text-[0.95rem] font-semibold"}>{legend}</legend>
      <div className="inline-flex border border-input">
        {options.map((option) => (
          <label key={option.value} className="relative cursor-pointer">
            <input
              type="radio"
              name={name}
              className="peer sr-only"
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span className="block px-3 py-1.5 font-mono text-xs tracking-wide text-muted-foreground transition-colors peer-checked:bg-signal peer-checked:text-signal-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-signal hover:text-foreground peer-checked:hover:text-signal-foreground">
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
