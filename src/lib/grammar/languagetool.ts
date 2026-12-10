import type { GrammarIssue } from "../types";

/**
 * Real grammar checking, two ways:
 *  - the free LanguageTool web API (CORS-open, no key, rate-limited), or
 *  - a local LanguageTool server, if the user runs one.
 * When neither is available the offline rule set below still catches the
 * mechanical slips an examiner circles first.
 */

export interface GrammarOptions {
  enabled: boolean;
  language?: "en-GB" | "en-US";
  baseUrl?: string;
  level?: "default" | "picky";
  signal?: AbortSignal;
}

export interface GrammarResult {
  issues: GrammarIssue[];
  ok: boolean;
  source: "languagetool" | "offline";
  note?: string;
  rateLimited?: boolean;
}

const PUBLIC_URL = "https://api.languagetool.org/v2/check";
const MAX_CHARS = 18_000;

function classify(ruleCategory: string, issueType: string): GrammarIssue["category"] {
  const c = `${ruleCategory} ${issueType}`.toLowerCase();
  if (c.includes("punct")) return "punctuation";
  if (c.includes("typo") || c.includes("misspell") || c.includes("spell")) return "spelling";
  if (c.includes("grammar") || c.includes("agreement") || c.includes("tense")) return "grammar";
  if (c.includes("style") || c.includes("register") || c.includes("redundan") || c.includes("plain") || c.includes("american") || c.includes("locale")) return "style";
  if (c.includes("typograph") || c.includes("whitespace") || c.includes("format")) return "typography";
  return "other";
}

interface LtMatch {
  message: string;
  offset: number;
  length: number;
  replacements?: { value: string }[];
  rule?: { id?: string; issueType?: string; category?: { id?: string; name?: string } };
}

export const offlineRules = (text: string): GrammarIssue[] => {
  const issues: GrammarIssue[] = [];
  const push = (ruleId: string, message: string, offset: number, length: number, category: GrammarIssue["category"]) => {
    issues.push({
      id: `${ruleId}-${offset}`,
      ruleId,
      message,
      category,
      offset,
      length,
      snippet: text.slice(offset, offset + length),
      suggestions: [],
      source: "offline",
    });
  };

  const patterns: { re: RegExp; ruleId: string; message: string; category: GrammarIssue["category"] }[] = [
    { re: /  +/g, ruleId: "DOUBLE_SPACE", message: "Two spaces where one belongs.", category: "typography" },
    { re: /\s+[,.;:!?]/g, ruleId: "SPACE_BEFORE_PUNCT", message: "Space before punctuation.", category: "punctuation" },
    { re: /[,;:][^\s\d]/g, ruleId: "NO_SPACE_AFTER_PUNCT", message: "Missing space after punctuation.", category: "punctuation" },
    { re: /\b(\w+)\s+\1\b/gi, ruleId: "REPEATED_WORD", message: "A word is repeated.", category: "grammar" },
    { re: /\bi\b/g, ruleId: "LOWERCASE_I", message: "The pronoun 'I' is capitalised.", category: "grammar" },
  ];

  for (const p of patterns) {
    let m: RegExpExecArray | null;
    const re = new RegExp(p.re.source, p.re.flags);
    while ((m = re.exec(text)) !== null) {
      if (p.ruleId === "LOWERCASE_I" && /[A-Za-z]/.test(text[m.index - 1] ?? "")) continue;
      push(p.ruleId, p.message, m.index, Math.max(1, m[0].length), p.category);
      if (issues.length > 40) break;
    }
  }

  const trimmed = text.trimEnd();
  if (trimmed.length > 0 && !/[.!?…"')\]]$/.test(trimmed)) {
    push("NO_FINAL_PUNCT", "The text does not end with punctuation.", Math.max(0, trimmed.length - 1), 1, "punctuation");
  }

  const sentences = trimmed.split(/(?<=[.!?])\s+/);
  let cursor = 0;
  for (const s of sentences) {
    const first = s.trim().charAt(0);
    if (first && /[a-z]/.test(first)) push("LOWERCASE_SENTENCE_START", "Sentence starts with a lower-case letter.", cursor, 1, "grammar");
    cursor += s.length + 1;
  }

  return issues.sort((a, b) => a.offset - b.offset);
};

export async function checkGrammar(text: string, opts: GrammarOptions): Promise<GrammarResult> {
  const offline = offlineRules(text);
  if (!opts.enabled) {
    return { issues: offline, ok: false, source: "offline", note: "LanguageTool is switched off; only offline rules ran." };
  }
  if (!text.trim()) return { issues: [], ok: true, source: "languagetool" };

  const clipped = text.slice(0, MAX_CHARS);
  const url = opts.baseUrl?.trim() || PUBLIC_URL;
  const body = new URLSearchParams({
    text: clipped,
    language: opts.language ?? "en-GB",
    level: opts.level ?? "picky",
    enabledOnly: "false",
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener("abort", onAbort);

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: body.toString(),
      signal: controller.signal,
    });

    if (res.status === 429) {
      return {
        issues: offline,
        ok: false,
        source: "offline",
        rateLimited: true,
        note: "LanguageTool is rate-limited right now. Offline rules ran instead — try again in a minute.",
      };
    }
    if (!res.ok) {
      return { issues: offline, ok: false, source: "offline", note: `LanguageTool returned ${res.status}; offline rules ran instead.` };
    }

    const data = (await res.json()) as { matches?: LtMatch[] };
    const issues: GrammarIssue[] = (data.matches ?? []).map((m, i) => {
      const ruleId = m.rule?.id ?? "LT_RULE";
      const issueType = m.rule?.issueType ?? "";
      return {
        id: `lt-${ruleId}-${m.offset}-${i}`,
        ruleId,
        message: m.message,
        category: classify(m.rule?.category?.id ?? m.rule?.category?.name ?? "", issueType),
        offset: m.offset,
        length: m.length,
        snippet: clipped.slice(m.offset, m.offset + m.length),
        suggestions: (m.replacements ?? []).slice(0, 3).map((r) => r.value),
        source: "languagetool" as const,
        issueType,
      };
    });

    return { issues, ok: true, source: "languagetool" };
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError";
    return {
      issues: offline,
      ok: false,
      source: "offline",
      note: aborted
        ? "LanguageTool timed out; offline rules ran instead."
        : "LanguageTool could not be reached (offline or blocked); offline rules ran instead.",
    };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}