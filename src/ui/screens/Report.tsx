import { useEffect, useState } from "react";
import type { Answer, GradeReport, SetRecord } from "../../lib/types";
import { TASK_LABELS } from "../../lib/types";
import { answersForSet, getSet, reportsForSet } from "../../lib/db/db";
import { criterionAverages } from "../../lib/analytics/queries";
import { useSettings } from "../../lib/settings/store";
import { useUi } from "../store";
import { usePassages } from "../hooks";
import {
  Card,
  CriterionBars,
  DifficultyPips,
  EmptyState,
  Label,
  Provenance,
  ScoreDial,
  SectionHead,
  Stamp,
  Stat,
  gradeOf,
} from "../components/Primitives";
import { AnalysisPanel, Redline } from "../components/Analysis";

export default function Report() {
  const { setId, setScreen, openSet } = useUi();
  const { settings } = useSettings();
  const { byId } = usePassages();

  const [record, setRecord] = useState<SetRecord | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [reports, setReports] = useState<GradeReport[]>([]);

  useEffect(() => {
    if (!setId) return;
    let alive = true;
    Promise.all([getSet(setId), answersForSet(setId), reportsForSet(setId)])
      .then(([s, a, r]) => {
        if (!alive) return;
        setRecord(s ?? null);
        setAnswers(Object.fromEntries(a.map((x) => [x.taskId, x])));
        setReports(r.sort((x, y) => x.createdAt - y.createdAt));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [setId]);

  if (!setId || !record) {
    return <EmptyState title="No set open">Start a set from the Play screen to see a report.</EmptyState>;
  }

  if (reports.length === 0) {
    return (
      <EmptyState title="Nothing marked yet">
        This set has no reports. Head back to the runner and submit a level.
        <div className="mt-3">
          <button className="btn btn-accent" onClick={() => openSet(record)}>
            Open the runner
          </button>
        </div>
      </EmptyState>
    );
  }

  const avg = reports.reduce((a, r) => a + r.total, 0) / reports.length;
  const grade = gradeOf(avg);
  const xp = reports.reduce((a, r) => a + r.xp, 0);
  const bucketAvg = (key: "inhalt" | "ausdruck" | "richtigkeit") =>
    Math.round((reports.reduce((a, r) => a + r.buckets[key], 0) / reports.length) * 10) / 10;
  const averages = criterionAverages(reports, settings.rubric);
  const wordsTotal = reports.reduce((a, r) => a + r.analysis.words, 0);
  const best = Math.max(...reports.map((r) => r.total));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Label>Set report · {new Date(record.createdAt).toLocaleString("en-GB")}</Label>
          <h1 className="mt-1.5 text-[1.7rem] capitalize">{record.focus} set</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="pill">{record.tasks.length} levels</span>
            <span className="pill">{reports.length} marked</span>
            <span className="pill">{settings.rubric.verified ? "confirmed rubric" : "draft rubric"}</span>
          </div>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-quiet" onClick={() => openSet(record)}>
            Back to runner
          </button>
          <button className="btn" onClick={() => setScreen("analytics")}>
            All-time stats
          </button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[auto_1fr] items-start">
        <Card className="flex items-center gap-5">
          <ScoreDial total={Math.round(avg * 10) / 10} caption="set avg" />
          <div className="grid grid-cols-2 gap-x-6 gap-y-4">
            <Stat label="Grade" value={grade.letter} hint={`≈ ${grade.points}/15 points`} />
            <Stat label="XP" value={`+${xp}`} accent />
            <Stat label="Best" value={best.toFixed(1)} />
            <Stat label="Words" value={wordsTotal} />
          </div>
        </Card>

        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label>Buckets</Label>
            <span className="font-mono text-[10px] text-ink-faint">
              {settings.rubric.buckets.map((b) => `${b.label} ${b.weight}%`).join(" · ")}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-3">
            {(["inhalt", "ausdruck", "richtigkeit"] as const).map((key) => (
              <div key={key} className="rounded-xl border border-rule bg-paper-sunk px-3 py-2">
                <div className="label">{settings.rubric.buckets.find((b) => b.id === key)?.label ?? key}</div>
                <div className="mt-1 font-mono text-[1.35rem] tnum leading-none">{bucketAvg(key)}</div>
                <div className="mt-1 font-mono text-[10px] text-ink-faint">of 10</div>
              </div>
            ))}
          </div>
          <div className="mt-4">
            <Label>Criteria across the set</Label>
            <div className="mt-2">
              <CriterionBars
                criteria={averages.map((a) => ({
                  criterionId: a.criterionId,
                  label: a.label,
                  bucket: "ausdruck" as const,
                  score: a.average,
                  weighted: 0,
                  evidence: [],
                  rationale: `${a.samples} marked · latest ${a.latest.toFixed(1)}`,
                  source: "deterministic" as const,
                }))}
                compact
              />
            </div>
          </div>
        </Card>
      </div>

      <section className="space-y-4">
        <SectionHead kicker="Levels" title="One by one" />
        {record.tasks.map((task, index) => {
          const report = reports.find((r) => r.taskId === task.id);
          const answer = answers[task.id];
          const passage = byId(task.passageId);
          if (!report) {
            return (
              <Card key={task.id} className="opacity-60">
                <div className="flex items-center gap-2">
                  <span className="pill">Level {index + 1}</span>
                  <span className="pill">{TASK_LABELS[task.kind]}</span>
                  <span className="text-[12px] text-ink-faint">not marked yet</span>
                </div>
              </Card>
            );
          }
          const g = gradeOf(report.total);
          return (
            <Card key={task.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="pill pill-accent">Level {index + 1}</span>
                    <span className="pill">{TASK_LABELS[task.kind]}</span>
                    <span className="pill">AFB {task.afb}</span>
                    <DifficultyPips value={task.difficulty} />
                  </div>
                  <div className="mt-1.5 text-[1.05rem] font-semibold">{task.skillFocus}</div>
                  <div className="mt-1">
                    <Provenance passage={passage} />
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="tnum font-mono text-[1.5rem] leading-none">{report.total.toFixed(1)}</div>
                    <div className="label mt-1">of 100</div>
                  </div>
                  <span
                    className="grade-chip"
                    style={{
                      color:
                        g.tone === "ok" ? "var(--ok)" : g.tone === "accent" ? "var(--accent)" : g.tone === "warn" ? "var(--warn)" : "var(--bad)",
                    }}
                  >
                    {g.letter}
                  </span>
                </div>
              </div>

              <p className="mt-3 text-[13px] text-ink-soft">{task.prompt}</p>

              <div className="mt-3 grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-rule bg-paper-sunk p-3">
                  <Label>Your answer · proof marks</Label>
                  <div className="mt-2">
                    <Redline text={answer?.text ?? ""} issues={report.grammar} />
                  </div>
                </div>
                <div>
                  <Label>Criteria</Label>
                  <div className="mt-2">
                    <CriterionBars criteria={report.criteria} />
                  </div>
                </div>
              </div>

              {report.llm ? (
                <div className="mt-4 grid gap-4 border-t border-rule pt-3 md:grid-cols-2">
                  <div>
                    <Label>Examiner notes</Label>
                    <p className="mt-1 text-[13px]">{report.llm.overallComment}</p>
                    {report.llm.registerNote ? <p className="mt-2 text-[13px] text-ink-soft">{report.llm.registerNote}</p> : null}
                    {report.llm.nextStretch ? (
                      <p className="mt-2 text-[13px]">
                        <span className="label mr-2">Next</span>
                        {report.llm.nextStretch}
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <Label>Priority fixes</Label>
                    <ol className="mt-1 list-none space-y-2 p-0 text-[13px]">
                      {report.llm.priorityFixes.map((f, i) => (
                        <li key={i}>
                          <span className="font-medium">{f.issue}</span>
                          {f.evidence ? <span className="text-ink-faint"> — “{f.evidence}”</span> : null}
                          <div className="text-ink-soft">→ {f.fix}</div>
                        </li>
                      ))}
                      {report.llm.priorityFixes.length === 0 ? <li className="text-ink-faint">None given.</li> : null}
                    </ol>
                  </div>
                </div>
              ) : null}

              {report.warnings.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {report.warnings.map((w, i) => (
                    <span key={i} className="pill pill-warn normal-case tracking-normal">
                      {w}
                    </span>
                  ))}
                </div>
              ) : null}

              <div className="mt-3 flex items-center gap-1.5">
                <Stamp tone="olive">+{report.xp} XP</Stamp>
                <span className="pill">{report.mode}</span>
              </div>
              <div className="mt-2 border-t border-rule pt-2">
                <AnalysisPanel analysis={report.analysis} />
              </div>
            </Card>
          );
        })}
      </section>
    </div>
  );
}