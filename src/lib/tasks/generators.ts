import type { AFB, Passage, TaskConstraints, TaskKind, TaskSpec } from "../types";
import { pick, randomInt, shuffle, type Rng } from "./rng";

/**
 * Ten task generators. Each is a pure function of (passage, rng) and returns
 * null when the passage has no suitable span — buildSet then tries the next
 * passage rather than inventing something unanswerable.
 */

export function countWords(text: string): number {
  return (text.match(/[A-Za-z0-9'-]+/g) ?? []).length;
}

const STOP = new Set(
  ("a an the and or but if while of to in on at by for with from as is are was were be been being that this these those it its he she they them his her their we you i not no nor so than then there here what which who whom whose when where why how all any both each few more most other some such only own same too very can will just should now would could may might must shall do does did done have has had having".split(" ")
  )
);

/** Key content words (proper nouns first) used to check a summary kept its substance. */
export function keyTerms(text: string): string[] {
  const words = text.match(/[A-Za-z][A-Za-z'-]+/g) ?? [];
  const freq = new Map<string, number>();
  const proper = new Set<string>();
  words.forEach((w, i) => {
    const low = w.toLowerCase();
    if (STOP.has(low)) return;
    if (i > 0 && /^[A-Z]/.test(w)) proper.add(low);
    freq.set(low, (freq.get(low) ?? 0) + 1);
  });
  const ranked = [...freq.entries()]
    .filter(([w]) => w.length > 4 && !proper.has(w))
    .sort((a, b) => b[1] - a[1])
    .map(([w]) => w);
  return [...new Set([...proper, ...ranked])].slice(0, 8);
}

/** Verse often ends a clause with ";" — prefer lines that close properly. */
function endsTerminal(text: string): boolean {
  return /[.!?\u2026]["'\u201d]?$/.test(text.trim());
}

interface Span {
  sentences: string[];
  words: number;
  start: number;
}

function spanAt(passage: Passage, start: number, count: number): Span | null {
  const sentences = passage.sentences.slice(start, start + count);
  if (sentences.length !== count) return null;
  return { sentences, words: sentences.reduce((a, s) => a + countWords(s), 0), start };
}

/** Finds `count` consecutive sentences whose total length sits in [minWords, maxWords]. */
/** True when every sentence of the window belongs to the same speech/paragraph. */
/** Drama and poetry change speaker at a group boundary; prose does not. */
function isVerseMedium(passage: Passage): boolean {
  return passage.medium === "drama" || passage.medium === "poetry";
}

function sameGroup(passage: Passage, start: number, count: number): boolean {
  const groups = passage.groups;
  if (!groups || groups.length !== passage.sentences.length) return true;
  const g = groups[start];
  if (typeof g !== "number") return false;
  for (let i = start + 1; i < start + count; i++) if (groups[i] !== g) return false;
  return true;
}

/**
 * Picks `count` consecutive sentences whose total length fits, and — unless
 * sameGroupOnly is false — that all come from one group. This is what stops a
 * "summarise this passage" task from mixing two characters' lines.
 */
function findSpan(
  rng: Rng,
  passage: Passage,
  count: number,
  minWords: number,
  maxWords: number,
  tries = 48,
  sameGroupOnly = true
): Span | null {
  const maxStart = passage.sentences.length - count;
  if (maxStart < 0) return null;
  const all = shuffle(rng, Array.from({ length: maxStart + 1 }, (_, i) => i));
  // Group filter first, then prefer windows whose last sentence closes properly.
  const usable = sameGroupOnly ? all.filter((start) => sameGroup(passage, start, count)) : all;
  const clean = usable.filter((start) => endsTerminal(passage.sentences[start + count - 1] ?? ""));
  const ordered = [...clean, ...usable.filter((start) => !clean.includes(start))];
  for (const start of ordered.slice(0, tries)) {
    const span = spanAt(passage, start, count);
    if (span && span.words >= minWords && span.words <= maxWords) return span;
  }
  return null;
}

const PASSIVE = /\b(?:is|are|was|were|be|been|being|get|gets|got)\s+(?:\w+ly\s+)?[a-z]+(?:ed|en)\b/i;

const RELATIONS = ["contrast", "cause", "concession"] as const;
type Relation = (typeof RELATIONS)[number];

const RELATION_CONNECTIVES: Record<Relation, string[]> = {
  contrast: ["however", "whereas", "in contrast", "on the other hand", "conversely", "yet", "although", "while", "despite"],
  cause: ["because", "since", "as a result", "therefore", "consequently", "owing to", "due to"],
  concession: ["although", "though", "even though", "despite", "in spite of", "while", "admittedly"],
};

const RELATION_PHRASE: Record<Relation, string> = {
  contrast: "contrast",
  cause: "cause-and-effect relation",
  concession: "concession",
};

interface Draft {
  prompt: string;
  skillFocus: string;
  sourceSpans: string[];
  constraints: TaskConstraints;
  difficulty: number;
  afb: AFB;
}

type Generator = (passage: Passage, rng: Rng) => Draft | null;

const GENERATORS: Record<TaskKind, Generator> = {
  combine: (p, rng) => {
    const count = pick(rng, [3, 3, 4]);
    const span = findSpan(rng, p, count, 18, 80);
    if (!span) return null;
    return {
      prompt: `Combine these ${count} sentences from ${p.work} into one sentence that keeps every piece of information. Do not simply string them together with "and" — pick a main clause and subordinate the rest.`,
      skillFocus: "Sentence combining",
      sourceSpans: span.sentences,
      constraints: { sentenceCount: 1, maxWords: span.words + 10, minWords: 12 },
      difficulty: 2,
      afb: "I",
    };
  },

  restructure: (p, rng) => {
    const all = p.sentences.filter((s) => {
      const w = countWords(s);
      return w >= 10 && w <= 40;
    });
    const candidates = all.filter(endsTerminal);
    if (all.length === 0) return null;
    const sentence = pick(rng, candidates.length > 0 ? candidates : all);
    const words = countWords(sentence);
    const modes = PASSIVE.test(sentence) ? (["active", "cleft"] as const) : (["fronted", "cleft"] as const);
    const mode = pick(rng, [...modes]);

    if (mode === "active") {
      return {
        prompt: `Rewrite this sentence from ${p.work} in the active voice. Name the agent who performs the action, and keep the meaning and the tense.`,
        skillFocus: "Voice and agency",
        sourceSpans: [sentence],
        constraints: { sentenceCount: 1, maxWords: words + 8 },
        difficulty: 3,
        afb: "II",
      };
    }
    if (mode === "cleft") {
      return {
        prompt: `Recast this sentence from ${p.work} as a cleft sentence ("It is … that …" or "What … is …") so that the emphasis moves to the end.`,
        skillFocus: "Emphasis and word order",
        sourceSpans: [sentence],
        constraints: { sentenceCount: 1, maxWords: words + 10 },
        difficulty: 4,
        afb: "II",
      };
    }
    return {
      prompt: `Rewrite this sentence from ${p.work} so that it opens with a prepositional or adverbial phrase instead of the subject. Keep the meaning and do not add information.`,
      skillFocus: "Word order",
      sourceSpans: [sentence],
      constraints: { sentenceCount: 1, maxWords: words + 8 },
      difficulty: 3,
      afb: "II",
    };
  },

  condense: (p, rng) => {
    const count = randomInt(rng, 4, 6);
    const span = findSpan(rng, p, count, 50, 220);
    if (!span) return null;
    const cap = Math.max(25, Math.min(45, Math.round(span.words / 4)));
    return {
      prompt: `Summarise this passage from ${p.work} in one sentence of at most ${cap} words. Keep the central claim; drop the examples, imagery and repetition.`,
      skillFocus: "Compression",
      sourceSpans: span.sentences,
      constraints: { maxWords: cap, sentenceCount: 1, minWords: 12, preserveLemmas: keyTerms(span.sentences.join(" ")) },
      difficulty: 3,
      afb: "II",
    };
  },

  outline: (p, rng) => {
    const count = randomInt(rng, 5, 8);
    const span = findSpan(rng, p, count, 80, 260);
    if (!span) return null;
    return {
      prompt: `Write a three-point outline of this passage from ${p.work}. Each point must be a full sentence, and together the three points must show how the passage moves (what it sets up, what it turns to, what it lands on).`,
      skillFocus: "Structure",
      sourceSpans: span.sentences,
      constraints: { sentenceCount: 3, minWords: 24, maxWords: 90 },
      difficulty: 4,
      afb: "II",
    };
  },

  connect: (p, rng) => {
    const usableLines = p.sentences
      .map((s, i) => ({ s, i, w: countWords(s) }))
      .filter((x) => x.w >= 8 && x.w <= 32);
    if (usableLines.length < 2) return null;

    const pairs: { a: (typeof usableLines)[number]; b: (typeof usableLines)[number]; same: boolean }[] = [];
    for (const a of usableLines) {
      for (const b of usableLines) {
        const gap = b.i - a.i;
        if (gap < 1 || gap > 12) continue;
        const same = !p.groups || p.groups[a.i] === p.groups[b.i];
        pairs.push({ a, b, same });
      }
    }
    if (pairs.length === 0) return null;

    const both = pairs.filter((x) => endsTerminal(x.a.s) && endsTerminal(x.b.s));
    const close = both.filter((x) => x.same);
    const { a, b, same } = pick(rng, close.length > 0 ? close : both.length > 0 ? both : pairs);
    const relation = pick(rng, [...RELATIONS]);
    const connectives = RELATION_CONNECTIVES[relation];
    const note = same
      ? ""
      : " Both lines are from this work but not from the same speech, so build the relation yourself.";
    return {
      prompt: `Connect these two sentences from ${p.work} into a single sentence that makes the ${RELATION_PHRASE[relation]} explicit. You may not use "and" or "but".${note}`,
      skillFocus: "Logical links",
      sourceSpans: [a.s, b.s],
      constraints: {
        sentenceCount: 1,
        maxWords: a.w + b.w + 18,
        bannedWords: ["and", "but"],
        requiredConnectives: connectives,
      },
      difficulty: 4,
      afb: "II",
    };
  },

  register: (p, rng) => {
    const count = pick(rng, [2, 2, 3]);
    const span = findSpan(rng, p, count, 25, 90);
    if (!span) return null;
    const formal = rng() > 0.4;
    if (formal) {
      return {
        prompt: `Rewrite this passage from ${p.work} as two or three sentences of formal, academic English suitable for an Abitur analysis. No contractions, no colloquialisms, no "you".`,
        skillFocus: "Register",
        sourceSpans: span.sentences,
        constraints: {
          maxWords: span.words + 25,
          minWords: 20,
          bannedWords: ["don't", "can't", "won't", "isn't", "aren't", "didn't", "doesn't", "it's", "I'm", "you're", "couldn't", "wouldn't", "shouldn't", "hasn't", "haven't"],
        },
        difficulty: 4,
        afb: "III",
      };
    }
    return {
      prompt: `Rewrite this passage from ${p.work} as a short spoken comment for a class debate: natural and direct, but still precise. You may use "you" once.`,
      skillFocus: "Register",
      sourceSpans: span.sentences,
      constraints: { maxWords: span.words + 20, minWords: 18 },
      difficulty: 4,
      afb: "III",
    };
  },

  variety: (p, rng) => {
    const count = pick(rng, [3, 3, 4]);
    const span = findSpan(rng, p, count, 25, 120);
    if (!span) return null;
    return {
      prompt: `These sentences from ${p.work} are all shaped the same way. Rewrite them so that no two sentences begin alike, and make at least one begin with a subordinate clause ("Although …", "While …", "As …").`,
      skillFocus: "Syntactic variety",
      sourceSpans: span.sentences,
      constraints: { sentenceCount: count, maxWords: span.words + 25, distinctOpenings: true },
      difficulty: 4,
      afb: "III",
    };
  },

  paraphrase: (p, rng) => {
    const all = p.sentences.filter((s) => {
      const w = countWords(s);
      return w >= 12 && w <= 45;
    });
    const candidates = all.filter(endsTerminal);
    if (all.length === 0) return null;
    const sentence = pick(rng, candidates.length > 0 ? candidates : all);
    const words = countWords(sentence);
    const banned = [...new Set((sentence.match(/\b[a-zA-Z]{6,}\b/g) ?? []).map((w) => w.toLowerCase()))]
      .filter((w) => !STOP.has(w))
      .slice(0, 3);
    if (banned.length < 2) return null;
    return {
      prompt: `Paraphrase this sentence from ${p.work} without using: ${banned.map((b) => `"${b}"`).join(", ")}. Keep the meaning, the register and the level of detail.`,
      skillFocus: "Lexical flexibility",
      sourceSpans: [sentence],
      constraints: { sentenceCount: 1, maxWords: words + 12, bannedWords: banned },
      difficulty: 3,
      afb: "II",
    };
  },

  thesis: (p, rng) => {
    const count = randomInt(rng, 3, 5);
    const span = findSpan(rng, p, count, 50, 180);
    if (!span) return null;
    return {
      prompt: `Write a thesis statement of one sentence about this passage from ${p.work}, then two sentences of support that point to specific words or images in it. Three sentences in total.`,
      skillFocus: "Argument",
      sourceSpans: span.sentences,
      constraints: { sentenceCount: 3, minWords: 35, maxWords: 100 },
      difficulty: 5,
      afb: "III",
    };
  },

  comment: (p, rng) => {
    const count = randomInt(rng, 2, 4);
    const span = findSpan(rng, p, count, 35, 150);
    if (!span) return null;
    return {
      prompt: `Write a comment of 45–70 words on this passage from ${p.work}. Concede one point in its favour ("Admittedly …"), then rebut it using a contrastive connective.`,
      skillFocus: "Concession and rebuttal",
      sourceSpans: span.sentences,
      constraints: {
        minWords: 45,
        maxWords: 70,
        requiredConnectives: ["admittedly", "however", "yet", "nevertheless", "although", "while", "nonetheless"],
      },
      difficulty: 6,
      afb: "III",
    };
  },
};

export const TASK_KINDS = Object.keys(GENERATORS) as TaskKind[];

/** Builds one task, or null when this passage cannot host that kind of task. */
export function buildTask(kind: TaskKind, passage: Passage, rng: Rng, id: string): TaskSpec | null {
  const draft = GENERATORS[kind](passage, rng);
  if (!draft) return null;
  if (draft.sourceSpans.length === 0 || draft.sourceSpans.some((s) => s.trim().length === 0)) return null;
  const provenanceNote = passage.verbatim ? "" : " (Hand-written summary of the work - not a quotation.)";
  const speakers = draft.sourceSpans.map((span) => {
    const at = passage.sentences.indexOf(span);
    return at >= 0 ? (passage.speakers?.[at] ?? null) : null;
  });

  return {
    id,
    kind,
    passageId: passage.id,
    prompt: draft.prompt + provenanceNote,
    skillFocus: draft.skillFocus,
    sourceSpans: draft.sourceSpans,
    ...(speakers.some(Boolean) ? { speakers } : {}),
    constraints: draft.constraints,
    difficulty: draft.difficulty,
    afb: draft.afb,
  };
}