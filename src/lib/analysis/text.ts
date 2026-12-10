import type {
  CohesionAnalysis,
  ConnectiveFunction,
  LemmaStat,
  RawFeatures,
  RawToken,
  RepetitionAnalysis,
  SyntaxAnalysis,
} from "../types";
import { isWord } from "../nlp/features";

/**
 * Repetition, syntax and cohesion analysis — all deterministic, all auditable.
 * Every number here is a pure function of the token stream, so the same answer
 * always scores the same and a score can always be explained.
 */

const CONTENT_POS = new Set(["NOUN", "VERB", "ADJ", "PROPN"]);
const COARSE: Record<string, string> = {
  NOUN: "N",
  PROPN: "N",
  VERB: "V",
  AUX: "V",
  ADJ: "A",
  ADV: "D",
  PRON: "P",
  DET: "T",
  ADP: "I",
  CCONJ: "C",
  SCONJ: "C",
  PART: "X",
  NUM: "M",
};

export function wordTokens(tokens: RawToken[]): RawToken[] {
  return tokens.filter(isWord);
}

/* ------------------------------------------------------------------ */
/* Repetition                                                          */
/* ------------------------------------------------------------------ */

/** Moving-average type/token ratio: comparable across texts of different length. */
export function mattr(tokens: RawToken[], rawWindow = 50): number {
  const words = wordTokens(tokens).map((t) => t.lemma || t.v.toLowerCase());
  if (words.length === 0) return 0;
  const window = Math.min(rawWindow, words.length);
  if (words.length <= window) return new Set(words).size / words.length;
  let sum = 0;
  let count = 0;
  for (let i = 0; i + window <= words.length; i++) {
    sum += new Set(words.slice(i, i + window)).size / window;
    count++;
  }
  return count > 0 ? sum / count : 0;
}

export function lemmaStats(tokens: RawToken[]): LemmaStat[] {
  const map = new Map<string, { count: number; forms: Set<string> }>();
  for (const t of tokens) {
    if (!isWord(t) || t.stop) continue;
    const key = t.lemma || t.v.toLowerCase();
    const entry = map.get(key) ?? { count: 0, forms: new Set<string>() };
    entry.count++;
    entry.forms.add(t.v);
    map.set(key, entry);
  }
  return [...map.entries()]
    .map(([lemma, v]) => ({ lemma, count: v.count, forms: [...v.forms].slice(0, 4) }))
    .sort((a, b) => b.count - a.count || a.lemma.localeCompare(b.lemma));
}

