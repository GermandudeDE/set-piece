import type { Passage, SetFocus, SetRecord, TaskKind, TaskSpec } from "../types";
import { buildTask, countWords } from "./generators";
import { makeRng, seededId, shuffle, type Rng } from "./rng";

/**
 * A set is a pure function of (seed, focus, length, themes, pinned works).
 *
 * Works, not passages: each slot slices a fresh window out of a whole work, so
 * the same work can be drilled forever without repeating a span. Works are used
 * at most once per set unless the pool is smaller than the set.
 */

export const FOCUS_PLANS: Record<SetFocus, TaskKind[]> = {
  mixed: ["combine", "restructure", "variety", "connect", "register", "condense", "paraphrase", "outline", "thesis", "comment"],
  sentence: ["combine", "restructure", "variety", "paraphrase", "register", "connect"],
  summary: ["condense", "outline", "condense", "thesis", "connect", "comment"],
  argument: ["thesis", "comment", "connect", "register", "variety", "condense"],
};

const ALL_KINDS: TaskKind[] = [
  "combine",
  "restructure",
  "variety",
  "connect",
  "register",
  "condense",
  "paraphrase",
  "outline",
  "thesis",
  "comment",
];

export interface BuildSetOptions {
  seed: number;
  works: Passage[];
  length?: number;
  focus?: SetFocus;
  themes?: string[];
  /** Pin specific works (ids). Overrides the theme filter. */
  workIds?: string[];
}

function targetDifficulty(slot: number, length: number): number {
  if (length <= 1) return 3;
  return 1 + Math.round((slot / (length - 1)) * 4);
}

function kindOrder(rng: Rng, preferred: TaskKind, used: Set<string>): TaskKind[] {
  const fresh = ALL_KINDS.filter((k) => k !== preferred && !used.has(k));
  const seen = ALL_KINDS.filter((k) => k !== preferred && used.has(k));
  return [...new Set([preferred, ...(shuffle(rng, fresh) as TaskKind[]), ...(shuffle(rng, seen) as TaskKind[])])];
}

export function buildSet(opts: BuildSetOptions): SetRecord {
  const length = Math.max(1, Math.min(opts.length ?? 6, 10));
  const focus: SetFocus = opts.focus ?? "mixed";
  const rng = makeRng(opts.seed);
  const workIds = opts.workIds ?? [];
  const themes = opts.themes ?? [];

  let pool = opts.works.filter((w) => w.sentences.length >= 8);

  if (workIds.length > 0) {
    pool = pool.filter((w) => workIds.includes(w.id));
  } else if (themes.length > 0) {
    const filtered = pool.filter((w) => w.themes.some((t) => themes.includes(t)));
    if (filtered.length > 0) pool = filtered;
  }

  const base = {
    id: seededId("set", opts.seed, 0),
    seed: opts.seed,
    createdAt: Date.now(),
    focus,
  };

  if (pool.length === 0) {
    return { ...base, tasks: [], label: "No works matched — clear a pin or a filter" };
  }

  const plan = FOCUS_PLANS[focus];
  const offset = opts.seed % plan.length;
  const usedMedia = new Set<string>();
  const usedWorks = new Set<string>();
  const usedKinds = new Set<string>();
  const tasks: TaskSpec[] = [];

  for (let slot = 0; slot < length; slot++) {
    const preferred = plan[(slot + offset) % plan.length] as TaskKind;
    const want = targetDifficulty(slot, length);

    const unused = pool.filter((w) => !usedWorks.has(w.id));
    // A pinned single work (e.g. Macbeth) legitimately repeats.
    const candidates = unused.length > 0 ? unused : pool;

    const score = (w: Passage): number => Math.abs(w.difficulty - want) * 10 + (usedMedia.has(w.medium) ? 6 : 0);
    const ranked = shuffle(rng, candidates).sort((a, b) => score(a) - score(b));

    let made: TaskSpec | null = null;
    for (const kind of kindOrder(rng, preferred, usedKinds)) {
      for (const work of ranked) {
        made = buildTask(kind, work, rng, seededId(kind, opts.seed, slot));
        if (made) {
          usedWorks.add(work.id);
          usedMedia.add(work.medium);
          break;
        }
      }
      if (made) break;
    }

    if (made) {
      usedKinds.add(made.kind);
      tasks.push(made);
    }
  }

  const totalWords = tasks.reduce((a, t) => a + t.sourceSpans.reduce((x, s) => x + countWords(s), 0), 0);

  return {
    ...base,
    tasks,
    label: `${focus} · ${tasks.length} tasks · ${usedWorks.size} works · ${totalWords} source words`,
  };
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}