import type { Answer, GradeReport, Rubric } from "../types";

/**
 * Analytics are computed from stored reports, so they can never drift from the
 * scores that produced them.
 */

export interface Summary {
  tasks: number;
  sets: number;
  avgTotal: number;
  best: number;
  xp: number;
  words: number;
  minutes: number;
}

export function summarise(reports: GradeReport[], answers: Answer[] = []): Summary {
  if (reports.length === 0) {
    return { tasks: 0, sets: 0, avgTotal: 0, best: 0, xp: 0, words: 0, minutes: 0 };
  }
  const total = reports.reduce((a, r) => a + r.total, 0);
  return {
    tasks: reports.length,
    sets: new Set(reports.map((r) => r.setId)).size,
    avgTotal: Math.round((total / reports.length) * 10) / 10,
    best: Math.max(...reports.map((r) => r.total)),
    xp: reports.reduce((a, r) => a + r.xp, 0),
    words: reports.reduce((a, r) => a + r.analysis.words, 0),
    minutes: Math.round(answers.reduce((a, x) => a + x.secondsSpent, 0) / 60),
  };
}

export interface CriterionAverage {
  criterionId: string;
  label: string;
  average: number;
  latest: number;
  samples: number;
  bucket: string;
}

export function criterionAverages(reports: GradeReport[], rubric: Rubric): CriterionAverage[] {
  return rubric.criteria.map((c) => {
    const values = reports
      .map((r) => r.criteria.find((x) => x.criterionId === c.id)?.score)
      .filter((v): v is number => typeof v === "number");
    const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
    return {
      criterionId: c.id,
      label: c.label,
      average: Math.round(avg * 10) / 10,
      latest: values.length ? (values[values.length - 1] as number) : 0,
      samples: values.length,
      bucket: c.bucketLabel,
    };
  });
}

export interface TrendPoint {
  index: number;
  createdAt: number;
  total: number;
  kind: string;
  label: string;
}

export function scoreTrend(reports: GradeReport[]): TrendPoint[] {
  return [...reports]
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((r, i) => ({
      index: i + 1,
      createdAt: r.createdAt,
      total: r.total,
      kind: r.taskId.split("-")[0] ?? "task",
      label: new Date(r.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }),
    }));
}

export interface WordFrequency {
  lemma: string;
  count: number;
  answers: number;
}

/** Word counts summed over the stored top-word tables, with answer spread. */
export function wordFrequency(reports: GradeReport[], limit = 24): WordFrequency[] {
  const map = new Map<string, { count: number; answers: number }>();
  for (const r of reports) {
    for (const w of r.analysis.participation.topContent) {
      const entry = map.get(w.lemma) ?? { count: 0, answers: 0 };
      entry.count += w.count;
      entry.answers += 1;
      map.set(w.lemma, entry);
    }
  }
  return [...map.entries()]
    .map(([lemma, v]) => ({ lemma, count: v.count, answers: v.answers }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

/** Words that recur across many different answers: the real crutch list. */
export function crutchWords(reports: GradeReport[], limit = 12): WordFrequency[] {
  return wordFrequency(reports, 200)
    .filter((w) => w.answers >= 2)
    .sort((a, b) => b.answers - a.answers || b.count - a.count)
    .slice(0, limit);
}

export interface ErrorRow {
  ruleId: string;
  category: string;
  count: number;
  example: string;
}

export function errorLedger(reports: GradeReport[], limit = 15): ErrorRow[] {
  const map = new Map<string, ErrorRow>();
  for (const r of reports) {
    for (const g of r.grammar) {
      const row = map.get(g.ruleId) ?? { ruleId: g.ruleId, category: g.category, count: 0, example: g.snippet || g.message };
      row.count += 1;
      map.set(g.ruleId, row);
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}

export function sentenceHistogram(reports: GradeReport[]): { bucket: string; count: number }[] {
  const map = new Map<string, number>();
  for (const r of reports) {
    for (const b of r.analysis.syntax.histogram) {
      map.set(b.bucket, (map.get(b.bucket) ?? 0) + b.count);
    }
  }
  const order = ["1–8", "9–15", "16–25", "26–40", "41+"];
  return order.map((bucket) => ({ bucket, count: map.get(bucket) ?? 0 }));
}

export function timeVsScore(reports: GradeReport[], answers: Answer[]): { seconds: number; total: number; taskId: string }[] {
  const byAnswer = new Map(answers.map((a) => [a.id, a]));
  return reports
    .map((r) => {
      const a = byAnswer.get(r.answerId);
      return a ? { seconds: a.secondsSpent, total: r.total, taskId: r.taskId } : null;
    })
    .filter((x): x is { seconds: number; total: number; taskId: string } => x !== null);
}

export function toCsv(reports: GradeReport[]): string {
  const header = ["createdAt", "setId", "taskId", "mode", "total", "inhalt", "ausdruck", "richtigkeit", "words", "sentences", "mattr", "grammarFindings"];
  const rows = reports.map((r) => [
    new Date(r.createdAt).toISOString(),
    r.setId,
    r.taskId,
    r.mode,
    r.total,
    r.buckets.inhalt,
    r.buckets.ausdruck,
    r.buckets.richtigkeit,
    r.analysis.words,
    r.analysis.sentences,
    Math.round(r.analysis.participation.mattr * 1000) / 1000,
    r.grammar.length,
  ]);
  return [header, ...rows].map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
}