function ngramRepeats(tokens: RawToken[], n = 3, limit = 5): { text: string; count: number }[] {
  const words = tokens.filter((t) => isWord(t) && !t.stop).map((t) => t.lemma || t.v.toLowerCase());
  const counts = new Map<string, number>();
  for (let i = 0; i + n <= words.length; i++) {
    const gram = words.slice(i, i + n).join(" ");
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, c]) => c > 1)
    .map(([text, count]) => ({ text, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

export function analyseRepetition(features: RawFeatures): RepetitionAnalysis {
  const words = wordTokens(features.tokens);
  const content = words.filter((t) => CONTENT_POS.has(t.pos) && !t.stop);
  const stats = lemmaStats(features.tokens);
  const threshold = words.length < 60 ? 2 : 3;
  const crutch = stats.filter((s) => s.count >= threshold).slice(0, 6);

  const openings = features.sentences
    .map((s) => s.tokens.find((t) => isWord(t))?.v.toLowerCase())
    .filter((w): w is string => Boolean(w));
  const openingCounts = new Map<string, number>();
  for (const w of openings) openingCounts.set(w, (openingCounts.get(w) ?? 0) + 1);

  const uniqueLemmas = new Set(words.map((t) => t.lemma || t.v.toLowerCase())).size;

  return {
    tokens: words.length,
    contentTokens: content.length,
    types: uniqueLemmas,
    ttr: words.length ? uniqueLemmas / words.length : 0,
    mattr: mattr(features.tokens),
    topContent: stats.slice(0, 8),
    crutchWords: crutch,
    repeatedNgrams: ngramRepeats(features.tokens),
    repeatedOpenings: [...openingCounts.entries()]
      .filter(([, c]) => c > 1)
      .map(([word, count]) => ({ word, count }))
      .sort((a, b) => b.count - a.count),
    openingVariety: openings.length ? new Set(openings).size / openings.length : 0,
  };
}

/* ------------------------------------------------------------------ */
/* Syntax                                                              */
/* ------------------------------------------------------------------ */

const IRREGULAR_PARTICIPLES = new Set([
  "made", "given", "taken", "seen", "known", "shown", "told", "held", "written", "built",
  "done", "found", "left", "kept", "brought", "caught", "sent", "thought", "understood",
  "chosen", "driven", "spoken", "broken", "forgotten", "hidden", "set", "put", "read", "hit",
]);

const BE_FORMS = new Set(["be", "been", "is", "are", "was", "were", "being", "am", "get", "gets", "got"]);
const CLAUSE_MARKERS = new Set([
  "that", "which", "who", "whom", "whose", "although", "though", "while", "whereas", "because",
  "since", "if", "unless", "when", "whenever", "after", "before", "as", "where", "so", "than",
]);
const NOMINAL_SUFFIXES = ["tion", "sion", "ment", "ness", "ity", "ance", "ence", "ism", "ship"];

function lengthBucket(words: number): string {
  if (words <= 8) return "1–8";
  if (words <= 15) return "9–15";
  if (words <= 25) return "16–25";
  if (words <= 40) return "26–40";
  return "41+";
}

function openingClass(tokens: RawToken[]): string {
  const first = tokens.find((t) => isWord(t));
  if (!first) return "?";
  const coarse = COARSE[first.pos] ?? "X";
  if (first.pos === "ADV") return "ADV-opener";
  if (first.pos === "ADP") return "PP-opener";
  if (first.v.toLowerCase() === "there") return "there-opener";
  if (first.v.toLowerCase() === "it") return "it-opener";
  return coarse;
}

function isPassiveAt(tokens: RawToken[], i: number): string | null {
  const t = tokens[i];
  if (!t || t.pos !== "AUX") return null;
  if (!BE_FORMS.has(t.lemma.toLowerCase())) return null;
  for (let k = i + 1; k < Math.min(i + 4, tokens.length); k++) {
    const next = tokens[k];
    if (!next) continue;
    if (next.pos === "ADV" || next.pos === "PART") continue;
    if (next.pos === "VERB") {
      const surface = next.v.toLowerCase();
      const looksParticiple = surface.endsWith("ed") || surface.endsWith("en") || IRREGULAR_PARTICIPLES.has(surface);
      if (looksParticiple) return t.v;
    }
    break;
  }
  return null;
}

export function analyseSyntax(features: RawFeatures): SyntaxAnalysis {
  const sentenceWordCounts = features.sentences.map((s) => wordTokens(s.tokens).length);
  const n = sentenceWordCounts.length;
  const avg = n ? sentenceWordCounts.reduce((a, b) => a + b, 0) / n : 0;
  const variance = n ? sentenceWordCounts.reduce((a, b) => a + (b - avg) ** 2, 0) / n : 0;

  const buckets = new Map<string, number>();
  for (const c of sentenceWordCounts) {
    const key = lengthBucket(c);
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }

  const skeletons = new Map<string, { count: number; example: string }>();
  const passives: { text: string; marker: string }[] = [];
  const nominalisations = new Set<string>();
  const fragments: string[] = [];
  let clauseMarkers = 0;

  for (const s of features.sentences) {
    const words = wordTokens(s.tokens);
    const verbs = words.filter((t) => t.pos === "VERB" || t.pos === "AUX").length;
    const signature = `${openingClass(s.tokens)}|V${Math.min(verbs, 5)}|${lengthBucket(words.length)}`;
    const existing = skeletons.get(signature) ?? { count: 0, example: s.text };
    skeletons.set(signature, { count: existing.count + 1, example: existing.example });

    for (let i = 0; i < s.tokens.length; i++) {
      const marker = isPassiveAt(s.tokens, i);
      if (marker) passives.push({ text: s.text.trim(), marker });
    }
    for (const w of words) {
      const low = w.v.toLowerCase();
      if (NOMINAL_SUFFIXES.some((suf) => low.endsWith(suf)) && low.length > 6) nominalisations.add(low);
      if (CLAUSE_MARKERS.has(low)) clauseMarkers++;
    }
    if (words.length > 3 && verbs === 0) fragments.push(s.text.trim());
  }

  const longest = features.sentences.reduce<{ text: string; words: number }>(
    (best, s) => {
      const c = wordTokens(s.tokens).length;
      return c > best.words ? { text: s.text.trim(), words: c } : best;
    },
    { text: "", words: 0 }
  );

  return {
    sentences: n,
    avgWords: round1(avg),
    stdevWords: round1(Math.sqrt(variance)),
    histogram: [...buckets.entries()].map(([bucket, count]) => ({ bucket, count })),
    skeletons: [...skeletons.entries()]
      .map(([signature, v]) => ({ signature, count: v.count, example: v.example }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
    longestSentence: longest,
    passives: passives.slice(0, 8),
    nominalisations: [...nominalisations].slice(0, 12),
    clauseMarkers,
    fragments: fragments.slice(0, 5),
  };
}

export function round1(x: number): number {
  return Math.round(x * 10) / 10;
}

/* ------------------------------------------------------------------ */
/* Cohesion                                                            */
/* ------------------------------------------------------------------ */

export const CONNECTIVES: Record<ConnectiveFunction, string[]> = {
  addition: ["moreover", "furthermore", "besides", "additionally", "in addition", "likewise", "similarly", "also"],
  contrast: ["however", "nevertheless", "nonetheless", "conversely", "whereas", "while", "in contrast", "on the other hand", "yet", "instead"],
  cause: ["because", "since", "as", "due to", "owing to", "on account of", "thereby"],
  concession: ["although", "though", "even though", "despite", "in spite of", "admittedly", "granted", "whilst"],
  result: ["therefore", "thus", "consequently", "hence", "accordingly", "as a result", "so that"],
  example: ["for instance", "for example", "such as", "namely", "to illustrate", "e.g."],
  sequence: ["first", "firstly", "second", "secondly", "finally", "lastly", "then", "next", "subsequently"],
};

const ALL_CONNECTIVES: { phrase: string; fn: ConnectiveFunction }[] = Object.entries(CONNECTIVES).flatMap(([fn, list]) =>
  list.map((phrase) => ({ phrase, fn: fn as ConnectiveFunction }))
).sort((a, b) => b.phrase.length - a.phrase.length);

const REQUIRED_FUNCTIONS: ConnectiveFunction[] = ["contrast", "cause", "concession", "result", "example"];

export function findConnectives(text: string): { word: string; fn: ConnectiveFunction; count: number }[] {
  const haystack = ` ${text.toLowerCase().replace(/\s+/g, " ")} `;
  const used = new Map<string, { fn: ConnectiveFunction; count: number }>();
  for (const { phrase, fn } of ALL_CONNECTIVES) {
    // Word-boundary-ish match that tolerates the comma that usually follows.
    const pattern = new RegExp(`(?<![a-z])${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z])`, "g");
    const matches = haystack.match(pattern);
    if (!matches) continue;
    const prev = used.get(phrase);
    used.set(phrase, { fn, count: (prev?.count ?? 0) + matches.length });
  }
  return [...used.entries()]
    .map(([word, v]) => ({ word, fn: v.fn, count: v.count }))
    .sort((a, b) => b.count - a.count);
}

export function analyseCohesion(features: RawFeatures, rawText: string): CohesionAnalysis {
  const connectives = findConnectives(rawText);
  const usedFunctions = [...new Set(connectives.map((c) => c.fn))];
  const sentences = Math.max(features.sentences.length, 1);
  const pronouns = features.tokens.filter((t) => t.pos === "PRON").length;
  const demonstratives = features.tokens.filter((t) => ["this", "that", "these", "those"].includes(t.lemma)).length;

  return {
    connectives,
    connectiveDensity: round1(connectives.reduce((a, c) => a + c.count, 0) / sentences),
    usedFunctions,
    missingFunctions: REQUIRED_FUNCTIONS.filter((f) => !usedFunctions.includes(f)),
    pronouns,
    demonstratives,
    paragraphs: rawText.trim().split(/\n\s*\n/).filter(Boolean).length || 1,
  };
}
