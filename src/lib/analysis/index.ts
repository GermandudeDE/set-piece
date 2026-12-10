import type { AnalysisReport, TaskSpec } from "../types";
import { getFeatures } from "../nlp/analyzer";
import { analyseCohesion, analyseRepetition, analyseSyntax } from "./text";
import { analyseStyle } from "./style";
import { checkConstraints } from "./constraints";
import { spellCheck } from "./spelling";

export * from "./text";
export * from "./style";
export * from "./constraints";
export * from "./spelling";

export interface AnalysisOptions {
  task?: TaskSpec;
  useWorker?: boolean;
  spellcheck?: boolean;
}

/** One call, full deterministic report. Used by grading and by the live pad. */
export async function runAnalysis(text: string, opts: AnalysisOptions = {}): Promise<AnalysisReport> {
  const features = await getFeatures(text, { useWorker: opts.useWorker ?? true });
  const spelling = await spellCheck(features.tokens, { enabled: opts.spellcheck ?? true });

  return {
    words: features.numWords || features.tokens.length,
    sentences: features.sentences.length,
    chars: text.length,
    participation: analyseRepetition(features),
    syntax: analyseSyntax(features),
    cohesion: analyseCohesion(features, text),
    constraints: checkConstraints(text, features, opts.task),
    style: analyseStyle(features, text),
    spelling,
  };
}