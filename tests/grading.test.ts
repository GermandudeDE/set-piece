import { describe, expect, it } from "vitest";
import { aggregate, DEFAULT_RUBRIC, sanitiseRubric } from "../src/lib/grade/rubric";
import { gradeDeterministic } from "../src/lib/grade/deterministic";
import { mergeGrades, verifyQuotes } from "../src/lib/grade/merge";
import { computeXp, evaluateBadges, rankFor, streakFrom } from "../src/lib/game/xp";
import { runAnalysis } from "../src/lib/analysis";
import type { GrammarIssue, LlmFeedback, TaskSpec } from "../src/lib/types";

const rubric = sanitiseRubric(DEFAULT_RUBRIC);

const task = (over: Partial<TaskSpec> = {}): TaskSpec => ({
  id: "t1",
  kind: "condense",
  passageId: "p1",
  prompt: "Summarise the passage.",
  skillFocus: "Compression",
  sourceSpans: ["The state controls the past."],
  constraints: {},
  difficulty: 3,
  afb: "II",
  ...over,
});

const grammarIssue = (): GrammarIssue => ({
  id: "g1",
  ruleId: "HE_VERB_AGR",
  message: "Agreement error.",
  category: "grammar",
  offset: 0,
  length: 4,
  snippet: "The state",
  suggestions: [],
  source: "languagetool",
});

const llmWith = (criteria: LlmFeedback["criteria"]): LlmFeedback => ({
  criteria,
  priorityFixes: [],
  registerNote: "",
  nextStretch: "",
  overallComment: "",
  confidence: 0.8,
  rejectedQuotes: [],
});

async function analyse(text: string, t?: TaskSpec) {
  return runAnalysis(text, { task: t, spellcheck: false, useWorker: false });
}

describe("aggregate", () => {
  it("maps all-tens to 100 and all-zeros to 0", () => {
    const perfect = aggregate(Object.fromEntries(rubric.criteria.map((c) => [c.id, 10])), rubric);
    const zero = aggregate(Object.fromEntries(rubric.criteria.map((c) => [c.id, 0])), rubric);
    expect(perfect.total).toBe(100);
    expect(zero.total).toBe(0);
    expect(perfect.buckets.inhalt).toBe(10);
  });

  it("weights buckets rather than averaging criteria equally", () => {
    const scores = Object.fromEntries(rubric.criteria.map((c) => [c.id, c.bucket === "richtigkeit" ? 0 : 10]));
    const result = aggregate(scores, rubric);
    // Ausdruck + Inhalt = 80% of the total
    expect(result.total).toBeCloseTo(80, 1);
  });

  it("normalises hand-edited weights", () => {
    const edited = sanitiseRubric({
      ...DEFAULT_RUBRIC,
      buckets: DEFAULT_RUBRIC.buckets.map((b) => ({ ...b, weight: 50 })),
    });
    expect(Math.round(edited.buckets.reduce((a, b) => a + b.weight, 0))).toBe(100);
  });
});

describe("deterministic grading", () => {
  it("rewards a varied answer over a repetitive one", async () => {
    const repetitive = await analyse(
      "The state controls the past. The state controls the past. The state controls the past. The state controls the past."
    );
    const varied = await analyse(
      "Because the state owns every record, it can rewrite yesterday; what citizens remember, however, resists revision."
    );
    const weak = gradeDeterministic({ analysis: repetitive, task: task(), grammar: [], languageToolUsed: true });
    const strong = gradeDeterministic({ analysis: varied, task: task(), grammar: [], languageToolUsed: true });
    expect(strong.scores.variety).toBeGreaterThan(weak.scores.variety);
  });

  it("penalises broken hard constraints in task fulfilment", async () => {
    const t = task({ constraints: { maxWords: 8 } });
    const analysis = await analyse("This answer is deliberately much longer than eight words to break the cap.", t);
    const graded = gradeDeterministic({ analysis, task: t, grammar: [], languageToolUsed: true });
    expect(graded.scores.task_fit).toBeLessThan(7);
  });

  it("caps accuracy when LanguageTool was unavailable", async () => {
    const analysis = await analyse("A perfectly ordinary sentence.");
    const graded = gradeDeterministic({ analysis, task: task(), grammar: [], languageToolUsed: false });
    expect(graded.scores.accuracy).toBeLessThanOrEqual(8);
    expect(graded.notes.join(" ")).toContain("offline rules");
  });

  it("does not zero accuracy for two slips in a short drill", async () => {
    const analysis = await analyse("The proletarians is never going to revolt, and the color will never change.");
    const two = [grammarIssue(), { ...grammarIssue(), id: "g2", ruleId: "MORFOLOGIK_RULE_EN_GB", category: "spelling" as const }];
    const graded = gradeDeterministic({ analysis, task: task(), grammar: two, languageToolUsed: true });
    expect(graded.scores.accuracy).toBeGreaterThan(0);
    expect(graded.scores.accuracy).toBeLessThan(8);
  });

  it("still punishes a text that is littered with errors", async () => {
    const analysis = await analyse("the proletarians is never going to revolt and the color will never change for the poeple who is watching");
    const many = Array.from({ length: 9 }, (_, i) => ({ ...grammarIssue(), id: `g${i}`, ruleId: `R${i}` }));
    const graded = gradeDeterministic({ analysis, task: task(), grammar: many, languageToolUsed: true });
    expect(graded.scores.accuracy).toBeLessThanOrEqual(3);
  });
  it("stays inside 0..10 for every criterion", async () => {
    const analysis = await analyse("The rain fell.");
    const graded = gradeDeterministic({ analysis, task: task(), grammar: [grammarIssue(), grammarIssue()], languageToolUsed: true });
    for (const value of Object.values(graded.scores)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(10);
    }
  });
});

