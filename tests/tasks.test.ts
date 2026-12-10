import { beforeAll, describe, expect, it } from "vitest";
import { buildSet } from "../src/lib/tasks/buildSet";
import { buildTask, countWords, keyTerms } from "../src/lib/tasks/generators";
import { loadWorks } from "../src/content";
import { makeRng } from "../src/lib/tasks/rng";
import type { Passage } from "../src/lib/types";

let WORKS: Passage[] = [];

beforeAll(async () => {
  WORKS = await loadWorks();
});

const spansOf = (set: ReturnType<typeof buildSet>) => set.tasks.map((t) => t.sourceSpans.join(" ")).join(" || ");

describe("corpus", () => {
  it("loads whole works with many sentences each", () => {
    expect(WORKS.length).toBeGreaterThanOrEqual(12);
    expect(WORKS.every((w) => w.sentences.length >= 8)).toBe(true);
    expect(WORKS.reduce((a, w) => a + w.sentences.length, 0)).toBeGreaterThan(10000);
  });
});

describe("set builder", () => {
  it("is a pure function of the seed", () => {
    const a = buildSet({ seed: 4242, works: WORKS, length: 6 });
    const b = buildSet({ seed: 4242, works: WORKS, length: 6 });
    expect(a.tasks.map((t) => t.id)).toEqual(b.tasks.map((t) => t.id));
    expect(a.tasks.map((t) => t.prompt)).toEqual(b.tasks.map((t) => t.prompt));
    expect(spansOf(a)).toEqual(spansOf(b));
  });

  it("cuts different spans for a different seed — even pinned to one work", () => {
    const a = buildSet({ seed: 1, works: WORKS, length: 4, focus: "sentence", workIds: ["macbeth"] });
    const b = buildSet({ seed: 2, works: WORKS, length: 4, focus: "sentence", workIds: ["macbeth"] });
    expect(a.tasks.every((t) => t.passageId === "macbeth")).toBe(true);
    expect(spansOf(a)).not.toEqual(spansOf(b));
  });

  it("only uses the pinned work", () => {
    const set = buildSet({ seed: 7, works: WORKS, length: 6, workIds: ["macbeth"] });
    expect(set.tasks.length).toBeGreaterThanOrEqual(5);
    expect(new Set(set.tasks.map((t) => t.passageId))).toEqual(new Set(["macbeth"]));
  });

  it("never reuses a work when the pool is large enough", () => {
    for (const seed of [7, 21, 900]) {
      const set = buildSet({ seed, works: WORKS, length: 6 });
      const ids = set.tasks.map((t) => t.passageId);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("uses several media in a full set", () => {
    const set = buildSet({ seed: 99, works: WORKS, length: 6 });
    const media = new Set(set.tasks.map((t) => WORKS.find((w) => w.id === t.passageId)?.medium));
    expect(media.size).toBeGreaterThanOrEqual(4);
  });

  it("does not repeat a task kind while other kinds are feasible", () => {
    for (const seed of [11, 222, 3333]) {
      const kinds = buildSet({ seed, works: WORKS, length: 4 }).tasks.map((t) => t.kind);
      expect(new Set(kinds).size).toBe(kinds.length);
    }
  });

  it("gives every task a usable span and a constraint", () => {
    const set = buildSet({ seed: 5150, works: WORKS, length: 6 });
    for (const t of set.tasks) {
      expect(t.sourceSpans.length).toBeGreaterThan(0);
      expect(t.sourceSpans.every((s) => s.trim().length > 0)).toBe(true);
      const c = t.constraints;
      expect(Boolean(c.maxWords || c.minWords || c.sentenceCount)).toBe(true);
      expect(t.prompt.length).toBeGreaterThan(20);
    }
  });

  it("marks summary-based works as non-quotations in the prompt", () => {
    const summary = WORKS.find((w) => !w.verbatim);
    expect(summary).toBeTruthy();
    if (!summary) return;
    const task = buildTask("paraphrase", summary, makeRng(3), "x");
    expect(task?.prompt).toContain("not a quotation");
  });

  it("handles a pool smaller than the set without throwing", () => {
    const tiny = WORKS.slice(0, 1);
    const set = buildSet({ seed: 3, works: tiny, length: 4 });
    expect(set.tasks.length).toBeGreaterThan(0);
    expect(set.tasks.every((t) => t.passageId === tiny[0]?.id)).toBe(true);
  });

  it("returns an empty set with a reason when nothing matches", () => {
    const set = buildSet({ seed: 1, works: [], length: 6 });
    expect(set.tasks).toHaveLength(0);
    expect(set.label).toContain("No works");
  });
});

describe("helpers", () => {
  it("counts words the same way the constraints do", () => {
    expect(countWords("One two three.")).toBe(3);
  });

  it("extracts proper nouns as key terms", () => {
    const terms = keyTerms("Winston Smith wrote in his diary about Big Brother and the Ministry of Truth.");
    expect(terms.some((t) => t === "winston" || t === "ministry" || t === "brother")).toBe(true);
  });
});
describe("span coherence (the Macbeth banquet bug)", () => {
  const macbeth = () => WORKS.find((w) => w.id === "macbeth");

  it("keeps every multi-sentence span inside one speech", () => {
    const work = macbeth();
    expect(work?.groups).toBeTruthy();
    if (!work) return;

    for (const seed of [5, 6, 7, 8, 9]) {
      const set = buildSet({ seed, works: WORKS, length: 8, workIds: ["macbeth"] });
      for (const task of set.tasks) {
        if (task.kind === "connect" || task.sourceSpans.length < 2) continue;
        const idx = task.sourceSpans.map((s) => work.sentences.indexOf(s));
        expect(idx.every((i) => i >= 0)).toBe(true);
        for (let i = 1; i < idx.length; i++) {
          expect(idx[i]).toBe((idx[i - 1] as number) + 1);
        }
        const groups = new Set(idx.map((i) => work.groups?.[i]));
        expect(groups.size).toBe(1);
      }
    }
  });

  it("never glues two characters into one sentence", () => {
    const work = macbeth();
    if (!work?.speakers) return;
    for (let i = 0; i < work.sentences.length; i++) {
      const text = work.sentences[i] as string;
      // the original bug produced "which is nothing Come, love and health to all"
      expect(text).not.toMatch(/nothing Come, love and health/);
      expect(text).not.toMatch(/\b(Enter|Exit|Exeunt)\b/);
    }
  });

  it("keeps connect pairs close, and flags pairs from different speeches", () => {
    const work = macbeth();
    if (!work) return;
    for (const seed of [3, 4, 5]) {
      const set = buildSet({ seed, works: WORKS, length: 8, workIds: ["macbeth"] });
      for (const task of set.tasks.filter((t) => t.kind === "connect")) {
        const positions = task.sourceSpans.map((s) => work.sentences.indexOf(s));
        const gap = Math.abs((positions[1] as number) - (positions[0] as number));
        expect(gap).toBeGreaterThan(0);
        expect(gap).toBeLessThanOrEqual(12);
        const same = work.groups?.[positions[0] as number] === work.groups?.[positions[1] as number];
        if (!same) expect(task.prompt).toContain("not from the same speech");
      }
    }
  });

  it("attaches the speaker to drama tasks", () => {
    const set = buildSet({ seed: 11, works: WORKS, length: 6, workIds: ["macbeth"] });
    const withSpeakers = set.tasks.filter((t) => t.speakers && t.speakers.some(Boolean));
    expect(withSpeakers.length).toBeGreaterThan(0);
    for (const t of withSpeakers) expect(t.speakers).toHaveLength(t.sourceSpans.length);
  });
});
describe("prose vs verse span rules", () => {
  it("lets prose windows cross paragraph breaks but keeps sentences consecutive", () => {
    const work = WORKS.find((w) => w.id === "nineteen-eighty-four");
    expect(work).toBeTruthy();
    if (!work) return;

    const set = buildSet({ seed: 3, works: WORKS, length: 6, focus: "summary", workIds: ["nineteen-eighty-four"] });
    const summaries = set.tasks.filter((t) => t.kind === "condense" || t.kind === "outline");
    // 1984 has ~1.9 sentences per paragraph, so under the old paragraph rule this
    // set could not contain a single condense/outline task (it fell back to other kinds).
    expect(summaries.length).toBeGreaterThanOrEqual(3);
    expect(summaries.some((t) => t.kind === "condense" && t.sourceSpans.length >= 4)).toBe(true);

    for (const task of summaries) {
      const idx = task.sourceSpans.map((s) => work.sentences.indexOf(s));
      expect(idx.every((i) => i >= 0)).toBe(true);
      for (let i = 1; i < idx.length; i++) expect(idx[i]).toBe((idx[i - 1] as number) + 1);
    }
  });

  it("still refuses to mix two speakers in drama", () => {
    const work = WORKS.find((w) => w.id === "macbeth");
    if (!work) return;
    for (const seed of [12, 13, 14]) {
      const set = buildSet({ seed, works: WORKS, length: 8, focus: "summary", workIds: ["macbeth"] });
      for (const task of set.tasks) {
        if (task.kind === "connect" || task.sourceSpans.length < 2) continue;
        const idx = task.sourceSpans.map((s) => work.sentences.indexOf(s));
        expect(new Set(idx.map((i) => work.groups?.[i])).size).toBe(1);
      }
    }
  });
});