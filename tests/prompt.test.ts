import { describe, expect, it } from "vitest";
import { buildPrompt, outputContract, renderForClipboard } from "../src/lib/grade/prompt";
import { estimateTokens } from "../src/lib/grade/budget";
import { parseLlmGrade, extractJson, repairPrompt } from "../src/lib/grade/schema";
import { DEFAULT_RUBRIC, sanitiseRubric } from "../src/lib/grade/rubric";
import type { TaskSpec } from "../src/lib/types";

const rubric = sanitiseRubric(DEFAULT_RUBRIC);

const task: TaskSpec = {
  id: "t1",
  kind: "condense",
  passageId: "p1",
  prompt: "Summarise this passage in one sentence of at most 30 words.",
  skillFocus: "Compression",
  sourceSpans: ["The state controls the past and the future."],
  constraints: { maxWords: 30, sentenceCount: 1 },
  difficulty: 3,
  afb: "II",
};

const validReply = {
  criteria: [{ criterionId: "task_fit", score: 7, rationale: "Kept the cap.", quotes: ["one sentence"] }],
  priorityFixes: [{ issue: "Vague verb", evidence: "controls", fix: "governs" }],
  modelRewrite: { original: "It controls.", rewritten: "It governs.", why: "Sharper verb." },
  registerNote: "Consistent.",
  nextStretch: "Try a cleft sentence.",
  overallComment: "Solid.",
  confidence: 0.7,
};

describe("prompt builder", () => {
  it("keeps a normal answer inside the context budget", () => {
    const answer = "The Party owns the record, so it owns the past; whoever edits the archive edits memory.".repeat(3);
    const built = buildPrompt({ task, answer, rubric });
    expect(built.truncatedAnswer).toBe(false);
    expect(built.tokens).toBeLessThan(3000);
    expect(built.user).toContain("CANDIDATE ANSWER");
  });

  it("clips a very long answer and says so", () => {
    const answer = "word ".repeat(4000);
    const built = buildPrompt({ task, answer, rubric });
    expect(built.truncatedAnswer).toBe(true);
    expect(built.notes.join(" ")).toContain("clipped");
    expect(built.user).toContain("[clipped]");
  });

  it("states that LanguageTool findings are authoritative", () => {
    const built = buildPrompt({ task, answer: "It controls.", rubric, languageToolUsed: true, grammar: [] });
    expect(built.user).toContain("LanguageTool findings: none");
    const withoutLt = buildPrompt({ task, answer: "It controls.", rubric, languageToolUsed: false });
    expect(withoutLt.user).toContain("do not claim spelling or grammar errors");
  });

  it("lists every rubric criterion in the output contract", () => {
    const contract = outputContract(rubric);
    for (const c of rubric.criteria) expect(contract).toContain(c.id);
  });

  it("renders a single copyable block", () => {
    const text = renderForClipboard({ task, answer: "It controls.", rubric });
    expect(text).toContain("=== SYSTEM ===");
    expect(text).toContain("=== USER ===");
    expect(estimateTokens(text)).toBeGreaterThan(100);
  });
});

describe("tolerant JSON parsing", () => {
  it("reads plain JSON", () => {
    const parsed = parseLlmGrade(JSON.stringify(validReply));
    expect(parsed.ok).toBe(true);
    expect(parsed.feedback?.criteria[0]?.score).toBe(7);
  });

  it("reads a fenced code block", () => {
    const parsed = parseLlmGrade("Here you go:\n\n```json\n" + JSON.stringify(validReply) + "\n```\n");
    expect(parsed.ok).toBe(true);
  });

  it("reads prose before the object", () => {
    const parsed = parseLlmGrade('Sure! Here is the JSON you asked for:\n{"criteria":[{"criterionId":"accuracy","score":8}],"confidence":0.4}');
    expect(parsed.ok).toBe(true);
    expect(parsed.feedback?.criteria[0]?.criterionId).toBe("accuracy");
  });

  it("repairs trailing commas and smart quotes", () => {
    const messy = '{“criteria”:[{“criterionId”:“task_fit”,“score”:6,}],“confidence”:0.5,}';
    const parsed = parseLlmGrade(messy);
    expect(parsed.ok).toBe(true);
    expect(parsed.feedback?.criteria[0]?.score).toBe(6);
  });

  it("clamps out-of-range scores and confidence", () => {
    const parsed = parseLlmGrade('{"criteria":[{"criterionId":"accuracy","score":42}],"confidence":9}');
    expect(parsed.feedback?.criteria[0]?.score).toBe(10);
    expect(parsed.feedback?.confidence).toBe(1);
  });

  it("explains a failure instead of throwing", () => {
    const parsed = parseLlmGrade("I cannot help with that.");
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toBeTruthy();
    expect(extractJson("no json here")).toBeNull();
    expect(repairPrompt("I cannot help with that.")).toContain("JSON");
  });

  it("keeps at most three priority fixes", () => {
    const many = { ...validReply, priorityFixes: Array.from({ length: 6 }, (_, i) => ({ issue: `i${i}`, evidence: "", fix: "f" })) };
    const parsed = parseLlmGrade(JSON.stringify(many));
    expect(parsed.feedback?.priorityFixes).toHaveLength(3);
  });
});