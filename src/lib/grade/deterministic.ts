import type { AnalysisReport, GrammarIssue, TaskSpec } from "../types";

/**
 * Deterministic scoring. Every criterion below is a documented formula over the
 * analysis report, so a score can always be traced back to a number. Where the
 * formula can only see a proxy (content accuracy for a non-summary task), the
 * criterion says so and merge.ts lets the LLM take precedence there.
 */

export interface DeterministicGrade {
  scores: Record<string, number>;
  evidence: Record<string, string[]>;
  rationale: Record<string, string>;
  notes: string[];
}

const clamp = (x: number, min = 0, max = 10): number => Math.max(min, Math.min(max, x));
const r1 = (x: number): number => Math.round(x * 10) / 10;

function judgeFormality(task?: TaskSpec): "formal" | "informal" | "neutral" {
  if (!task || task.kind !== "register") return "neutral";
  const p = task.prompt.toLowerCase();
  if (p.includes("formal") || p.includes("academic")) return "formal";
  if (p.includes("spoken") || p.includes("debate")) return "informal";
  return "neutral";
}

/** Fraction of the task's key terms that survive in the answer (prefix-tolerant). */
export function coverage(answer: string, terms: string[]): number {
  if (terms.length === 0) return 1;
  const words = (answer.toLowerCase().match(/[a-z][a-z'-]+/g) ?? []);
  let kept = 0;
  for (const term of terms) {
    const low = term.toLowerCase();
    const stem = low.slice(0, Math.min(5, Math.max(4, low.length)));
    if (words.some((w) => w === low || w.startsWith(stem))) kept++;
  }
  return kept / terms.length;
}

export function gradeDeterministic(args: {
  analysis: AnalysisReport;
  task?: TaskSpec;
  grammar: GrammarIssue[];
  languageToolUsed: boolean;
  priorAnswers?: string[];
}): DeterministicGrade {
  const { analysis, task, grammar, languageToolUsed, priorAnswers = [] } = args;
  const { participation, syntax, cohesion, style } = analysis;
  const constraints = analysis.constraints;

  const scores: Record<string, number> = {};
  const evidence: Record<string, string[]> = {};
  const rationale: Record<string, string> = {};
  const notes: string[] = [];

  const empty = participation.tokens === 0;

  /* ---------------- task_fit: hard constraints decide ---------------- */
  const hardFails = constraints.filter((c) => c.severity === "hard" && !c.ok);
  const softFails = constraints.filter((c) => c.severity === "soft" && !c.ok);
  const taskFitBase = 10 - hardFails.length * 3 - softFails.length * 1;
  // A broken hard constraint belongs in the 3-5 band, so cap it there.
  const taskFitCapped = hardFails.length > 0 ? Math.min(taskFitBase, 6 - hardFails.length) : taskFitBase;
  scores.task_fit = empty ? 0 : clamp(taskFitCapped);
  evidence.task_fit = constraints.filter((c) => !c.ok).map((c) => `${c.label}: ${c.detail}`);
  rationale.task_fit = empty
    ? "Nothing submitted."
    : hardFails.length === 0
      ? "Every hard constraint of the task is met."
      : `${hardFails.length} hard constraint${hardFails.length === 1 ? "" : "s"} broken — this caps the score regardless of style.`;

  /* ---------------- content_accuracy ---------------- */
  const preserve = task?.constraints.preserveLemmas ?? [];
  if (empty) {
    scores.content_accuracy = 0;
    rationale.content_accuracy = "Nothing submitted.";
  } else if (preserve.length > 0) {
    // Coverage comes straight from the constraint checker; read it back.
    const ratio = (() => {
      const detail = constraints.find((c) => c.id === "preserve")?.detail ?? "";
      const m = detail.match(/kept (\d+)\/(\d+)/);
      if (!m) return 0.5;
      return Number(m[1]) / (Number(m[2]) || 1);
    })();
    scores.content_accuracy = clamp(3 + 7 * ratio);
    evidence.content_accuracy = [`key terms kept: ${Math.round(ratio * 100)}%`, ...(preserve.slice(0, 5))];
    rationale.content_accuracy = `Summary coverage proxy: ${Math.round(ratio * 100)}% of the passage's key terms survive.`;
  } else {
    // No measurable summary target: a conservative pass mark, corrected by the LLM.
    scores.content_accuracy = 6.5;
    evidence.content_accuracy = ["no key-term target for this task type — judged by the model when available"];
    rationale.content_accuracy = "Content accuracy is a conservative default here; this task type is judged by the model when a model is used.";
  }

  /* ---------------- structure ---------------- */
  let structure = 5;
  const density = cohesion.connectiveDensity;
  if (density >= 0.3 && density <= 1.6) structure += 1.5;
  else if (density > 2.5) structure -= 1.5;
  else if (density === 0) structure -= 1.5;
  if (cohesion.missingFunctions.length <= 2) structure += 0.75;
  if (syntax.sentences >= 2 && syntax.clauseMarkers / Math.max(syntax.sentences, 1) >= 0.4) structure += 0.75;
  if (task?.constraints.sentenceCount && syntax.sentences === task.constraints.sentenceCount) structure += 1;
  if (task?.constraints.distinctOpenings) {
    const distinct = constraints.find((c) => c.id === "distinctOpenings");
    structure += distinct?.ok ? 1 : -1.5;
  }
  scores.structure = clamp(empty ? 0 : structure);
  evidence.structure = [
    `linkers per sentence: ${density}`,
    `link functions missing: ${cohesion.missingFunctions.join(", ") || "none"}`,
    `subordinating markers: ${syntax.clauseMarkers}`,
  ];
  rationale.structure = `Organisation scored from explicit links (${density}/sentence), clause marking (${syntax.clauseMarkers}) and the required shape.`;

  /* ---------------- register ---------------- */
  const formality = judgeFormality(task);
  let register = 7;
  const americanisms = style.americanisms.length;
  if (americanisms > 0) register -= Math.min(2.5, americanisms);
  if (formality === "formal") {
    register -= Math.min(2, style.contractions * 0.75);
    if (/\byou\b/i.test(task?.prompt ?? "")) register -= 0;
  }
  if (formality === "informal" && style.contractions >= 1) register += 0.75;
  if (style.cliches.length >= 2) register -= 1;
  if (style.wordiness.length >= 3) register -= 0.75;
  scores.register = clamp(empty ? 0 : register);
  evidence.register = [
    ...(americanisms ? [`American spellings: ${style.americanisms.map((a) => `${a.found} → ${a.better}`).join(", ")}`] : []),
    ...(style.contractions ? [`contractions: ${style.contractions}`] : []),
    ...(style.cliches.length ? [`clichés: ${style.cliches.join(", ")}`] : []),
    ...(style.wordiness.length ? style.wordiness.map((w) => `wordy: "${w.word}" → ${w.better}`) : []),
  ];
  rationale.register = `Register judged ${formality}; British-English consistency and idiom checked.`;

  /* ---------------- variety ---------------- */
  const mattrScore = clamp((participation.mattr - 0.35) / 0.4, 0, 1);
  let variety = 2 + 8 * mattrScore;
  variety -= Math.min(2, Math.max(0, participation.crutchWords.length - 1) * 0.5);
  variety -= Math.min(2, participation.repeatedOpenings.reduce((a, o) => a + (o.count - 1), 0) * 0.5);
  const worstSkeleton = syntax.skeletons[0]?.count ?? 0;
  if (worstSkeleton >= 3) variety -= 2;
  else if (worstSkeleton === 2) variety -= 1;
  variety -= Math.min(1.5, participation.repeatedNgrams.length * 0.5);

  const setNotes: string[] = [];
  if (priorAnswers.length >= 2) {
    const openings = priorAnswers.map((a) => (a.trim().match(/^[A-Za-z']+/) ?? [""])[0].toLowerCase()).filter(Boolean);
    const counts = new Map<string, number>();
    for (const o of openings) counts.set(o, (counts.get(o) ?? 0) + 1);
    for (const [word, count] of counts) {
      if (count >= 3) setNotes.push(`you opened ${count} answers in this set with "${word}"`);
    }
    if (setNotes.length) variety -= 0.5;
  }
  scores.variety = clamp(empty ? 0 : variety, 0, 10);
  evidence.variety = [
    `type/token (moving average): ${r1(participation.mattr)}`,
    ...(participation.crutchWords.length ? [`repeated words: ${participation.crutchWords.slice(0, 5).map((c) => `${c.lemma} ×${c.count}`).join(", ")}`] : []),
    ...(participation.repeatedOpenings.length ? [`repeated openings: ${participation.repeatedOpenings.map((o) => `${o.word} ×${o.count}`).join(", ")}`] : []),
    ...(worstSkeleton >= 2 ? [`same sentence shape used ${worstSkeleton}× (${syntax.skeletons[0]?.signature})`] : []),
    ...setNotes,
  ];
  rationale.variety = "Variety scored from moving-average type/token ratio, repeated words, repeated openings and repeated sentence shapes.";

  /* ---------------- complexity ---------------- */
  const avg = syntax.avgWords;
  let complexity = 6;
  if (avg >= 12 && avg <= 28) complexity = 8;
  else if (avg >= 9 && avg < 12) complexity = 6.5;
  else if (avg > 28 && avg <= 36) complexity = 6.5;
  else if (avg < 9) complexity = 4.5;
  else complexity = 5.5;
  if (syntax.clauseMarkers / Math.max(syntax.sentences, 1) >= 0.5) complexity += 1;
  if (syntax.nominalisations.length >= 2 && syntax.nominalisations.length <= 8) complexity += 0.5;
  if (syntax.nominalisations.length > 8) complexity -= 0.75;
  if (syntax.stdevWords >= 4 && syntax.stdevWords <= 16) complexity += 0.5;
  if (syntax.fragments.length > 0) complexity -= 1.5;
  if (syntax.longestSentence.words > 55) complexity -= 1;
  scores.complexity = clamp(empty ? 0 : complexity);
  evidence.complexity = [
    `average sentence: ${avg} words (σ ${syntax.stdevWords})`,
    `longest sentence: ${syntax.longestSentence.words} words`,
    ...(syntax.fragments.length ? [`possible fragments: ${syntax.fragments.length}`] : []),
  ];
  rationale.complexity = `Complexity banded for LK level: average sentence ${avg} words, σ ${syntax.stdevWords}, ${syntax.clauseMarkers} clause markers.`;

  /* ---------------- accuracy ---------------- */
  const weightOf = (i: GrammarIssue): number =>
    i.category === "grammar" ? 1 : i.category === "spelling" ? 0.8 : i.category === "punctuation" ? 0.6 : 0.35;
  const weightedErrors = grammar.reduce((a, i) => a + weightOf(i), 0);
  // A 15-word drill must not be judged on the same denominator as a 200-word answer,
  // so the rate is computed against a 40-token floor.
  const effectiveTokens = Math.max(participation.tokens, 40);
  const rate = weightedErrors > 0 ? (weightedErrors / effectiveTokens) * 100 : 0;
  const ceiling = languageToolUsed ? 10 : 8;
  const byRate = 10 - 1.0 * rate;
  const byCount = weightedErrors >= 8 ? 2 : weightedErrors >= 4 ? 4 : 10;
  scores.accuracy = empty ? 0 : clamp(Math.min(ceiling, byRate, byCount), 0, 10);
  evidence.accuracy = [
    `${grammar.length} finding${grammar.length === 1 ? "" : "s"} (${r1(rate)} weighted per 100 words)`,
    ...(grammar.slice(0, 4).map((g) => `${g.ruleId}: ${g.snippet}`)),
  ];
  rationale.accuracy = languageToolUsed
    ? `Errors counted from LanguageTool findings (${grammar.length}), normalised per 100 words and softened by absolute count for short answers.`
    : `Only offline rules were available, so this score is capped at 8/10 (${grammar.length} findings).`;

  if (!languageToolUsed) notes.push("Grammar checked with offline rules only — enable LanguageTool for a full spelling/grammar pass.");

  return { scores, evidence, rationale, notes };
}