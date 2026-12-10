import { useEffect, useMemo, useState } from "react";
import { WORK_META, loadWorks, totalSentences } from "../../content";
import { buildSet, randomSeed } from "../../lib/tasks/buildSet";
import type { GradeReport, SetFocus, SetRecord } from "../../lib/types";
import { THEME_LABELS } from "../../lib/types";
import { BADGES } from "../../lib/game/xp";
import { listSets, reportsForSet, saveSet } from "../../lib/db/db";
import { useSettings } from "../../lib/settings/store";
import { useUi } from "../store";
import { useGame, usePassages, useWarmNlp } from "../hooks";
import { Card, Label, ScoreDial, SectionHead, Stamp, XpBar, gradeOf } from "../components/Primitives";

const FOCUS: { id: SetFocus; label: string; hint: string }[] = [
  { id: "mixed", label: "Mixed", hint: "sentence → discourse" },
  { id: "sentence", label: "Sentences", hint: "combine, vary, recast" },
  { id: "summary", label: "Summary", hint: "condense, outline" },
  { id: "argument", label: "Argument", hint: "thesis, comment" },
];

const THEMES = ["shakespeare", "dystopia", "postcolonial", "american-dream", "globalisation", "media-ai", "identity", "power", "language"];

export default function Home() {
  const { settings, update } = useSettings();
  const { openSet, setScreen } = useUi();
  const { game, reports, refresh } = useGame();
  const { own } = usePassages();
  useWarmNlp(settings.useWorker);

  const [focus, setFocus] = useState<SetFocus>("mixed");
  const [seed, setSeed] = useState<number>(() => randomSeed());
  const [recent, setRecent] = useState<{ set: SetRecord; reports: GradeReport[] }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workQuery, setWorkQuery] = useState("");
  const [showWorks, setShowWorks] = useState(false);

  useEffect(() => {
    let alive = true;
    listSets(6)
      .then(async (sets) => {
        const rows = await Promise.all(sets.map(async (s) => ({ set: s, reports: await reportsForSet(s.id) })));
        if (alive) setRecent(rows);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [game.xp]);

  const themeCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const w of WORK_META) for (const t of w.themes) counts.set(t, (counts.get(t) ?? 0) + w.sentenceCount);
    return counts;
  }, []);

  const pinned = settings.workIds ?? [];
  const works = useMemo(() => {
    const q = workQuery.trim().toLowerCase();
    const rows = [...WORK_META, ...own.map((p) => ({
      id: p.id, work: p.work, author: p.author, year: p.year, medium: p.medium,
      themes: p.themes, difficulty: p.difficulty, verbatim: p.verbatim, sourceUrl: p.sourceUrl,
      sentenceCount: p.sentences.length, sample: p.sentences.slice(0, 2),
    }))];
    return q ? rows.filter((w) => `${w.work} ${w.author}`.toLowerCase().includes(q)) : rows;
  }, [workQuery, own]);

  const best = reports.length ? Math.max(...reports.map((r) => r.total)) : 0;
  const earned = new Set(game.badges.map((b) => b.id));

  function toggleWork(id: string) {
    update({ workIds: pinned.includes(id) ? pinned.filter((x) => x !== id) : [...pinned, id] });
  }

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const all = await loadWorks();
      const record = buildSet({
        seed,
        works: [...all, ...own],
        length: settings.setLength,
        focus,
        themes: settings.themes,
        workIds: pinned,
      });
      if (record.tasks.length === 0) {
        setError("No works matched. Clear a pinned work or a theme filter.");
        return;
      }
      await saveSet(record);
      refresh();
      openSet(record);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
        <Card className="relative overflow-hidden">
          <div className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[radial-gradient(circle,var(--accent-soft),transparent_70%)]" />
          <Label>Your next set</Label>
          <h1 className="mt-2 text-[1.9rem] leading-[1.1] max-w-[28ch]">
            Six transformations<br />
            <span className="text-ink-soft">against real texts.</span>
          </h1>
          <p className="mt-3 text-[13px] text-ink-soft max-w-[52ch]">
            {WORK_META.length} works, {totalSentences().toLocaleString("en-GB")} sentences. Each task cuts a fresh window out of
            the whole text, so the same play never repeats itself.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button className="btn btn-accent" onClick={start} disabled={busy}>
              {busy ? "Building…" : "▸ Start a set"}
            </button>
            <button className="btn btn-quiet" onClick={() => update({ workIds: ["macbeth"], setLength: 6, themes: [] })}>
              Macbeth drill
            </button>
            <button className="btn btn-quiet" onClick={() => setShowWorks(true)}>
              Pick works
            </button>
            {error ? <span className="text-[12px] text-vermilion">{error}</span> : null}
          </div>
        </Card>

        <Card className="flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <Label>Rank</Label>
                <div className="mt-1.5 text-[1.25rem] font-semibold leading-none">{game.rank.name}</div>
                <div className="text-[11.5px] text-ink-faint mt-1.5">{game.rank.blurb}</div>
              </div>
              <span className="pill pill-accent">{game.streak > 0 ? `${game.streak}-day streak` : "no streak yet"}</span>
            </div>
            <div className="mt-4">
              <XpBar xp={game.xp} rankXp={game.rank.minXp} nextXp={game.nextRank?.minXp} nextName={game.nextRank?.name} />
            </div>
          </div>
          <div className="mt-5 grid grid-cols-3 gap-3">
            <div>
              <Label>Marked</Label>
              <div className="mt-1.5 font-mono text-[1.45rem] tnum leading-none">{reports.length}</div>
            </div>
            <div>
              <Label>Best</Label>
              <div className="mt-1.5 font-mono text-[1.45rem] tnum leading-none">{best ? best.toFixed(1) : "—"}</div>
            </div>
            <div>
              <Label>Badges</Label>
              <div className="mt-1.5 font-mono text-[1.45rem] tnum leading-none">
                {earned.size}
                <span className="text-ink-faint text-[13px]">/{BADGES.length}</span>
              </div>
            </div>
          </div>
        </Card>
      </section>

      {!settings.rubric.verified ? (
        <div className="card-flat flex flex-wrap items-center gap-3 px-4 py-2.5 text-[12.5px] text-ink-soft">
          <Stamp tone="amber">draft rubric</Stamp>
          <span className="flex-1 min-w-[20rem]">
            Inhalt 40 / Ausdruck 40 / Sprachrichtigkeit 20 is a placeholder until you paste your teacher's criteria.
          </span>
          <button className="btn btn-quiet !py-1 !text-[12px]" onClick={() => setScreen("settings")}>
            Open rubric
          </button>
        </div>
      ) : null}

      <section className="grid gap-4 lg:grid-cols-[1.35fr_0.65fr]">
        <Card>
          <SectionHead kicker="Setup" title="Build a set" right={<span className="pill">seed {seed}</span>} />

          <Label>Focus</Label>
          <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {FOCUS.map((f) => {
              const active = focus === f.id;
              return (
                <button
                  key={f.id}
                  onClick={() => setFocus(f.id)}
                  className={`rounded-xl border px-2.5 py-2 text-left transition-colors ${
                    active ? "border-vermilion bg-[var(--accent-soft)]" : "border-rule bg-paper-sunk hover:border-rule-strong"
                  }`}
                >
                  <span className={`block text-[13px] font-medium ${active ? "text-ink" : "text-ink-soft"}`}>{f.label}</span>
                  <span className="mt-0.5 block font-mono text-[9.5px] uppercase tracking-wider text-ink-faint">{f.hint}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <div>
              <Label>Length</Label>
              <div className="mt-2 flex gap-1.5">
                {[4, 5, 6, 8].map((n) => (
                  <button
                    key={n}
                    onClick={() => update({ setLength: n })}
                    className={`tnum h-9 w-11 rounded-lg border font-mono text-[13px] ${
                      settings.setLength === n ? "border-vermilion bg-[var(--accent-soft)] text-ink" : "border-rule bg-paper-sunk text-ink-soft"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <Label>Seed</Label>
              <div className="mt-2 flex gap-1.5">
                <input
                  className="field font-mono !text-[12.5px]"
                  value={seed}
                  onChange={(e) => setSeed(Number(e.target.value.replace(/\D/g, "")) || 0)}
                  aria-label="Set seed"
                />
                <button className="btn btn-quiet" onClick={() => setSeed(randomSeed())}>
                  ↻
                </button>
              </div>
            </div>
          </div>

          <div className="mt-5">
            <div className="flex items-center justify-between">
              <Label>Works</Label>
              <div className="flex items-center gap-2">
                {pinned.length > 0 ? (
                  <button className="text-[11px] text-vermilion underline" onClick={() => update({ workIds: [] })}>
                    clear {pinned.length} pinned
                  </button>
                ) : null}
                <button className="btn btn-quiet !px-2 !py-0.5 !text-[11px]" onClick={() => setShowWorks(!showWorks)}>
                  {showWorks ? "hide" : "choose"}
                </button>
              </div>
            </div>

            {pinned.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {pinned.map((id) => {
                  const w = WORK_META.find((x) => x.id === id);
                  return (
                    <button key={id} className="pill pill-accent" onClick={() => toggleWork(id)} title="Remove">
                      {w?.work ?? id} ✕
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="mt-1.5 text-[11.5px] text-ink-faint">
                Nothing pinned — sets draw from all {WORK_META.length} works, filtered by theme below.
              </p>
            )}

            {showWorks ? (
              <div className="mt-2 rounded-xl border border-rule bg-paper-sunk p-2">
                <input
                  className="field !py-1.5 !text-[12px]"
                  placeholder="Search works or authors…"
                  value={workQuery}
                  onChange={(e) => setWorkQuery(e.target.value)}
                />
                <div className="mt-2 max-h-56 overflow-y-auto pr-1">
                  {works.map((w) => {
                    const active = pinned.includes(w.id);
                    return (
                      <button
                        key={w.id}
                        onClick={() => toggleWork(w.id)}
                        className={`mb-1 flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left ${
                          active ? "border-vermilion bg-[var(--accent-soft)]" : "border-transparent hover:border-rule"
                        }`}
                      >
                        <span className={`font-mono text-[11px] ${active ? "text-vermilion" : "text-ink-faint"}`}>
                          {active ? "✓" : "+"}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12.5px]">{w.work}</span>
                          <span className="block truncate font-mono text-[9.5px] uppercase tracking-wider text-ink-faint">
                            {w.author} · {w.medium} · {w.sentenceCount} sentences
                          </span>
                        </span>
                      </button>
                    );
                  })}
                  {works.length === 0 ? <p className="px-2 py-3 text-[12px] text-ink-faint">Nothing matches.</p> : null}
                </div>
              </div>
            ) : null}
          </div>

          <div className={`mt-5 ${pinned.length > 0 ? "opacity-50" : ""}`}>
            <Label>Theme filter {pinned.length > 0 ? "(ignored while works are pinned)" : ""}</Label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {THEMES.map((t) => {
                const count = themeCount.get(t) ?? 0;
                const active = settings.themes.includes(t);
                return (
                  <button
                    key={t}
                    disabled={count === 0 || pinned.length > 0}
                    title={`${count} sentences`}
                    onClick={() => update({ themes: active ? settings.themes.filter((x) => x !== t) : [...settings.themes, t] })}
                    className={`pill ${active ? "pill-accent" : ""} ${count === 0 ? "opacity-40" : ""} !cursor-pointer`}
                  >
                    {THEME_LABELS[t] ?? t}
                    <span className="opacity-60">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-5 flex items-center gap-3">
            <button className="btn btn-accent" onClick={start} disabled={busy}>
              {busy ? "Building…" : "▸ Start"}
            </button>
            <span className="text-[11.5px] text-ink-faint">Same seed → same set. Spans are cut fresh each build.</span>
          </div>
        </Card>

        <Card>
          <SectionHead kicker="Trophies" title="Badges" />
          <div className="grid grid-cols-2 gap-1.5">
            {BADGES.map((b) => {
              const unlocked = earned.has(b.id);
              return (
                <div
                  key={b.id}
                  title={b.description}
                  className={`rounded-xl border px-2.5 py-2 ${
                    unlocked ? "border-[color-mix(in_oklab,var(--ok)_45%,transparent)] bg-[var(--ok-soft)]" : "border-rule bg-paper-sunk opacity-70"
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span className={`text-[11px] ${unlocked ? "text-olive" : "text-ink-faint"}`}>{unlocked ? "★" : "○"}</span>
                    <span className={`text-[11.5px] font-medium ${unlocked ? "text-ink" : "text-ink-faint"}`}>{b.name}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </section>

      <section>
        <SectionHead
          kicker="Continue"
          title="Recent sets"
          right={
            <button className="btn btn-quiet !py-1 !text-[12px]" onClick={() => setScreen("history")}>
              All history
            </button>
          }
        />
        {recent.length === 0 ? (
          <div className="card-flat px-4 py-6 text-center text-[13px] text-ink-faint">
            No sets yet — press <span className="text-ink">Start</span> above.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recent.map(({ set, reports: rs }) => {
              const avg = rs.length ? rs.reduce((a, r) => a + r.total, 0) / rs.length : 0;
              return (
                <button key={set.id} onClick={() => openSet(set)} className="card card-hover p-4 text-left">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Label>{new Date(set.createdAt).toLocaleDateString("en-GB")}</Label>
                      <div className="mt-1.5 text-[1.05rem] font-semibold capitalize">{set.focus}</div>
                      <div className="mt-1 text-[11px] text-ink-faint">
                        {set.tasks.length} levels · {rs.length} marked
                      </div>
                    </div>
                    {rs.length > 0 ? <ScoreDial total={Math.round(avg * 10) / 10} size={72} caption="avg" /> : <Stamp>new</Stamp>}
                  </div>
                  <div className="mt-3 flex items-center gap-1">
                    {set.tasks.map((t) => (
                      <span
                        key={t.id}
                        className="h-1.5 flex-1 rounded-full"
                        style={{ background: rs.some((r) => r.taskId === t.id) ? "var(--accent)" : "var(--surface-3)" }}
                      />
                    ))}
                  </div>
                  <div className="mt-2 font-mono text-[10px] uppercase tracking-wider text-ink-faint">
                    {rs.length >= set.tasks.length ? "cleared" : rs.length ? `grade ${gradeOf(avg).letter}` : "not started"}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}