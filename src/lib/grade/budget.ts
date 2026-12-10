import type { AnalysisReport, GrammarIssue } from "../types";

/**
 * Context discipline. Grading is a single stateless call: nothing from earlier
 * tasks is ever sent, the answer is clipped first, and the whole prompt is
 * measured before it leaves the app.
 */

export const INPUT_TOKEN_BUDGET = 2400;
export const OUTPUT_TOKEN_BUDGET = 900;
export const ANSWER_TOKEN_CAP = 420;

/** Deliberately rough (chars/3.8) — good enough to keep a prompt small. */
export function estimateTokens(text: string): number {
  return Math.ceil(String(text ?? "").length / 3.8) + 2;
}

export function clipToTokens(text: string, maxTokens: number): { text: string; truncated: boolean } {
  if (estimateTokens(text) <= maxTokens) return { text, truncated: false };
  const chars = Math.max(0, Math.floor(maxTokens * 3.8) - 16);
  return { text: `${text.slice(0, chars).trimEnd()} …[clipped]`, truncated: true };
}

export function grammarFacts(grammar: GrammarIssue[], limit = 10): string[] {
  return grammar.slice(0, limit).map((g) => `${g.ruleId} (${g.category}): "${g.snippet}" — ${g.message}`);
}

export function analysisFacts(analysis: AnalysisReport): string[] {
  const facts: string[] = [];
  facts.push(`${analysis.words} words, ${analysis.sentences} sentences, average ${analysis.syntax.avgWords} words per sentence (σ ${analysis.syntax.stdevWords}).`);
  const top = analysis.participation.topContent.slice(0, 5).map((c) => `${c.lemma} ×${c.count}`);
  if (top.length) facts.push(`Most repeated content words: ${top.join(", ")}.`);
  if (analysis.participation.repeatedOpenings.length) {
    facts.push(`Repeated sentence openings: ${analysis.participation.repeatedOpenings.map((o) => `${o.word} ×${o.count}`).join(", ")}.`);
  }
  if (analysis.participation.repeatedNgrams.length) {
    facts.push(`Repeated word groups: ${analysis.participation.repeatedNgrams.map((n) => `"${n.text}" ×${n.count}`).join(", ")}.`);
  }
  facts.push(`Moving-average type/token ratio: ${Math.round(analysis.participation.mattr * 100) / 100}.`);
  if (analysis.syntax.skeletons[0] && analysis.syntax.skeletons[0].count > 1) {
    facts.push(`Most common sentence shape: ${analysis.syntax.skeletons[0].signature} used ${analysis.syntax.skeletons[0].count}×.`);
  }
  if (analysis.style.americanisms.length) {
    facts.push(`American spellings: ${analysis.style.americanisms.map((a) => `${a.found} → ${a.better}`).join(", ")}.`);
  }
  if (analysis.style.cliches.length) facts.push(`Clichés found: ${analysis.style.cliches.join("; ")}.`);
  if (analysis.constraints.length) {
    facts.push(`Constraints: ${analysis.constraints.map((c) => `${c.label} ${c.ok ? "OK" : "BROKEN"} (${c.detail})`).join("; ")}.`);
  }
  return facts;
}