import type { Medium, Passage } from "../lib/types";
import indexRaw from "./works-index.json";
import sources from "./sources.json";
import { MEDIA_WORKS } from "./media-summaries";

/**
 * The library is a set of WORKS, not pre-cut passages. Metadata (counts, a
 * sample) loads eagerly for the picker; the full sentence lists are a separate
 * lazily-imported chunk, and only the set builder needs them.
 */

export interface WorkMeta {
  id: string;
  work: string;
  author: string;
  year?: number;
  medium: Medium;
  themes: string[];
  difficulty: number;
  verbatim: boolean;
  sourceUrl?: string;
  sentenceCount: number;
  groupCount?: number;
  sample: string[];
}

interface WorkRow extends WorkMeta {
  sentences: string[];
  groups?: number[];
  speakers?: (string | null)[];
}

export interface SourceRecord {
  key: string;
  work: string;
  author: string;
  year?: number;
  medium: string;
  themes: string[];
  url: string;
  bytes?: number;
  checksum?: string;
  sentences: number;
  status: string;
}

const indexFile = indexRaw as unknown as { works: WorkMeta[]; generatedAt: string };

/** Downloaded works, metadata only. */
const DOWNLOADED_META: WorkMeta[] = indexFile.works;

export const GENERATED_AT: string = indexFile.generatedAt;

export const WORK_META: WorkMeta[] = [
  ...DOWNLOADED_META,
  ...MEDIA_WORKS.map((w) => ({
    id: w.id,
    work: w.work,
    author: w.author,
    year: w.year,
    medium: w.medium,
    themes: w.themes,
    difficulty: w.difficulty,
    verbatim: w.verbatim,
    sourceUrl: w.sourceUrl,
    sentenceCount: w.sentences.length,
    groupCount: 1,
    sample: w.sentences.slice(0, 4),
  })),
];

export const SOURCES: SourceRecord[] = (sources as unknown as { sources: SourceRecord[] }).sources;
export const CORPUS_NOTE: string = (sources as unknown as { note: string }).note;
export const MEDIA_IN_CORPUS: string[] = [...new Set(WORK_META.map((w) => w.medium))].sort();

let cache: Passage[] | null = null;

function toPassage(row: WorkRow): Passage {
  return {
    id: row.id,
    work: row.work,
    author: row.author,
    year: row.year,
    medium: row.medium,
    themes: row.themes,
    difficulty: row.difficulty,
    text: row.sentences.join(" "),
    sentences: row.sentences,
    groups: row.groups,
    speakers: row.speakers,
    verbatim: row.verbatim,
    sourceUrl: row.sourceUrl,
  };
}

/** Full sentence lists. Imported on demand so first paint stays light. */
export async function loadWorks(): Promise<Passage[]> {
  if (cache) return cache;
  const mod = (await import("./works.json")) as unknown as { default?: { works: WorkRow[] }; works?: WorkRow[] };
  const data = mod.default ?? (mod as unknown as { works: WorkRow[] });
  cache = [...data.works.map(toPassage), ...MEDIA_WORKS];
  return cache;
}

/** Metadata-only passage — enough for provenance badges and the picker. */
export function workById(id: string, extra: Passage[] = []): Passage | undefined {
  const own = extra.find((p) => p.id === id);
  if (own) return own;
  const media = MEDIA_WORKS.find((p) => p.id === id);
  if (media) return media;
  const meta = WORK_META.find((w) => w.id === id);
  if (!meta) return undefined;
  return {
    id: meta.id,
    work: meta.work,
    author: meta.author,
    year: meta.year,
    medium: meta.medium,
    themes: meta.themes,
    difficulty: meta.difficulty,
    text: "",
    sentences: [],
    verbatim: meta.verbatim,
    sourceUrl: meta.sourceUrl,
  };
}

export function totalSentences(): number {
  return WORK_META.reduce((a, w) => a + w.sentenceCount, 0);
}

export function corpusStats(): { works: number; sentences: number; media: number; sources: number } {
  return {
    works: WORK_META.length,
    sentences: totalSentences(),
    media: MEDIA_IN_CORPUS.length,
    sources: SOURCES.filter((s) => s.status === "ok").length,
  };
}