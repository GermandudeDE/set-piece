import { describe, expect, it } from "vitest";
import { findConnectives, mattr, runAnalysis } from "../src/lib/analysis";
import type { TaskSpec } from "../src/lib/types";

const opts = { spellcheck: false, useWorker: false } as const;

const task = (over: Partial<TaskSpec> = {}): TaskSpec => ({
  id: "t1",
  kind: "condense",
  passageId: "p1",
  prompt: "Summarise.",
  skillFocus: "Compression",
  sourceSpans: [],
  constraints: {},
  difficulty: 3,
  afb: "II",
  ...over,
});

describe("analysis pipeline", () => {
  it("uses wink-nlp to split sentences and count words", async () => {
    const a = await runAnalysis("The rain fell. Nobody moved. The king was dead.", opts);
    expect(a.sentences).toBe(3);
    expect(a.words).toBeGreaterThanOrEqual(7);
  });

  it("surfaces heavy repetition as crutch words and lowers variety", async () => {
    const text = "The power of the state is the power of the state. The state has power. Power is the state.";
    const a = await runAnalysis(text, opts);
    const lemmas = a.participation.crutchWords.map((w) => w.lemma);
    expect(lemmas.some((l) => l === "power" || l === "state")).toBe(true);
    expect(a.participation.mattr).toBeGreaterThan(0);
    expect(a.participation.mattr).toBeLessThanOrEqual(1);
  });

  it("detects repeated sentence shapes", async () => {
    const text =
      "The author argues that the state controls the past. The author argues that the state controls the truth. The author argues that the state controls the language.";
    const a = await runAnalysis(text, opts);
    expect(a.syntax.skeletons[0]?.count ?? 0).toBeGreaterThanOrEqual(2);
    expect(a.syntax.sentences).toBe(3);
  });

  it("computes MATTR between 0 and 1 and rewards variety", async () => {
    const varied = "Parliament debated the motion; afterwards a weary minister confessed that nothing had been settled.";
    const repetitive = "the the the the the the the the the the";
    const a = await runAnalysis(varied, opts);
    const b = await runAnalysis(repetitive, opts);
    expect(a.participation.mattr).toBeGreaterThan(b.participation.mattr);
    expect(mattr([])).toBe(0);
  });

  it("counts connectives by function", () => {
    const found = findConnectives("However, the state persists. Although it fails, it persists. Therefore it continues.");
    const fns = new Set(found.map((c) => c.fn));
    expect(fns.has("contrast")).toBe(true);
    expect(fns.has("concession")).toBe(true);
    expect(fns.has("result")).toBe(true);
  });

  it("enforces word caps and banned words", async () => {
    const t = task({ constraints: { maxWords: 5, bannedWords: ["state"] } });
    const a = await runAnalysis("The state controls the past and the future.", { ...opts, task: t });
    const byId = Object.fromEntries(a.constraints.map((c) => [c.id, c]));
    expect(byId.maxWords?.ok).toBe(false);
    expect(byId.bannedWords?.ok).toBe(false);
  });

  it("flags repeated openings when a variety task asks for distinct ones", async () => {
    const t = task({ kind: "variety", constraints: { distinctOpenings: true, sentenceCount: 3 } });
    const a = await runAnalysis("The state controls the past. The state controls the truth. The state controls the language.", { ...opts, task: t });
    const check = a.constraints.find((c) => c.id === "distinctOpenings");
    expect(check?.ok).toBe(false);
    expect(a.constraints.find((c) => c.id === "sentenceCount")?.ok).toBe(true);
  });

  it("flags American spellings in an otherwise British answer", async () => {
    const a = await runAnalysis("The color of the organization was criticized by the neighbor.", opts);
    expect(a.style.americanisms.length).toBeGreaterThan(0);
    expect(a.style.americanisms[0]?.better).toBeTruthy();
  });

  it("keeps summary key terms when they are present", async () => {
    const t = task({ constraints: { preserveLemmas: ["power", "state"], maxWords: 40 } });
    const kept = await runAnalysis("The state keeps its power by controlling language.", { ...opts, task: t });
    const dropped = await runAnalysis("Language is controlled.", { ...opts, task: t });
    expect(kept.constraints.find((c) => c.id === "preserve")?.ok).toBe(true);
    expect(dropped.constraints.find((c) => c.id === "preserve")?.ok).toBe(false);
  });
});