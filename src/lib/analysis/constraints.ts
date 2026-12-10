import type { ConstraintCheck, RawFeatures, TaskSpec } from "../types";
import { isWord } from "../nlp/features";
import { findConnectives } from "./text";

/**
 * Task constraints are what make offline scoring honest: the answer either
 * keeps the word limit and the required relation, or it does not. Hard checks
 * cannot be argued away by an LLM later (see grade/merge.ts).
 */

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const SUBORDINATE_OPENERS = ["although", "though", "while", "as", "even though", "when", "if", "because", "since", "despite", "after", "before", "unless"];

export function checkConstraints(rawText: string, features: RawFeatures, task?: TaskSpec): ConstraintCheck[] {
  const checks: ConstraintCheck[] = [];
  const text = rawText.trim();
  const words = features.tokens.filter(isWord).length;
  const sentences = features.sentences.length;
  const haystack = ` ${text.toLowerCase().replace(/\s+/g, " ")} `;

  if (!task) {
    checks.push({
      id: "nonempty",
      label: "Answer present",
      ok: text.length > 0,
      detail: text.length > 0 ? `${words} words` : "Nothing written yet",
      severity: "hard",
    });
    return checks;
  }

  const c = task.constraints;

  if (c.maxWords) {
    checks.push({
      id: "maxWords",
      label: `At most ${c.maxWords} words`,
      ok: words <= c.maxWords && words > 0,
      detail: `${words} / ${c.maxWords} words`,
      severity: "hard",
    });
  }

  if (c.minWords) {
    checks.push({
      id: "minWords",
      label: `At least ${c.minWords} words`,
      ok: words >= c.minWords,
      detail: `${words} / ${c.minWords} words`,
      severity: "hard",
    });
  }

  if (c.sentenceCount) {
    checks.push({
      id: "sentenceCount",
      label: `Exactly ${c.sentenceCount} sentence${c.sentenceCount === 1 ? "" : "s"}`,
      ok: sentences === c.sentenceCount,
      detail: `${sentences} sentence${sentences === 1 ? "" : "s"}`,
      severity: "hard",
    });
  }

  if (c.bannedWords?.length) {
    const hits = c.bannedWords.filter((banned) => {
      const low = banned.toLowerCase().trim();
      if (!low) return false;
      const inText = new RegExp(`(?<![a-z])${escapeRe(low)}(?![a-z])`, "i").test(haystack);
      if (inText) return true;
      return features.tokens.some((t) => isWord(t) && (t.v.toLowerCase() === low || t.lemma.toLowerCase() === low));
    });
    checks.push({
      id: "bannedWords",
      label: "Avoid the flagged words",
      ok: hits.length === 0,
      detail: hits.length ? `used: ${hits.join(", ")}` : "none used",
      severity: "hard",
    });
  }

  if (c.requiredConnectives?.length) {
    const present = new Set(findConnectives(rawText).map((x) => x.word.toLowerCase()));
    const required = c.requiredConnectives.map((s) => s.toLowerCase());
    const hit = required.filter((r) => present.has(r) || haystack.includes(` ${r} `));
    checks.push({
      id: "requiredConnective",
      label: "Use a linking word that does the job",
      ok: hit.length > 0,
      detail: hit.length ? `used: ${hit.join(", ")}` : `needs one of: ${c.requiredConnectives.slice(0, 5).join(" / ")}`,
      severity: "hard",
    });
  }

  if (c.preserveLemmas?.length) {
    const forms = new Set<string>();
    for (const t of features.tokens.filter(isWord)) {
      forms.add(t.lemma.toLowerCase());
      forms.add(t.v.toLowerCase());
    }
    // Prefix-tolerant: "argue" should match "argued"/"argument" in a summary.
    const isKept = (target: string): boolean => {
      const low = target.toLowerCase();
      if (forms.has(low)) return true;
      const stem = low.slice(0, Math.min(5, Math.max(4, low.length)));
      for (const f of forms) if (f.startsWith(stem)) return true;
      return false;
    };
    const kept = c.preserveLemmas.filter(isKept);
    const missing = c.preserveLemmas.filter((l) => !isKept(l));
    const ratio = c.preserveLemmas.length ? kept.length / c.preserveLemmas.length : 1;
    checks.push({
      id: "preserve",
      label: "Keep the key content",
      ok: ratio >= 0.6,
      detail: `kept ${kept.length}/${c.preserveLemmas.length} key terms${missing.length ? ` (missing: ${missing.slice(0, 4).join(", ")})` : ""}`,
      severity: "soft",
    });
  }

  if (c.distinctOpenings) {
    const openings = features.sentences
      .map((s) => s.tokens.find((t) => isWord(t))?.v.toLowerCase())
      .filter((w): w is string => Boolean(w));
    const seen = new Set<string>();
    const dupes: string[] = [];
    for (const w of openings) {
      if (seen.has(w)) dupes.push(w);
      seen.add(w);
    }
    checks.push({
      id: "distinctOpenings",
      label: "No two sentences open alike",
      ok: dupes.length === 0,
      detail: dupes.length ? `repeated opening: ${[...new Set(dupes)].join(", ")}` : `${seen.size} distinct openings`,
      severity: "hard",
    });
  }

  if (task.kind === "variety") {
    const hasSubordinate = features.sentences.some((s) => {
      const first = s.tokens.find((t) => isWord(t))?.v.toLowerCase() ?? "";
      return SUBORDINATE_OPENERS.includes(first);
    });
    checks.push({
      id: "subordinateOpener",
      label: "One sentence opens with a subordinate clause",
      ok: hasSubordinate,
      detail: hasSubordinate ? "found" : "no 'Although/While/As…' opening",
      severity: "soft",
    });
  }

  if (text.length === 0) {
    checks.push({ id: "nonempty", label: "Answer present", ok: false, detail: "Nothing written yet", severity: "hard" });
  }

  return checks;
}