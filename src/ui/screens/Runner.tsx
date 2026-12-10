import { useEffect, useMemo, useState } from "react";
import type { Answer, GradeMode, GradeReport, SetRecord, TaskSpec } from "../../lib/types";
import { TASK_LABELS } from "../../lib/types";
import { addBadges, allBadges, answersForSet, getSet, newId, reportsForSet, saveAnswer, saveReport, saveSet } from "../../lib/db/db";
import { buildPastePrompt, gradeAnswer } from "../../lib/grade/run";
import { parseManualReply, repairInstruction } from "../../lib/grade/manual";
import { evaluateBadges } from "../../lib/game/xp";
import { useSettings } from "../../lib/settings/store";
import { useUi } from "../store";
import { useGame, usePassages } from "../hooks";
import {
  Card,
  CriterionBars,
  DifficultyPips,
  Label,
  Provenance,
  ScoreDial,
  SetStrip,
  Stamp,
  gradeOf,
} from "../components/Primitives";
import { Redline } from "../components/Analysis";

const MODES: { id: GradeMode; label: string; hint: string }[] = [
  { id: "offline", label: "Offline", hint: "Deterministic checks — no key, no network." },
  { id: "paste", label: "Copy-paste", hint: "Build the prompt, paste a chatbot's JSON back." },
  { id: "byok", label: "BYOK", hint: "One call to your own provider." },
];

