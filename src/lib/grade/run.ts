import type { GradeMode, GradeReport, LlmFeedback, Passage, Settings, TaskSpec } from "../types";
import { runAnalysis } from "../analysis";
import { checkGrammar } from "../grammar/languagetool";
import { gradeDeterministic } from "./deterministic";
import { mergeGrades } from "./merge";
import { gradeWithLlm } from "./llm";
import { buildPrompt, renderForClipboard } from "./prompt";

/**
 * The whole grading pipeline in one call: analyse, check grammar, score
 * deterministically, optionally add a model judgement, merge, return a report.
 */

export interface GradeRequest {
  setId: string;
  answerId: string;
  reportId: string;
  task: TaskSpec;
  passage?: Passage;
  answer: string;
  settings: Settings;
  mode: GradeMode;
  priorAnswers?: string[];
  /** Already-parsed model feedback (paste mode). */
  llmFeedback?: LlmFeedback;
  /** Ask the model directly (BYOK mode). */
  useLlm?: boolean;
}

export interface GradeOutcome {
  report: GradeReport;
  llmError?: string;
}

export async function gradeAnswer(req: GradeRequest): Promise<GradeOutcome> {
  const { task, passage, answer, settings, mode } = req;
  const warnings: string[] = [];

  const analysis = await runAnalysis(answer, { task, useWorker: settings.useWorker });

  const grammarResult = await checkGrammar(answer, {
    enabled: settings.languageTool,
    language: settings.languageVariant,
    baseUrl: settings.languageToolUrl,
  });
  if (grammarResult.note) warnings.push(grammarResult.note);

  const deterministic = gradeDeterministic({
    analysis,
    task,
    grammar: grammarResult.issues,
    languageToolUsed: grammarResult.source === "languagetool",
    priorAnswers: req.priorAnswers,
  });

  let llm = req.llmFeedback;
  let llmError: string | undefined;
  let modelInfo: string | undefined;
  let promptTokens: number | undefined;

  if (mode === "byok" && req.useLlm) {
    const outcome = await gradeWithLlm(
      {
        task,
        passage,
        answer,
        rubric: settings.rubric,
        analysis,
        grammar: grammarResult.issues,
        languageToolUsed: grammarResult.source === "languagetool",
      },
      settings.provider
    );
    modelInfo = outcome.modelInfo;
    promptTokens = outcome.promptTokens;
    warnings.push(...outcome.notes);
    if (outcome.ok && outcome.feedback) llm = outcome.feedback;
    else llmError = outcome.error ?? "The model did not return a usable grade.";
  }

  if (mode === "paste" && llm) {
    promptTokens = buildPrompt({
      task,
      passage,
      answer,
      rubric: settings.rubric,
      analysis,
      grammar: grammarResult.issues,
    }).tokens;
  }

  const report = mergeGrades({
    ids: { reportId: req.reportId, answerId: req.answerId, setId: req.setId, taskId: task.id },
    answer,
    task,
    rubric: settings.rubric,
    analysis,
    grammar: grammarResult.issues,
    deterministic,
    llm,
    mode,
    languageToolUsed: grammarResult.source === "languagetool",
    modelInfo,
    promptTokens,
    warnings,
  });

  return { report, llmError };
}

/** Text for the copy-paste flow, built from the same inputs the BYOK path uses. */
export async function buildPastePrompt(req: Omit<GradeRequest, "mode" | "useLlm" | "llmFeedback">): Promise<string> {
  const analysis = await runAnalysis(req.answer, { task: req.task, useWorker: req.settings.useWorker });
  const grammarResult = await checkGrammar(req.answer, {
    enabled: req.settings.languageTool,
    language: req.settings.languageVariant,
    baseUrl: req.settings.languageToolUrl,
  });
  return renderForClipboard({
    task: req.task,
    passage: req.passage,
    answer: req.answer,
    rubric: req.settings.rubric,
    analysis,
    grammar: grammarResult.issues,
    languageToolUsed: grammarResult.source === "languagetool",
  });
}