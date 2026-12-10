import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { CriterionScore, Passage, TaskSpec } from "../../lib/types";

/** Shared HUD primitives: glass cards, mono labels, animated score ring. */

export function Label({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`label ${className}`}>{children}</div>;
}

export function SectionHead({ kicker, title, right }: { kicker?: string; title: string; right?: ReactNode }) {
  return (
    <div className="mb-4">
      <div className="flex items-end justify-between gap-4">
        <div>
          {kicker ? <Label>{kicker}</Label> : null}
          <h2 className="m-0 text-[1.3rem]">{title}</h2>
        </div>
        {right}
      </div>
      <div className="divider-rule mt-2.5" />
    </div>
  );
}

export function Card({ children, className = "", hover = false }: { children: ReactNode; className?: string; hover?: boolean }) {
  return <div className={`card p-4 ${hover ? "card-hover" : ""} ${className}`}>{children}</div>;
}

export function Stat({ label, value, hint, accent }: { label: string; value: ReactNode; hint?: string; accent?: boolean }) {
  return (
    <div>
      <Label>{label}</Label>
      <div className={`tnum font-mono text-[1.45rem] leading-none mt-1.5 ${accent ? "text-vermilion" : ""}`}>{value}</div>
      {hint ? <div className="text-[11px] text-ink-faint mt-1.5">{hint}</div> : null}
    </div>
  );
}

export function Meter({
  value,
  max = 10,
  tone = "auto",
  height = 6,
}: {
  value: number;
  max?: number;
  tone?: "auto" | "accent" | "ok" | "bad";
  height?: number;
}) {
  const pct = Math.max(0, Math.min(1, value / max)) * 100;
  const resolved =
    tone === "accent"
      ? "linear-gradient(90deg, color-mix(in oklab, var(--accent) 70%, #fff 0%), var(--accent))"
      : tone === "ok"
        ? "linear-gradient(90deg, color-mix(in oklab, var(--ok) 70%, #000 10%), var(--ok))"
        : tone === "bad"
          ? "linear-gradient(90deg, var(--bad), color-mix(in oklab, var(--bad) 70%, #000))"
          : pct >= 75
            ? "linear-gradient(90deg, color-mix(in oklab, var(--ok) 65%, transparent), var(--ok))"
            : pct >= 50
              ? "linear-gradient(90deg, color-mix(in oklab, var(--accent) 55%, transparent), var(--accent))"
              : "linear-gradient(90deg, var(--bad), color-mix(in oklab, var(--bad) 60%, var(--warn)))";
  return (
    <div className="w-full overflow-hidden rounded-full" style={{ height, background: "var(--surface-3)" }}>
      <div
        className="h-full rounded-full transition-[width] duration-700 ease-out"
        style={{ width: `${pct}%`, background: resolved }}
      />
    </div>
  );
}

export function Stamp({ children, tone = "ink" }: { children: ReactNode; tone?: "ink" | "vermilion" | "olive" | "amber" }) {
  const cls = tone === "vermilion" ? "pill-accent" : tone === "olive" ? "pill-ok" : tone === "amber" ? "pill-warn" : "";
  return <span className={`pill ${cls}`}>{children}</span>;
}

export function Provenance({ passage }: { passage?: Passage }) {
  if (!passage) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="text-[12px] text-ink-soft">
        {passage.work} · {passage.author}
        {passage.year ? ` · ${passage.year}` : ""}
      </span>
      {passage.verbatim ? <Stamp tone="olive">quotation</Stamp> : <Stamp tone="amber">our summary</Stamp>}
    </span>
  );
}

