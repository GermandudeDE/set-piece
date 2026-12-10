import type { AnalysisReport, CriterionScore, GradeMode, GradeReport, GrammarIssue, LlmFeedback, Rubric, TaskSpec } from "../types";
import { aggregate } from "./rubric";
import type { DeterministicGrade } from "./deterministic";
import { computeXp } from "../game/xp";

/**
 * Merge rules, in order of authority:
 *  1. A broken hard constraint caps task fulfilment — no model can talk it away.
 *  2. A quote that is not literally in the answer invalidates that point.
 *  3. LanguageTool errors cap the accuracy score.
 *  4. Otherwise the model's judgement replaces the deterministic proxy.
 */

const clamp = (x: number, min = 0, max = 10): number => Math.max(min, Math.min(max, x));

const normalise = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, " ")
    .trim();

export function verifyQuotes(answer: string, quotes: string[]): { kept: string[]; rejected: string[] } {
  const haystack = normalise(answer);
  const kept: string[] = [];
  const rejected: string[] = [];
  for (const q of quotes) {
    const needle = normalise(q).replace(/^["'“…]+|["'…”]+$/g, "");
    if (needle.length >= 3 && haystack.includes(needle)) kept.push(q);
    else rejected.push(q);
  }
  return { kept, rejected };
}

export interface MergeArgs {
  ids: { reportId: string; answerId: string; setId: string; taskId: string };
  answer: string;
  task?: TaskSpec;
  rubric: Rubric;
  analysis: AnalysisReport;
  grammar: GrammarIssue[];
  deterministic: DeterministicGrade;
  llm?: LlmFeedback;
  mode: GradeMode;
  languageToolUsed: boolean;
  modelInfo?: string;
  promptTokens?: number;
  warnings?: string[];
}

export function mergeGrades(args: MergeArgs): GradeReport {
  const { rubric, analysis, grammar, deterministic, llm, mode } = args;
  const warnings = [...(args.warnings ?? []), ...deterministic.notes];
  const hardFails = analysis.constraints.filter((c) => c.severity === "hard" && !c.ok).length;

  const llmById = new Map<string, { score: number; rationale: string; quotes: string[] }>();
  const rejectedQuotes: string[] = [];

  if (llm) {
    for (const c of llm.criteria) {
      if (!rubric.criteria.some((rc) => rc.id === c.criterionId)) {
        warnings.push(`The model scored an unknown criterion ("${c.criterionId}"); it was ignored.`);
        continue;
      }
      const verified = verifyQuotes(args.answer, c.quotes);
      rejectedQuotes.push(...verified.rejected);
      if (c.quotes.length > 0 && verified.kept.length === 0) {
        warnings.push(`A point on "${c.criterionId}" was dropped: its quotes were not found in your text.`);
        continue;
      }
      let score = clamp(c.score);
      if (c.criterionId === "task_fit" && hardFails > 0) {
        const capped = Math.min(score, 3);
        if (capped !== score) warnings.push(`Task fulfilment was capped at 3/10 because ${hardFails} hard constraint(s) are broken.`);
        score = capped;
      }
      if (c.criterionId === "accuracy") {
        if (!args.languageToolUsed) {
          score = Math.min(score, 8);
        } else if (grammar.some((g) => g.category === "grammar" || g.category === "spelling")) {
          const ceiling = Math.min(10, deterministic.scores.accuracy + 1);
          if (score > ceiling) {
            warnings.push(`Accuracy was capped at ${ceiling.toFixed(1)}/10: LanguageTool found ${grammar.length} real finding(s).`);
            score = ceiling;
          }
        }
      }
      llmById.set(c.criterionId, { score, rationale: c.rationale, quotes: verified.kept });
    }
  }

  const finalScores: Record<string, number> = {};
  const criteria: CriterionScore[] = rubric.criteria.map((rc) => {
    const detScore = deterministic.scores[rc.id] ?? 0;
    const fromModel = llmById.get(rc.id);
    const score = fromModel ? fromModel.score : detScore;
    finalScores[rc.id] = score;
    const detEvidence = deterministic.evidence[rc.id] ?? [];
    return {
      criterionId: rc.id,
      label: rc.label,
      bucket: rc.bucket,
      score: Math.round(score * 10) / 10,
      weighted: 0,
      evidence: [...detEvidence, ...(fromModel?.quotes ?? [])].slice(0, 6),
      rationale: fromModel?.rationale || deterministic.rationale[rc.id] || "",
      source: fromModel ? "merged" : "deterministic",
    };
  });

  const agg = aggregate(finalScores, rubric);
  for (const c of criteria) c.weighted = agg.weighted[c.criterionId] ?? 0;

  if (rejectedQuotes.length > 0) {
    warnings.push(`${rejectedQuotes.length} quote(s) the model attributed to you were not in your text and were discarded.`);
  }

  const xp = computeXp({ total: agg.total, difficulty: args.task?.difficulty ?? 3, hardFails, mode });

  return {
    id: args.ids.reportId,
    answerId: args.ids.answerId,
    taskId: args.ids.taskId,
    setId: args.ids.setId,
    createdAt: Date.now(),
    mode,
    criteria,
    buckets: agg.buckets,
    total: agg.total,
    xp,
    analysis,
    grammar,
    llm: llm ? { ...llm, rejectedQuotes } : undefined,
    warnings: [...new Set(warnings)],
    modelInfo: args.modelInfo,
    promptTokens: args.promptTokens,
  };
}