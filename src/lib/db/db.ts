import Dexie, { type Table } from "dexie";
import type { Answer, BadgeAward, GradeReport, Passage, SetRecord } from "../types";

/**
 * Everything lives in IndexedDB on this machine. One versioned schema, plus
 * export/import so the data is never trapped in the browser.
 */

export interface MetaRow {
  key: string;
  value: unknown;
}

export class SetPieceDb extends Dexie {
  passages!: Table<Passage, string>;
  sets!: Table<SetRecord, string>;
  answers!: Table<Answer, string>;
  reports!: Table<GradeReport, string>;
  badges!: Table<BadgeAward, string>;
  meta!: Table<MetaRow, string>;

  constructor() {
    super("set-piece");
    this.version(1).stores({
      passages: "id, medium, difficulty, userAdded",
      sets: "id, createdAt, completedAt",
      answers: "id, setId, taskId, submittedAt",
      reports: "id, setId, taskId, answerId, createdAt, total",
      badges: "id, earnedAt",
      meta: "key",
    });
  }
}

export const db = new SetPieceDb();

export function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function saveSet(set: SetRecord): Promise<void> {
  await db.sets.put(set);
}

export async function saveAnswer(answer: Answer): Promise<void> {
  // A re-written task replaces its previous attempt so aggregates stay honest.
  await db.transaction("rw", db.answers, async () => {
    const stale = (await db.answers.where("setId").equals(answer.setId).toArray()).filter(
      (row) => row.taskId === answer.taskId && row.id !== answer.id
    );
    if (stale.length > 0) await db.answers.bulkDelete(stale.map((row) => row.id));
    await db.answers.put(answer);
  });
}

export async function saveReport(report: GradeReport): Promise<void> {
  await db.transaction("rw", db.reports, async () => {
    const stale = (await db.reports.where("setId").equals(report.setId).toArray()).filter(
      (row) => row.taskId === report.taskId
    );
    if (stale.length > 0) await db.reports.bulkDelete(stale.map((row) => row.id));
    await db.reports.put(report);
  });
}

export async function listSets(limit = 40): Promise<SetRecord[]> {
  const all = await db.sets.orderBy("createdAt").reverse().limit(limit).toArray();
  return all;
}

export async function getSet(id: string): Promise<SetRecord | undefined> {
  return db.sets.get(id);
}

export async function reportsForSet(setId: string): Promise<GradeReport[]> {
  return db.reports.where("setId").equals(setId).toArray();
}

export async function answersForSet(setId: string): Promise<Answer[]> {
  return db.answers.where("setId").equals(setId).toArray();
}

export async function allReports(): Promise<GradeReport[]> {
  return db.reports.orderBy("createdAt").toArray();
}

export async function addBadges(badges: BadgeAward[]): Promise<void> {
  if (badges.length === 0) return;
  await db.badges.bulkPut(badges);
}

export async function allBadges(): Promise<BadgeAward[]> {
  return db.badges.toArray();
}

export async function addUserPassage(passage: Passage): Promise<void> {
  await db.passages.put({ ...passage, userAdded: true });
}

export async function userPassages(): Promise<Passage[]> {
  return db.passages.toArray();
}

export interface ExportBundle {
  app: "set-piece";
  version: 1;
  exportedAt: string;
  sets: SetRecord[];
  answers: Answer[];
  reports: GradeReport[];
  badges: BadgeAward[];
  passages: Passage[];
}

export async function exportAll(): Promise<ExportBundle> {
  return {
    app: "set-piece",
    version: 1,
    exportedAt: new Date().toISOString(),
    sets: await db.sets.toArray(),
    answers: await db.answers.toArray(),
    reports: await db.reports.toArray(),
    badges: await db.badges.toArray(),
    passages: await db.passages.toArray(),
  };
}

export async function importAll(bundle: ExportBundle): Promise<{ sets: number; reports: number }> {
  if (bundle.app !== "set-piece") throw new Error("This file was not exported by Set Piece.");
  await db.transaction("rw", [db.sets, db.answers, db.reports, db.badges, db.passages], async () => {
    if (bundle.sets?.length) await db.sets.bulkPut(bundle.sets);
    if (bundle.answers?.length) await db.answers.bulkPut(bundle.answers);
    if (bundle.reports?.length) await db.reports.bulkPut(bundle.reports);
    if (bundle.badges?.length) await db.badges.bulkPut(bundle.badges);
    if (bundle.passages?.length) await db.passages.bulkPut(bundle.passages);
  });
  return { sets: bundle.sets?.length ?? 0, reports: bundle.reports?.length ?? 0 };
}

export async function resetEverything(): Promise<void> {
  await db.transaction("rw", db.tables, async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
  });
}