/** Six levels, inked as you clear them — the set as a level select. */
export function SetStrip({
  tasks,
  done,
  current,
  onSelect,
}: {
  tasks: TaskSpec[];
  done: Set<string>;
  current: number;
  onSelect?: (index: number) => void;
}) {
  return (
    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5" aria-label="Set progress">
      {tasks.map((task, i) => {
        const isDone = done.has(task.id);
        const isCurrent = i === current;
        return (
          <button
            key={task.id}
            type="button"
            onClick={onSelect ? () => onSelect(i) : undefined}
            title={`${task.skillFocus} — ${task.kind}`}
            className={[
              "relative w-full rounded-lg border px-2 py-1.5 flex items-center gap-2 text-left transition-colors",
              isDone
                ? "border-transparent bg-[linear-gradient(180deg,color-mix(in_oklab,var(--accent)_26%,transparent),color-mix(in_oklab,var(--accent)_12%,transparent))]"
                : "border-rule bg-paper-sunk",
              isCurrent ? "ring-1 ring-vermilion" : "",
            ].join(" ")}
          >
            <span
              className={`grid h-5 w-5 shrink-0 place-items-center rounded-md font-mono text-[10px] ${
                isDone ? "bg-vermilion text-white" : isCurrent ? "bg-paper text-ink" : "bg-paper text-ink-faint"
              }`}
            >
              {isDone ? "✓" : i + 1}
            </span>
            <span className="min-w-0">
              <span className={`block truncate text-[11px] font-medium ${isDone || isCurrent ? "text-ink" : "text-ink-faint"}`}>
                {task.kind}
              </span>
              <span className="block font-mono text-[9px] uppercase tracking-wider text-ink-faint">
                {"◆".repeat(Math.min(task.difficulty, 4))}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function DifficultyPips({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" title={`Difficulty ${value}/6`}>
      {Array.from({ length: 6 }, (_, i) => (
        <span
          key={i}
          className="h-1.5 w-1.5 rotate-45 rounded-[1px]"
          style={{ background: i < value ? "var(--accent)" : "var(--line-2)" }}
        />
      ))}
    </span>
  );
}

/** total 0-100 → grade letter + rough 0-15 points equivalence. */
export function gradeOf(total: number): { letter: string; points: number; tone: "ok" | "accent" | "warn" | "bad" } {
  const points = Math.max(0, Math.min(15, Math.round((total / 100) * 15)));
  if (total >= 90) return { letter: "S", points, tone: "ok" };
  if (total >= 80) return { letter: "A", points, tone: "ok" };
  if (total >= 70) return { letter: "B", points, tone: "accent" };
  if (total >= 60) return { letter: "C", points, tone: "accent" };
  if (total >= 50) return { letter: "D", points, tone: "warn" };
  if (total >= 40) return { letter: "E", points, tone: "warn" };
  return { letter: "F", points, tone: "bad" };
}

const toneVar = (tone: "ok" | "accent" | "warn" | "bad"): string =>
  tone === "ok" ? "var(--ok)" : tone === "accent" ? "var(--accent)" : tone === "warn" ? "var(--warn)" : "var(--bad)";

function useCountUp(value: number, duration = 700): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  const raf = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setShown(value);
      from.current = value;
      return;
    }
    const start = performance.now();
    const initial = from.current;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(initial + (value - initial) * eased);
      if (t < 1) raf.current = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
      from.current = value;
    };
  }, [value, duration]);

  return shown;
}

export function ScoreDial({
  total,
  size = 132,
  caption = "of 100",
  showGrade = true,
}: {
  total: number;
  size?: number;
  caption?: string;
  showGrade?: boolean;
}) {
  const animated = useCountUp(total);
  const grade = gradeOf(total);
  const stroke = Math.max(6, Math.round(size * 0.055));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0, Math.min(100, animated)) / 100;
  const colour = toneVar(grade.tone);

  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={colour}
          strokeWidth={stroke}
          strokeDasharray={`${circumference * pct} ${circumference}`}
          strokeLinecap="round"
          style={{ filter: `drop-shadow(0 0 6px color-mix(in oklab, ${colour} 55%, transparent))` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="tnum font-mono leading-none" style={{ fontSize: size * 0.235 }}>
          {animated.toFixed(1)}
        </div>
        {size < 96 ? (
          <div className="mt-0.5 font-mono uppercase tracking-[0.14em]" style={{ fontSize: 9, color: colour }}>
            {grade.letter}
          </div>
        ) : showGrade ? (
          <div className="mt-1 font-mono text-[10px] uppercase tracking-[0.16em]" style={{ color: colour }}>
            {grade.letter} · {caption}
          </div>
        ) : (
          <div className="label mt-1">{caption}</div>
        )}
      </div>
    </div>
  );
}

export function CriterionBars({ criteria, compact = false }: { criteria: CriterionScore[]; compact?: boolean }) {
  return (
    <div className={compact ? "space-y-2" : "space-y-3"}>
      {criteria.map((c) => (
        <div key={c.criterionId}>
          <div className="flex items-baseline justify-between gap-3">
            <span className={`${compact ? "text-[12.5px]" : "text-sm"}`}>{c.label}</span>
            <span className="tnum font-mono text-[11px] text-ink-soft">
              {c.score.toFixed(1)}
              <span className="text-ink-faint">/10</span>
              {!compact && c.source === "merged" ? <span className="ml-2 text-vermilion">model</span> : null}
            </span>
          </div>
          <div className="mt-1.5">
            <Meter value={c.score} height={compact ? 5 : 6} />
          </div>
          {!compact && c.rationale ? <div className="text-[11.5px] text-ink-faint mt-1.5 leading-snug">{c.rationale}</div> : null}
        </div>
      ))}
    </div>
  );
}

export function XpBar({ xp, rankXp, nextXp, nextName }: { xp: number; rankXp: number; nextXp?: number; nextName?: string }) {
  const span = nextXp ? nextXp - rankXp : 1;
  const pct = nextXp ? Math.max(0, Math.min(100, ((xp - rankXp) / span) * 100)) : 100;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="font-mono text-[11px] tnum text-ink-soft">{xp} XP</span>
        <span className="font-mono text-[10px] text-ink-faint">
          {nextXp && nextName ? `${nextXp - xp} to ${nextName}` : "max rank"}
        </span>
      </div>
      <div className="mt-1.5">
        <div className="w-full overflow-hidden rounded-full" style={{ height: 8, background: "var(--surface-3)" }}>
          <div
            className="h-full rounded-full transition-[width] duration-700"
            style={{ width: `${pct}%`, background: "linear-gradient(90deg, var(--accent), var(--accent-2))" }}
          />
        </div>
      </div>
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card p-8 text-center">
      <div className="text-[1.15rem] font-semibold">{title}</div>
      {children ? <div className="text-sm text-ink-soft mt-2 max-w-prose mx-auto">{children}</div> : null}
    </div>
  );
}