const words = (t: string) => (t.match(/[A-Za-z0-9'’-]+/g) ?? []).length;
const sentences = (t: string) => {
  const s = t.trim();
  if (!s) return 0;
  return Math.max(s.match(/[.!?]+(?=\s|$)/g)?.length ?? 0, 1);
};

function ConstraintPills({ task }: { task: TaskSpec }) {
  const c = task.constraints;
  const items: { text: string; tone?: "accent" | "warn" }[] = [];
  if (c.maxWords) items.push({ text: `≤ ${c.maxWords} words` });
  if (c.minWords) items.push({ text: `≥ ${c.minWords} words` });
  if (c.sentenceCount) items.push({ text: `${c.sentenceCount} sentence${c.sentenceCount === 1 ? "" : "s"}` });
  if (c.bannedWords?.length) items.push({ text: `avoid: ${c.bannedWords.slice(0, 4).join(", ")}`, tone: "warn" });
  if (c.requiredConnectives?.length) items.push({ text: `link with: ${c.requiredConnectives.slice(0, 3).join(" / ")}`, tone: "accent" });
  if (c.distinctOpenings) items.push({ text: "distinct openings", tone: "accent" });
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((i) => (
        <span key={i.text} className={`pill ${i.tone === "warn" ? "pill-warn" : i.tone === "accent" ? "pill-accent" : ""}`}>
          {i.text}
        </span>
      ))}
    </div>
  );
}

export default function Runner() {
  const { setId, cursor, setCursor, mode, setMode, setScreen, leaveSet } = useUi();
  const { settings } = useSettings();
  const { byId } = usePassages();
  const { game, refresh } = useGame();

  const [record, setRecord] = useState<SetRecord | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [reports, setReports] = useState<Record<string, GradeReport>>({});
  const [text, setText] = useState("");
  const [startedAt, setStartedAt] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paste, setPaste] = useState<{ prompt: string; answerId: string; reportId: string } | null>(null);
  const [pasteReply, setPasteReply] = useState("");
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (!setId) {
      setScreen("home");
      return;
    }
    let alive = true;
    Promise.all([getSet(setId), answersForSet(setId), reportsForSet(setId)])
      .then(([s, a, r]) => {
        if (!alive || !s) return;
        setRecord(s);
        setAnswers(Object.fromEntries(a.map((x) => [x.taskId, x])));
        setReports(Object.fromEntries(r.map((x) => [x.taskId, x])));
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
    return () => {
      alive = false;
    };
  }, [setId, setScreen]);

  const task = record?.tasks[cursor];
  const passage = task ? byId(task.passageId) : undefined;
  const existingAnswer = task ? answers[task.id] : undefined;
  const report = task ? reports[task.id] : undefined;

  useEffect(() => {
    setText(existingAnswer?.text ?? "");
    setStartedAt(Date.now());
    setRetrying(false);
    setPaste(null);
    setPasteReply("");
    setPasteError(null);
    setError(null);
  }, [cursor, task?.id, existingAnswer?.text]);

  const live = useMemo(() => ({ words: words(text), sentences: sentences(text) }), [text]);
  const done = new Set(Object.keys(reports));

  async function persist(answer: Answer) {
    await saveAnswer(answer);
    setAnswers((prev) => ({ ...prev, [answer.taskId]: answer }));
  }

  async function awardAndSave(taskSpec: TaskSpec, newReport: GradeReport) {
    await saveReport(newReport);
    const nextReports = { ...reports, [taskSpec.id]: newReport };
    setReports(nextReports);

    const existing = new Set((await allBadges()).map((b) => b.id));
    const earned = evaluateBadges({
      total: newReport.total,
      hardFails: newReport.analysis.constraints.filter((c) => c.severity === "hard" && !c.ok).length,
      criteria: newReport.criteria,
      analysis: newReport.analysis,
      mode: newReport.mode,
      setsCompleted: Object.keys(nextReports).length,
      streak: game.streak,
      taskKind: taskSpec.kind,
      setId: newReport.setId,
      now: Date.now(),
    }).filter((b) => !existing.has(b.id));
    if (earned.length > 0) await addBadges(earned);

    if (record && Object.keys(nextReports).length >= record.tasks.length && !record.completedAt) {
      const completed = { ...record, completedAt: Date.now() };
      setRecord(completed);
      await saveSet(completed);
    }
    refresh();
  }

  async function submit() {
    if (!task || !record) return;
    if (!text.trim()) {
      setError("Write something first — even one sentence.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const answerId = existingAnswer?.id ?? newId();
      const answer: Answer = {
        id: answerId,
        taskId: task.id,
        setId: record.id,
        text,
        startedAt,
        submittedAt: Date.now(),
        secondsSpent: Math.max(1, Math.round((Date.now() - startedAt) / 1000)),
      };
      await persist(answer);
      const reportId = newId();

      if (mode === "paste") {
        const prompt = await buildPastePrompt({
          setId: record.id,
          answerId,
          reportId,
          task,
          passage,
          answer: text,
          settings,
        });
        setPaste({ prompt, answerId, reportId });
        return;
      }

      const { report: newReport, llmError } = await gradeAnswer({
        setId: record.id,
        answerId,
        reportId,
        task,
        passage,
        answer: text,
        settings,
        mode,
        useLlm: mode === "byok",
        priorAnswers: record.tasks
          .filter((t) => t.id !== task.id)
          .map((t) => answers[t.id]?.text ?? "")
          .filter(Boolean),
      });
      if (llmError) setError(`The model was not used: ${llmError}`);
      await awardAndSave(task, newReport);
      setRetrying(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function gradePaste() {
    if (!task || !record || !paste) return;
    const parsed = parseManualReply(pasteReply);
    if (!parsed.ok || !parsed.feedback) {
      setPasteError(
        `${parsed.error ?? "That reply could not be read."} Copy the repair instruction, send it to the same chatbot, paste its second reply.`
      );
      return;
    }
    setBusy(true);
    try {
      const { report: newReport } = await gradeAnswer({
        setId: record.id,
        answerId: paste.answerId,
        reportId: paste.reportId,
        task,
        passage,
        answer: text,
        settings,
        mode: "paste",
        llmFeedback: parsed.feedback,
      });
      await awardAndSave(task, newReport);
      setPaste(null);
      setPasteReply("");
      setRetrying(false);
    } catch (err) {
      setPasteError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (!setId) return null;

  if (!record || !task) {
    return <Card>{error ?? "Loading the set…"}</Card>;
  }

  const allDone = record.tasks.every((t) => reports[t.id]);
  const needsKey = mode === "byok" && settings.provider.provider !== "ollama" && !settings.provider.apiKey;
  const grade = report ? gradeOf(report.total) : null;
  const padOpen = !report || retrying;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Label>Level {cursor + 1} / {record.tasks.length}</Label>
            <DifficultyPips value={task.difficulty} />
            <span className="pill">AFB {task.afb}</span>
          </div>
          <h1 className="mt-1.5 text-[1.35rem]">{task.skillFocus}</h1>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <div className="flex rounded-full border border-rule bg-paper-sunk p-1">
            {MODES.map((m) => (
              <button
                key={m.id}
                title={m.hint}
                onClick={() => setMode(m.id)}
                className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                  mode === m.id ? "bg-paper text-ink shadow-[inset_0_0_0_1px_var(--line-2)]" : "text-ink-faint hover:text-ink"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <button className="btn btn-quiet !py-1.5 !text-[12px]" onClick={leaveSet}>
            Exit
          </button>
        </div>
      </div>

      <SetStrip tasks={record.tasks} done={done} current={cursor} onSelect={setCursor} />

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr] items-start">
        {/* objective */}
        <Card className="lg:sticky lg:top-[68px]">
          <div className="flex items-center justify-between gap-2">
            <Label>Objective</Label>
            <Stamp>{TASK_LABELS[task.kind]}</Stamp>
          </div>
          <p className="mt-2 text-[1.02rem] leading-relaxed">{task.prompt}</p>
          <div className="mt-2.5">
            <Provenance passage={passage} />
          </div>

          <div className="mt-3.5 space-y-2 rounded-xl border border-rule bg-paper-sunk p-3">
            {task.sourceSpans.map((span, i) => (
              <p key={i} className="prose-passage text-[0.98rem]">
                <span className="mr-2 align-top font-mono text-[10px] text-ink-faint">[{i + 1}]</span>
                {task.speakers?.[i] ? (
                  <span className="mr-2 align-top font-mono text-[9.5px] uppercase tracking-wider text-vermilion">
                    {task.speakers[i]}
                  </span>
                ) : null}
                {span}
              </p>
            ))}
          </div>

          <div className="mt-3">
            <ConstraintPills task={task} />
          </div>
        </Card>

        {/* answer / feedback */}
        <div className="space-y-4">
          {padOpen ? (
            <Card>
              <div className="flex items-center justify-between">
                <Label>Your answer</Label>
                <span className="font-mono text-[11px] tnum text-ink-faint">
                  {live.words}w · {live.sentences}s
                </span>
              </div>
              <textarea
                className="field answer-pad mt-2"
                value={text}
                autoFocus
                onChange={(e) => setText(e.target.value)}
                placeholder="Write here. Ctrl+Enter to submit."
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") submit();
                }}
              />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button className="btn btn-accent" onClick={submit} disabled={busy}>
                  {busy ? "Marking…" : mode === "paste" ? "Submit & build prompt" : "Submit ▸"}
                </button>
                {existingAnswer && retrying ? (
                  <button className="btn btn-quiet" onClick={() => setRetrying(false)}>
                    Cancel
                  </button>
                ) : null}
                <span className="font-mono text-[10px] uppercase tracking-wider text-ink-faint">Ctrl+Enter</span>
              </div>
              {needsKey ? (
                <p className="mt-2 text-[12px] text-amber">
                  No API key for {settings.provider.provider}.{" "}
                  <button className="underline" onClick={() => setScreen("settings")}>
                    Add one
                  </button>{" "}
                  or switch to Offline.
                </p>
              ) : null}
              {error ? <p className="mt-2 text-[12.5px] text-vermilion">{error}</p> : null}
            </Card>
          ) : null}

          {paste ? (
            <Card>
              <Label>Copy-paste · step 1</Label>
              <h3 className="mt-1 text-[1.05rem]">Send this, then paste the JSON back</h3>
              <textarea className="field mt-2 h-36 font-mono !text-[10.5px]" readOnly value={paste.prompt} />
              <div className="mt-2 flex items-center gap-2">
                <button className="btn btn-quiet !text-[12px]" onClick={() => navigator.clipboard?.writeText(paste.prompt)}>
                  Copy prompt
                </button>
                <span className="text-[11px] text-ink-faint">~{Math.round(paste.prompt.length / 3.8)} tokens</span>
              </div>
              <div className="mt-4">
                <Label>Step 2 · paste the reply</Label>
                <textarea
                  className="field mt-2 h-28 font-mono !text-[10.5px]"
                  value={pasteReply}
                  onChange={(e) => setPasteReply(e.target.value)}
                  placeholder="Fenced, chatty, trailing commas — all fine."
                />
                <button className="btn mt-2" onClick={gradePaste} disabled={busy || !pasteReply.trim()}>
                  {busy ? "Marking…" : "Read reply and mark"}
                </button>
                {pasteError ? (
                  <div className="mt-2">
                    <p className="text-[12px] text-vermilion">{pasteError}</p>
                    <button
                      className="btn btn-quiet mt-1 !text-[12px]"
                      onClick={() => navigator.clipboard?.writeText(repairInstruction(pasteReply))}
                    >
                      Copy repair instruction
                    </button>
                  </div>
                ) : null}
              </div>
            </Card>
          ) : null}

          {report && grade ? (
            <Card className="pop">
              <div className="flex items-center gap-4">
                <ScoreDial total={report.total} size={116} caption="score" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="pill pill-accent">{report.mode}</span>
                    <span className="pill">≈ {grade.points}/15</span>
                    <span className="pill pill-ok">+{report.xp} XP</span>
                  </div>
                  <div className="mt-2 text-[11.5px] text-ink-faint">
                    Inhalt {report.buckets.inhalt} · Ausdruck {report.buckets.ausdruck} · Richtigkeit {report.buckets.richtigkeit}
                  </div>
                  <div className="mt-3">
                    <CriterionBars criteria={report.criteria} compact />
                  </div>
                </div>
              </div>

              {report.warnings.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {report.warnings.slice(0, 4).map((w, i) => (
                    <span key={i} className="pill pill-warn normal-case tracking-normal">
                      {w}
                    </span>
                  ))}
                </div>
              ) : null}

              {report.llm?.priorityFixes.length ? (
                <div className="mt-4 border-t border-rule pt-3">
                  <Label>Fix these first</Label>
                  <ol className="mt-2 list-none space-y-2 p-0 text-[13px]">
                    {report.llm.priorityFixes.map((f, i) => (
                      <li key={i} className="rounded-lg border border-rule bg-paper-sunk px-3 py-2">
                        <span className="font-medium">{f.issue}</span>
                        {f.evidence ? <span className="text-ink-faint"> — “{f.evidence}”</span> : null}
                        <div className="text-ink-soft mt-0.5">→ {f.fix}</div>
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}

              {report.llm?.modelRewrite ? (
                <div className="mt-3 rounded-lg border border-rule bg-paper-sunk px-3 py-2">
                  <Label>Model rewrite</Label>
                  <p className="mt-1 text-[12.5px] text-ink-faint line-through">{report.llm.modelRewrite.original}</p>
                  <p className="prose-passage mt-0.5">{report.llm.modelRewrite.rewritten}</p>
                  <p className="mt-1 text-[11px] text-ink-faint">{report.llm.modelRewrite.why}</p>
                </div>
              ) : null}

              <div className="mt-4 border-t border-rule pt-3">
                <Label>Proof marks</Label>
                <div className="mt-2">
                  <Redline text={existingAnswer?.text ?? text} issues={report.grammar} />
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {cursor < record.tasks.length - 1 ? (
                  <button className="btn btn-accent" onClick={() => setCursor(cursor + 1)}>
                    Next level ▸
                  </button>
                ) : null}
                <button className="btn btn-quiet" onClick={() => setRetrying(true)}>
                  Retry
                </button>
                <button className="btn btn-quiet" onClick={() => setScreen("report")}>
                  Set report
                </button>
              </div>
            </Card>
          ) : null}

          {allDone && cursor === record.tasks.length - 1 && report ? (
            <Card className="border-[color-mix(in_oklab,var(--accent)_50%,transparent)]">
              <Label>Set complete</Label>
              <p className="mt-1 text-[13px] text-ink-soft">
                All {record.tasks.length} levels marked. Open the report for the aggregate and the measurements.
              </p>
              <button className="btn btn-accent mt-3" onClick={() => setScreen("report")}>
                Open set report
              </button>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}