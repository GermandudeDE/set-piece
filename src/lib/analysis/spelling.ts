import type { RawToken, SpellingIssue } from "../types";
import { isWord } from "../nlp/features";
import { AMERICANISMS } from "./style";

/**
 * Offline spelling via nspell + the British dictionary shipped in /public/dict.
 * nspell only accepts strings (not Uint8Array), so the files are decoded first.
 * If the assets are missing or fetch fails, spelling is silently skipped —
 * grammar still comes from LanguageTool when it is enabled.
 */

type Speller = { correct(word: string): boolean; suggest(word: string): string[] };

let spellerPromise: Promise<Speller | null> | null = null;

export function resetSpeller(): void {
  spellerPromise = null;
}

async function loadSpeller(): Promise<Speller | null> {
  if (spellerPromise) return spellerPromise;
  spellerPromise = (async () => {
    try {
      if (typeof fetch !== "function" || typeof document === "undefined") return null;
      const base = document.baseURI;
      const [affRes, dicRes] = await Promise.all([
        fetch(new URL("dict/en-GB.aff", base).href),
        fetch(new URL("dict/en-GB.dic", base).href),
      ]);
      if (!affRes.ok || !dicRes.ok) return null;
      const [aff, dic] = await Promise.all([affRes.text(), dicRes.text()]);
      const nspell = (await import("nspell")).default as unknown as (a: string, d: string) => Speller;
      return nspell(aff, dic);
    } catch {
      return null;
    }
  })();
  return spellerPromise;
}

/** Terms the dictionary lacks but an English LK answer legitimately contains. */
const ALLOW = new Set([
  "shakespearean", "shakespeare", "macbeth", "orwell", "orwellian", "dystopian", "dystopia",
  "newspeak", "postcolonial", "postcolonialism", "globalisation", "globalised", "american",
  "abitur", "hessen", "gatsby", "ai", "algorithm", "algorithms", "surveillance", "narrator",
  "narrative", "protagonist", "metaphor", "metaphorical", "symbolism", "soliloquy",
  "characterisation", "foreshadowing", "juxtaposition", "motif", "motifs", "exmachina",
]);

const CLEAN = /^[a-z][a-z'-]*$/;

export async function spellCheck(tokens: RawToken[], opts?: { enabled?: boolean }): Promise<SpellingIssue[]> {
  if (opts?.enabled === false) return [];
  const speller = await loadSpeller();
  if (!speller) return [];

  const issues = new Map<string, SpellingIssue>();
  for (const t of tokens) {
    if (!isWord(t) || t.pos === "PROPN") continue;
    const surface = t.v.trim();
    const low = surface.toLowerCase();
    if (low.length < 3 || !CLEAN.test(low) || ALLOW.has(low)) continue;
    if (issues.has(low)) continue;

    if (AMERICANISMS[low]) {
      issues.set(low, { word: surface, suggestions: [AMERICANISMS[low] as string], britishForm: AMERICANISMS[low] as string });
      continue;
    }
    if (speller.correct(low) || speller.correct(surface)) continue;

    const suggestions = speller.suggest(low).slice(0, 3);
    issues.set(low, { word: surface, suggestions });
    if (issues.size >= 12) break;
  }
  return [...issues.values()];
}