import { z } from "zod";
import type { LlmFeedback, PriorityFix } from "../types";

/**
 * One schema for all three modes: BYOK output, pasted chatbot output, and the
 * repair retry. Parsing is deliberately forgiving about packaging (fences,
 * preambles, trailing commas) and strict about content.
 */

export const llmGradeSchema = z.object({
  criteria: z
    .array(
      z.object({
        criterionId: z.string(),
        score: z.coerce.number(),
        rationale: z.string().default(""),
        quotes: z.array(z.string()).default([]),
      })
    )
    .default([]),
  priorityFixes: z
    .array(
      z.object({
        issue: z.string().default(""),
        evidence: z.string().default(""),
        fix: z.string().default(""),
      })
    )
    .default([]),
  modelRewrite: z
    .object({
      original: z.string().default(""),
      rewritten: z.string().default(""),
      why: z.string().default(""),
    })
    .partial()
    .optional(),
  registerNote: z.string().default(""),
  nextStretch: z.string().default(""),
  overallComment: z.string().default(""),
  confidence: z.coerce.number().default(0.5),
});

export type RawLlmGrade = z.infer<typeof llmGradeSchema>;

const clamp = (x: number, min: number, max: number): number => Math.max(min, Math.min(max, Number.isFinite(x) ? x : min));

/** Finds the first balanced {...} in arbitrary model output. */
export function extractJson(raw: string): string | null {
  let s = String(raw ?? "").trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence && fence[1]) s = fence[1].trim();

  const start = s.indexOf("{");
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return s.slice(start, i + 1);
    }
  }
  // Unbalanced: take everything to the last brace and let the repair pass try.
  const last = s.lastIndexOf("}");
  return last > start ? s.slice(start, last + 1) : null;
}

function repair(json: string): string {
  return json
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/^\uFEFF/, "");
}

export interface ParseResult {
  ok: boolean;
  feedback?: LlmFeedback;
  error?: string;
  extracted?: string | null;
}

export function parseLlmGrade(raw: string): ParseResult {
  const extracted = extractJson(raw);
  if (!extracted) return { ok: false, error: "No JSON object found in the reply.", extracted: null };

  let parsed: unknown;
  try {
    parsed = JSON.parse(extracted);
  } catch {
    try {
      parsed = JSON.parse(repair(extracted));
    } catch (err) {
      return { ok: false, error: `JSON could not be parsed: ${err instanceof Error ? err.message : "unknown"}`, extracted };
    }
  }

  const checked = llmGradeSchema.safeParse(parsed);
  if (!checked.success) {
    const first = checked.error.issues[0];
    return { ok: false, error: `JSON shape unexpected${first ? ` (${first.path.join(".")}: ${first.message})` : ""}.`, extracted };
  }

  const v = checked.data;
  const fixes: PriorityFix[] = v.priorityFixes
    .filter((f) => f.issue || f.fix)
    .slice(0, 3)
    .map((f) => ({ issue: f.issue, evidence: f.evidence, fix: f.fix }));

  const feedback: LlmFeedback = {
    criteria: v.criteria.map((c) => ({
      criterionId: c.criterionId,
      score: clamp(c.score, 0, 10),
      rationale: c.rationale,
      quotes: c.quotes.filter((q) => q.trim().length > 0),
    })),
    priorityFixes: fixes,
    modelRewrite:
      v.modelRewrite && v.modelRewrite.rewritten
        ? { original: v.modelRewrite.original ?? "", rewritten: v.modelRewrite.rewritten, why: v.modelRewrite.why ?? "" }
        : undefined,
    registerNote: v.registerNote,
    nextStretch: v.nextStretch,
    overallComment: v.overallComment,
    confidence: clamp(v.confidence, 0, 1),
    rejectedQuotes: [],
  };

  return { ok: true, feedback, extracted };
}

/** Used by the copy-paste mode when a chatbot answered in prose instead. */
export function repairPrompt(rawReply: string): string {
  return [
    "Your previous reply could not be used because it was not the requested JSON object.",
    "Convert it into the exact JSON contract from my first message — same keys, no prose, no code fences.",
    rawReply ? `Your reply began with: "${rawReply.slice(0, 300).replace(/\s+/g, " ")}"` : "",
  ]
    .filter(Boolean)
    .join("\n");
}