import type { RawFeatures, RawSentence, RawToken } from "../types";

/**
 * wink-nlp is loaded lazily (it ships a ~1 MB model) and only ever through this
 * module. `computeFeatures` is a pure function of (nlp, text) so it can be unit
 * tested in Node exactly as it runs in the browser worker.
 */

type WinkNlp = {
  its: Record<string, unknown> & { value: unknown; pos: unknown; lemma: unknown; type: unknown; stopWordFlag: unknown; readabilityStats: unknown };
  readDoc(text: string): WinkDoc;
};

type WinkCollection = {
  out(its?: unknown): unknown[];
  itemAt(i: number): WinkItem;
  each(fn: (item: WinkItem, index: number) => void): void;
  length(): number;
};

type WinkItem = {
  out(its?: unknown): unknown;
  tokens(): WinkCollection;
};

type WinkDoc = WinkItem & {
  sentences(): WinkCollection;
  tokens(): WinkCollection;
};

let nlpPromise: Promise<WinkNlp> | undefined;

export function loadNlp(): Promise<WinkNlp> {
  if (!nlpPromise) {
    nlpPromise = (async () => {
      const [wink, model] = await Promise.all([import("wink-nlp"), import("wink-eng-lite-web-model")]);
      const factory = (wink as unknown as { default: (m: unknown) => WinkNlp }).default;
      return factory((model as unknown as { default: unknown }).default);
    })();
  }
  return nlpPromise;
}

const str = (v: unknown): string => (typeof v === "string" ? v : String(v ?? ""));

/** Words only: drops punctuation, symbols and whitespace tokens. */
export function isWord(t: RawToken): boolean {
  return t.type === "word" || t.type === "number";
}

export function computeFeatures(nlp: WinkNlp, text: string): RawFeatures {
  const its = nlp.its;
  const doc = nlp.readDoc(text);

  const sentences: RawSentence[] = [];
  const sentenceTexts = doc.sentences().out(its.value).map(str);

  // Per-sentence tokens. If a sentence item cannot be tokenised (defensive:
  // model edge case), fall back to one bucket so analysis degrades, not crashes.
  for (let i = 0; i < sentenceTexts.length; i++) {
    const textOfSentence = sentenceTexts[i] as string;
    let tokens: RawToken[] = [];
    try {
      const s = doc.sentences().itemAt(i);
      const coll = s.tokens();
      const vals = coll.out(its.value).map(str);
      const pos = coll.out(its.pos).map(str);
      const lemma = coll.out(its.lemma).map(str);
      const type = coll.out(its.type).map(str);
      const stop = coll.out(its.stopWordFlag).map(Boolean);
      tokens = vals.map((v, k) => ({
        v,
        pos: pos[k] ?? "",
        lemma: lemma[k] ?? v.toLowerCase(),
        type: type[k] ?? "word",
        stop: stop[k] ?? false,
      }));
    } catch {
      tokens = textOfSentence
        .split(/\s+/)
        .filter(Boolean)
        .map((v) => ({ v, pos: "", lemma: v.toLowerCase().replace(/[^\p{L}\p{N}']/gu, ""), type: "word", stop: false }));
    }
    sentences.push({ text: textOfSentence, tokens });
  }

  const allTokens = doc.tokens();
  const vals = allTokens.out(its.value).map(str);
  const pos = allTokens.out(its.pos).map(str);
  const lemma = allTokens.out(its.lemma).map(str);
  const type = allTokens.out(its.type).map(str);
  const stop = allTokens.out(its.stopWordFlag).map(Boolean);
  const tokens: RawToken[] = vals.map((v, k) => ({
    v,
    pos: pos[k] ?? "",
    lemma: lemma[k] ?? v.toLowerCase(),
    type: type[k] ?? "word",
    stop: stop[k] ?? false,
  }));

  let fres = 0;
  let complexWords = 0;
  let numWords = tokens.filter(isWord).length;
  let numSentences = Math.max(sentences.length, 1);
  try {
    const stats = doc.out(its.readabilityStats) as {
      fres?: number;
      numOfComplexWords?: number;
      numOfWords?: number;
      numOfSentences?: number;
    };
    fres = Number(stats?.fres ?? 0) || 0;
    complexWords = Number(stats?.numOfComplexWords ?? 0) || 0;
    numWords = Number(stats?.numOfWords ?? numWords) || numWords;
    numSentences = Number(stats?.numOfSentences ?? numSentences) || numSentences;
  } catch {
    /* readability is optional */
  }

  return { text, tokens, sentences, fres, complexWords, numWords, numSentences };
}

/** Sentence spans used by the UI to show which part of a passage is in play. */
export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z"'“”‘’(])/u)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}
