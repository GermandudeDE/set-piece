import type { RawFeatures, RawToken, StyleAnalysis } from "../types";
import { isWord } from "../nlp/features";
import { round1 } from "./text";

/**
 * Style checks that can be done without an LLM: wordiness, clichés, adverb
 * density, contractions, readability, and American spellings standing out in a
 * British-English answer.
 */

export const WORDINESS: Record<string, string> = {
  "in order to": "to",
  "due to the fact that": "because",
  "in spite of the fact that": "although",
  "the fact that": "that",
  "a lot of": "many / much",
  "at this point in time": "now",
  "in the near future": "soon",
  "it is important to note that": "(state it directly)",
  "as previously mentioned": "(cut)",
  "very unique": "unique",
  "absolutely essential": "essential",
  "completely destroyed": "destroyed",
  basically: "(cut)",
  actually: "(cut)",
  really: "(cut)",
  quite: "(cut)",
  somewhat: "(cut)",
  thing: "a specific noun",
  things: "specific nouns",
  stuff: "specific nouns",
};

export const CLICHES = [
  "at the end of the day",
  "in the modern world",
  "in today's society",
  "since the dawn of time",
  "last but not least",
  "a double-edged sword",
  "every coin has two sides",
  "the tip of the iceberg",
  "when all is said and done",
  "as we all know",
  "in this day and age",
  "the fact of the matter",
  "only time will tell",
  "a matter of life and death",
];

/** American → British. Used for both spelling hints and register warnings. */
export const AMERICANISMS: Record<string, string> = {
  color: "colour", colors: "colours", behavior: "behaviour", behaviors: "behaviours",
  favor: "favour", favorite: "favourite", honor: "honour", labor: "labour",
  neighbor: "neighbour", neighbours: "neighbours", rumor: "rumour", humor: "humour",
  endeavor: "endeavour", flavor: "flavour", harbor: "harbour", armor: "armour",
  center: "centre", theater: "theatre", meter: "metre", liter: "litre", fiber: "fibre",
  catalog: "catalogue", dialog: "dialogue", analog: "analogue", monolog: "monologue",
  traveling: "travelling", traveled: "travelled", canceled: "cancelled",
  canceling: "cancelling", modeled: "modelled", labeling: "labelling", jewelry: "jewellery",
  defense: "defence", offense: "offence", pretense: "pretence",
  gray: "grey", program: "programme", airplane: "aeroplane", tire: "tyre",
  plow: "plough", aluminum: "aluminium", mustache: "moustache",
  skeptical: "sceptical", maneuver: "manoeuvre", sulfur: "sulphur",
  organize: "organise", organized: "organised", realize: "realise", realized: "realised",
  recognize: "recognise", recognized: "recognised", analyze: "analyse", analyzed: "analysed",
  criticize: "criticise", criticized: "criticised", emphasize: "emphasise",
  emphasized: "emphasised", apologize: "apologise", generalize: "generalise",
  summarize: "summarise", characterized: "characterised", characterize: "characterise",
  symbolize: "symbolise", minimize: "minimise", maximize: "maximise",
  modernize: "modernise", normalize: "normalise", prioritize: "prioritise",
  utilize: "utilise", civilize: "civilise", memorize: "memorise", globalize: "globalise",
};

const NOMINAL = /(tion|sion|ment|ness|ity|ance|ence|ism)$/;
const ADVERB_EXCEPTIONS = new Set(["not", "n't", "too", "so", "as", "also", "only", "very"]);

function countPhrase(haystack: string, phrase: string): number {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?<![a-z])${escaped}(?![a-z])`, "g");
  return haystack.match(re)?.length ?? 0;
}

export function readabilityBand(fres: number): string {
  if (fres >= 80) return "easy";
  if (fres >= 70) return "fairly easy";
  if (fres >= 60) return "plain";
  if (fres >= 50) return "fairly difficult";
  if (fres >= 30) return "difficult";
  return "very difficult";
}

export function findAmericanisms(tokens: RawToken[]): { found: string; better: string }[] {
  const seen = new Set<string>();
  const out: { found: string; better: string }[] = [];
  for (const t of tokens) {
    if (!isWord(t) || t.pos === "PROPN") continue;
    const low = t.v.toLowerCase();
    const better = AMERICANISMS[low];
    if (better && !seen.has(low)) {
      seen.add(low);
      out.push({ found: t.v, better });
    }
  }
  return out;
}

export function analyseStyle(features: RawFeatures, rawText: string): StyleAnalysis {
  const words = features.tokens.filter(isWord);
  const lower = rawText.toLowerCase();

  const wordiness = Object.entries(WORDINESS)
    .map(([phrase, better]) => ({ word: phrase, count: countPhrase(lower, phrase), better }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const cliches = CLICHES.filter((c) => lower.includes(c));
  const adverbs = features.tokens.filter((t) => t.pos === "ADV" && !ADVERB_EXCEPTIONS.has(t.v.toLowerCase())).length;
  const contractions = (rawText.match(/\b\w+'(?:s|t|re|ve|ll|d|m)\b/gi) ?? []).length;
  const abstractNouns = words.filter((w) => NOMINAL.test(w.v.toLowerCase()) && w.v.length > 6).length;
  const perSentence = words.length / Math.max(features.numSentences, 1);
  const complexRatio = words.length ? features.complexWords / words.length : 0;
  const fog = round1(0.4 * (perSentence + 100 * complexRatio));

  return {
    fres: features.fres,
    fog,
    wordiness,
    cliches,
    adverbs,
    americanisms: findAmericanisms(features.tokens),
    contractions,
    abstractNouns,
    readabilityBand: readabilityBand(features.fres),
  };
}