describe("merge rules", () => {
  it("keeps quotes that are literally in the answer and rejects paraphrases", () => {
    const { kept, rejected } = verifyQuotes("The state controls the past.", ["controls the past", "the state manipulates history"]);
    expect(kept).toHaveLength(1);
    expect(rejected).toHaveLength(1);
  });

  it("cannot be talked out of a broken hard constraint", async () => {
    const t = task({ constraints: { maxWords: 6 } });
    const answer = "This answer runs far beyond the six word cap that was set.";
    const analysis = await analyse(answer, t);
    const deterministic = gradeDeterministic({ analysis, task: t, grammar: [], languageToolUsed: true });
    const report = mergeGrades({
      ids: { reportId: "r1", answerId: "a1", setId: "s1", taskId: t.id },
      answer,
      task: t,
      rubric,
      analysis,
      grammar: [],
      deterministic,
      llm: llmWith([{ criterionId: "task_fit", score: 9.5, rationale: "Great work.", quotes: ["This answer runs far"] }]),
      mode: "byok",
      languageToolUsed: true,
    });
    const taskFit = report.criteria.find((c) => c.criterionId === "task_fit");
    expect(taskFit?.score).toBeLessThanOrEqual(3);
    expect(report.warnings.join(" ")).toContain("capped");
  });

  it("caps accuracy when LanguageTool found real errors", async () => {
    const answer = "The state control the past.";
    const analysis = await analyse(answer);
    const deterministic = gradeDeterministic({ analysis, task: task(), grammar: [grammarIssue()], languageToolUsed: true });
    const report = mergeGrades({
      ids: { reportId: "r2", answerId: "a2", setId: "s1", taskId: "t1" },
      answer,
      task: task(),
      rubric,
      analysis,
      grammar: [grammarIssue()],
      deterministic,
      llm: llmWith([{ criterionId: "accuracy", score: 10, rationale: "Flawless.", quotes: ["The state control the past"] }]),
      mode: "byok",
      languageToolUsed: true,
    });
    const accuracy = report.criteria.find((c) => c.criterionId === "accuracy");
    expect(accuracy?.score ?? 10).toBeLessThanOrEqual(deterministic.scores.accuracy + 1);
  });

  it("drops a model point whose quotes are not in the answer", async () => {
    const answer = "The state controls the past.";
    const analysis = await analyse(answer);
    const deterministic = gradeDeterministic({ analysis, task: task(), grammar: [], languageToolUsed: true });
    const report = mergeGrades({
      ids: { reportId: "r3", answerId: "a3", setId: "s1", taskId: "t1" },
      answer,
      task: task(),
      rubric,
      analysis,
      grammar: [],
      deterministic,
      llm: llmWith([{ criterionId: "register", score: 10, rationale: "Beautiful.", quotes: ["a sentence that is not here"] }]),
      mode: "paste",
      languageToolUsed: true,
    });
    const register = report.criteria.find((c) => c.criterionId === "register");
    expect(register?.source).toBe("deterministic");
    expect(report.warnings.join(" ")).toContain("not found in your text");
  });

  it("produces a bounded total and positive xp", async () => {
    const answer = "The state controls the past and the future.";
    const analysis = await analyse(answer);
    const deterministic = gradeDeterministic({ analysis, task: task(), grammar: [], languageToolUsed: true });
    const report = mergeGrades({
      ids: { reportId: "r4", answerId: "a4", setId: "s1", taskId: "t1" },
      answer,
      task: task(),
      rubric,
      analysis,
      grammar: [],
      deterministic,
      mode: "offline",
      languageToolUsed: true,
    });
    expect(report.total).toBeGreaterThanOrEqual(0);
    expect(report.total).toBeLessThanOrEqual(100);
    expect(report.xp).toBeGreaterThan(0);
  });
});

describe("game layer", () => {
  it("gives more xp for harder tasks and cleaner constraints", () => {
    const easy = computeXp({ total: 70, difficulty: 2, hardFails: 1, mode: "offline" });
    const hard = computeXp({ total: 70, difficulty: 6, hardFails: 0, mode: "offline" });
    expect(hard).toBeGreaterThan(easy);
  });

  it("steps through ranks monotonically", () => {
    expect(rankFor(0).rank.name).toBe("Draftsman");
    expect(rankFor(5000).rank.name).toBe("Editor-in-Chief");
    expect(rankFor(0).xpToNext).toBeGreaterThan(0);
  });

  it("counts consecutive days and tolerates today being empty", () => {
    const now = new Date("2026-03-10T12:00:00Z").getTime();
    expect(streakFrom(["2026-03-09", "2026-03-08"], now)).toBeGreaterThanOrEqual(2);
    expect(streakFrom(["2026-03-10", "2026-03-09"], now)).toBe(2);
    expect(streakFrom([], now)).toBe(0);
  });

  it("awards the clean-sweep badge only without hard failures", async () => {
    const analysis = await analyse("The state controls the past.");
    const base = {
      total: 75,
      criteria: [],
      analysis,
      mode: "offline" as const,
      setsCompleted: 1,
      streak: 0,
      taskKind: "condense",
      setId: "s1",
      now: Date.now(),
    };
    expect(evaluateBadges({ ...base, hardFails: 0 }).some((b) => b.id === "clean-sweep")).toBe(true);
    expect(evaluateBadges({ ...base, hardFails: 2 }).some((b) => b.id === "clean-sweep")).toBe(false);
  });
});