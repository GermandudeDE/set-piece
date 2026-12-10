import type { AnalysisReport, BadgeAward, CriterionScore, GameState, GradeMode, Rank } from "../types";

/**
 * The game layer is derived, never stored twice: XP is recomputed from stored
 * reports, so re-opening a set can never award points twice.
 */

export const RANKS: Rank[] = [
  { index: 0, name: "Draftsman", minXp: 0, blurb: "First marks on the page." },
  { index: 1, name: "Copyreader", minXp: 300, blurb: "You catch your own slips." },
  { index: 2, name: "Stylist", minXp: 900, blurb: "The sentences start to vary." },
  { index: 3, name: "Essayist", minXp: 1800, blurb: "Structure holds under pressure." },
  { index: 4, name: "Lektor", minXp: 3200, blurb: "You edit like a reader, not a writer." },
  { index: 5, name: "Editor-in-Chief", minXp: 5000, blurb: "Register, rhythm, argument — all deliberate." },
];

export function computeXp(args: { total: number; difficulty: number; hardFails: number; mode: GradeMode }): number {
  const base = args.total * (0.5 + args.difficulty * 0.12);
  const clean = args.hardFails === 0 ? 10 : 0;
  const modelBonus = args.mode === "offline" ? 0 : 5;
  return Math.max(0, Math.round(base + clean + modelBonus));
}

export function rankFor(xp: number): { rank: Rank; nextRank?: Rank; xpToNext: number } {
  let rank = RANKS[0] as Rank;
  for (const r of RANKS) if (xp >= r.minXp) rank = r;
  const nextRank = RANKS.find((r) => r.minXp > xp);
  return { rank, nextRank, xpToNext: nextRank ? nextRank.minXp - xp : 0 };
}

export function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Consecutive days ending today (or yesterday, so a day off does not reset). */
export function streakFrom(days: string[], now = Date.now()): number {
  const set = new Set(days);
  const start = new Date(now);
  let streak = 0;
  for (let i = 0; i < 400; i++) {
    const key = dayKey(start.getTime());
    if (set.has(key)) {
      streak++;
    } else if (i === 0) {
      // nothing today yet: allow the streak to continue from yesterday
    } else {
      break;
    }
    start.setDate(start.getDate() - 1);
  }
  return streak;
}

export interface BadgeContext {
  total: number;
  hardFails: number;
  criteria: CriterionScore[];
  analysis: AnalysisReport;
  mode: GradeMode;
  setsCompleted: number;
  streak: number;
  taskKind: string;
  setId: string;
  now: number;
}

export interface BadgeDef {
  id: string;
  name: string;
  description: string;
  earned: (ctx: BadgeContext) => boolean;
}

const scoreOf = (criteria: CriterionScore[], id: string): number => criteria.find((c) => c.criterionId === id)?.score ?? 0;

export const BADGES: BadgeDef[] = [
  { id: "first-set", name: "First Set", description: "Complete your first task.", earned: (c) => c.total > 0 },
  { id: "clean-sweep", name: "Clean Sweep", description: "Meet every hard constraint of a task.", earned: (c) => c.hardFails === 0 && c.total > 0 },
  { id: "proofed", name: "Proofed", description: "Score 9+ for grammar and spelling.", earned: (c) => scoreOf(c.criteria, "accuracy") >= 9 },
  { id: "varied", name: "Varied Hand", description: "Score 9+ for variety.", earned: (c) => scoreOf(c.criteria, "variety") >= 9 },
  { id: "british", name: "British Composure", description: "No American spellings in a 100+ word answer.", earned: (c) => c.analysis.style.americanisms.length === 0 && c.analysis.words >= 100 },
  { id: "tight", name: "Tight Copy", description: "A summary inside the word cap with all key terms kept.", earned: (c) => c.taskKind === "condense" && c.hardFails === 0 && c.analysis.words > 0 },
  { id: "model", name: "Model Answer", description: "Score 85+ on one task.", earned: (c) => c.total >= 85 },
  { id: "steady", name: "Steady Hand", description: "Practise three days in a row.", earned: (c) => c.streak >= 3 },
  { id: "ten-sets", name: "Ten Sets Deep", description: "Complete ten tasks.", earned: (c) => c.setsCompleted >= 10 },
];

export function evaluateBadges(ctx: BadgeContext): BadgeAward[] {
  return BADGES.filter((b) => b.earned(ctx)).map((b) => ({
    id: b.id,
    name: b.name,
    description: b.description,
    earnedAt: ctx.now,
    setId: ctx.setId,
  }));
}

export function gameStateFrom(reports: { xp: number; createdAt: number }[], badges: BadgeAward[], now = Date.now()): GameState {
  const xp = reports.reduce((a, r) => a + r.xp, 0);
  const { rank, nextRank, xpToNext } = rankFor(xp);
  const days = [...new Set(reports.map((r) => dayKey(r.createdAt)))];
  return { xp, rank, nextRank, xpToNext, badges, streak: streakFrom(days, now) };
}