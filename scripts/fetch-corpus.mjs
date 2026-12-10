/**
 * Corpus builder — v2.
 *
 * Downloads public-domain texts once and stores EVERY usable sentence per work.
 * Passages are no longer pre-cut: the set builder slices a fresh window out of
 * the whole work at generation time, so the same work yields endless drills.
 *
 * Output:
 *   src/content/works.json        full sentence lists (lazy-loaded by the app)
 *   src/content/works-index.json  light metadata + a sample (eager)
 *   src/content/sources.json      provenance + checksums
 *
 * A source that fails is logged and dropped — never guessed at.
 */
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "src", "content");
const DICT_DIR = path.join(ROOT, "public", "dict");

/** Sentences kept per work. Bounds the bundle without hurting variety. */
const SENTENCE_CAP = 1600;
const SAMPLE_SIZE = 4;

const SOURCES = [
  {
    key: "macbeth",
    work: "Macbeth",
    author: "William Shakespeare",
    year: 1606,
    medium: "drama",
    themes: ["shakespeare", "power", "identity"],
    difficulty: 5,
    script: "verse",
    url: "https://www.gutenberg.org/cache/epub/1533/pg1533.txt",
  },
  {
    key: "hamlet",
    work: "Hamlet",
    author: "William Shakespeare",
    year: 1601,
    medium: "drama",
    themes: ["shakespeare", "identity", "power"],
    difficulty: 5,
    script: "verse",
    url: "https://www.gutenberg.org/cache/epub/1524/pg1524.txt",
  },
  {
    key: "sonnets",
    work: "Shakespeare's Sonnets",
    author: "William Shakespeare",
    year: 1609,
    medium: "poetry",
    themes: ["shakespeare", "identity"],
    difficulty: 6,
    script: "verse",
    url: "https://www.gutenberg.org/cache/epub/1041/pg1041.txt",
  },
  {
    key: "nineteen-eighty-four",
    work: "Nineteen Eighty-Four",
    author: "George Orwell",
    year: 1949,
    medium: "novel",
    themes: ["dystopia", "power", "language"],
    difficulty: 3,
    script: "prose",
    url: "https://gutenberg.net.au/ebooks01/0100021.txt",
  },
  {
    key: "frankenstein",
    work: "Frankenstein",
    author: "Mary Shelley",
    year: 1818,
    medium: "novel",
    themes: ["identity", "power"],
    difficulty: 4,
    script: "prose",
    url: "https://www.gutenberg.org/cache/epub/84/pg84.txt",
  },
  {
    key: "heart-of-darkness",
    work: "Heart of Darkness",
    author: "Joseph Conrad",
    year: 1899,
    medium: "novel",
    themes: ["postcolonial", "identity"],
    difficulty: 5,
    script: "prose",
    url: "https://www.gutenberg.org/cache/epub/219/pg219.txt",
  },
  {
    key: "kim",
    work: "Kim",
    author: "Rudyard Kipling",
    year: 1901,
    medium: "novel",
    themes: ["postcolonial", "identity"],
    difficulty: 4,
    script: "prose",
    url: "https://www.gutenberg.org/cache/epub/2226/pg2226.txt",
  },
  {
    key: "great-gatsby",
    work: "The Great Gatsby",
    author: "F. Scott Fitzgerald",
    year: 1925,
    medium: "novel",
    themes: ["american-dream", "identity"],
    difficulty: 3,
    script: "prose",
    url: "https://www.gutenberg.org/cache/epub/64317/pg64317.txt",
  },
  {
    key: "modest-proposal",
    work: "A Modest Proposal",
    author: "Jonathan Swift",
    year: 1729,
    medium: "essay",
    themes: ["language", "power"],
    difficulty: 5,
    script: "prose",
    url: "https://www.gutenberg.org/cache/epub/1080/pg1080.txt",
  },
  {
    key: "souls-of-black-folk",
    work: "The Souls of Black Folk",
    author: "W. E. B. Du Bois",
    year: 1903,
    medium: "essay",
    themes: ["identity", "postcolonial", "american-dream"],
    difficulty: 4,
    script: "prose",
    url: "https://www.gutenberg.org/cache/epub/408/pg408.txt",
  },
  {
    key: "walden",
    work: "Walden",
    author: "Henry David Thoreau",
    year: 1854,
    medium: "essay",
    themes: ["globalisation", "identity"],
    difficulty: 4,
    script: "prose",
    url: "https://www.gutenberg.org/cache/epub/205/pg205.txt",
  },
  {
    key: "jfk-inaugural",
    work: "Inaugural Address",
    author: "John F. Kennedy",
    year: 1961,
    medium: "speech",
    themes: ["american-dream", "power", "language"],
    difficulty: 3,
    script: "prose",
    url: "https://www.gutenberg.org/cache/epub/3/pg3.txt",
  },
  {
    key: "give-me-liberty",
    work: "Give Me Liberty or Give Me Death",
    author: "Patrick Henry",
    year: 1775,
    medium: "speech",
    themes: ["american-dream", "language", "power"],
    difficulty: 4,
    script: "prose",
    url: "https://www.gutenberg.org/cache/epub/6/pg6.txt",
  },
];

const UA = "Mozilla/5.0 (compatible; SetPieceCorpus/2.0; personal study tool)";

async function fetchText(url, attempt = 1) {
  try {
    const res = await fetch(url, { headers: { "user-agent": UA }, redirect: "follow" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } catch (err) {
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 600 * attempt));
      return fetchText(url, attempt + 1);
    }
    throw err;
  }
}

const normalise = (t) => t.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ");

function stripBoilerplate(text) {
  let t = text;
  const start = t.match(/\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\n/i);
  if (start && start.index !== undefined) t = t.slice(start.index + start[0].length);
  const end = t.search(/\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK/i);
  if (end > 0) t = t.slice(0, end);
  const auEnd = t.search(/^\s*THE END\s*$/im);
  if (auEnd > 0) t = t.slice(0, auEnd);
  return t;
}

const FRONT_MATTER = /project gutenberg|ebook no|prepared by|transcriber|copyright|all rights reserved|this ebook is|distributed proofread|www\.gutenberg|^\s*title:|^\s*author:|^\s*language:|^\s*date/i;

const ABBREV = /\b(Mr|Mrs|Ms|Dr|St|Messrs|Gen|Col|Capt|Lt|Sgt|Rev|Hon|Jr|Sr|vs|etc|e\.g|i\.e|No|vol|Vol|p|pp)\./g;

const countWords = (s) => s.split(/\s+/).filter(Boolean).length;

function splitSentences(paragraph) {
  const guarded = paragraph.replace(ABBREV, (m) => m.replace(/\./g, "\u2024"));
  return guarded
    .split(/(?<=[.!?])\s+(?=[\u201c"'\u2018]?[A-Z])/)
    .map((s) => s.replace(/\u2024/g, ".").trim())
    .filter(Boolean);
}

/** Break an over-long stretch at semicolons/dashes instead of throwing it away. */
function splitLong(sentence, maxWords) {
  if (countWords(sentence) <= maxWords) return [sentence];
  const parts = sentence.split(/(?<=[;:\u2014])\s+(?=[A-Z\u201c"])/).map((x) => x.trim()).filter(Boolean);
  const out = [];
  let buffer = "";
  for (const part of parts) {
    const candidate = buffer ? buffer + " " + part : part;
    if (buffer && countWords(candidate) > maxWords) {
      out.push(buffer);
      buffer = part;
    } else {
      buffer = candidate;
    }
  }
  if (buffer) out.push(buffer);
  return out.length > 0 ? out : [sentence];
}

function sentenceProblem(sentence, maxWords, isVerse = false) {
  const words = countWords(sentence);
  if (words < 4) return "short";
  if (/^[a-z]/.test(sentence)) return "lowercase-start";
  if (words > maxWords) return "long";
  const letters = sentence.replace(/[^A-Za-z]/g, "");
  if (letters.length < 12) return "no-letters";
  const caps = sentence.replace(/[^A-Z]/g, "");
  if (caps.length / Math.max(1, letters.length) > 0.4) return "caps";
  if (FRONT_MATTER.test(sentence.slice(0, 120))) return "front-matter";
  if (isVerse) {
    if (/^[_\[].*[_\]\.]$/.test(sentence)) return "stage-direction";
    if (/\b(Enter|Exeunt|Exit)\b/.test(sentence) && !/["\u201c\u201d]/.test(sentence)) return "stage-direction";
    if (/^(Thunder|Lightning|Flourish|Retreat|Alarum|Hautboys|Sennet|Torches)\b/.test(sentence)) return "stage-direction";
  }
  return null;
}

/** Prose: a group is a paragraph, so a span never straddles a paragraph break. */
function proseUnits(text) {
  const paragraphs = [];
  for (const raw of text.split(/\n\s*\n/)) {
    const block = raw.trim().replace(/\n/g, " ");
    if (!block) continue;
    if (FRONT_MATTER.test(block.slice(0, 200))) continue;
    if (/gutenberg/i.test(block)) continue;
    const sentences = splitSentences(block);
    if (sentences.length > 0) paragraphs.push(sentences);
  }

  // A paragraph in a novel can be one sentence long, so group *runs* of
  // paragraphs: windows stay continuous in the text, and a summary still has
  // four sentences to work with.
  const units = [];
  let current = [];
  let currentWords = 0;
  const flush = () => {
    if (current.length > 0) units.push({ sentences: current, speaker: null });
    current = [];
    currentWords = 0;
  };
  for (const sentences of paragraphs) {
    current.push(...sentences);
    currentWords += sentences.reduce((a, s) => a + countWords(s), 0);
    if (current.length >= 4 && currentWords >= 50) flush();
  }
  flush();
  return units;
}

/**
 * Speaker tags are ALL CAPS ("MACBETH.") or a short title-case name
 * ("Lady Macbeth."). A single ordinary word like "Amen." must NOT count,
 * otherwise real dialogue disappears.
 */
function speakerOf(line) {
  const bare = line.replace(/\.$/, "").trim();
  if (/^[A-Z][A-Z' ]{1,24}$/.test(bare) && bare.split(/\s+/).length <= 4) return bare;
  const titled = line.match(/^([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})\.$/);
  return titled ? titled[1] : null;
}

/**
 * Verse: a group is one speech. Lines are glued only while the same speaker is
 * talking, and a semicolon or a dash is treated as a strong pause — otherwise
 * whole speeches end up as one 60-word "sentence".
 */
function verseUnits(text) {
  const units = [];
  let speaker = null;
  let pending = [];
  let pendingWords = 0;

  const flushSentence = () => {
    if (pending.length === 0) return;
    const sentence = pending.join(" ").replace(/\s+/g, " ").trim();
    pending = [];
    pendingWords = 0;
    if (!sentence) return;
    const last = units[units.length - 1];
    if (last && !last.closed && last.speaker === speaker) last.sentences.push(sentence);
    else units.push({ sentences: [sentence], speaker, closed: false });
  };
  const closeUnit = () => {
    flushSentence();
    const last = units[units.length - 1];
    if (last) last.closed = true;
  };

  for (const rawLine of text.split("\n").map((l) => l.trim())) {
    if (!rawLine) continue;
    if (/^(ACT|SCENE)\s+[IVXLC\d]/i.test(rawLine)) { closeUnit(); continue; }
    if (/^(DRAMATIS|PERSONS|THE END|FINIS)/i.test(rawLine)) { closeUnit(); continue; }
    if (/^\d+$/.test(rawLine)) continue;
    if (/^(enter|exit|exeunt|alarums?|flourish|drums?|trumpets?|sennet|knock|within|aside|scene)\b/i.test(rawLine)) { closeUnit(); continue; }
    if (/^\[[^\]]*\]$/.test(rawLine)) { closeUnit(); continue; }

    const tag = speakerOf(rawLine);
    if (tag) { closeUnit(); speaker = tag; continue; }

    const line = rawLine.replace(/\[[^\]]*\]/g, "").replace(/\([^)]*\)/g, "").trim();
    if (!line) { closeUnit(); continue; }
    if (/^[A-Z][A-Z'\s]{1,20}$/.test(line)) { closeUnit(); continue; }

    pending.push(line);
    pendingWords += countWords(line);
    if (/[.!?\u2026;]["'\u201d]?$/.test(line) || pendingWords >= 30) flushSentence();
  }
  closeUnit();
  return units.filter((u) => u.sentences.length > 0);
}

function collectSentences(source, raw) {
  const text = stripBoilerplate(normalise(raw));
  // Essays and speeches legitimately run long (Swift averages 60+ words).
  const maxWords = source.medium === "essay" || source.medium === "speech" ? 78 : 50;
  const units = source.script === "verse" ? verseUnits(text) : proseUnits(text);

  const seen = new Set();
  const sentences = [];
  const groups = [];
  const speakers = [];
  const drops = {};
  let group = 0;
  let hasSpeakers = false;

  for (const unit of units) {
    let added = 0;
    for (const rawSentence of unit.sentences) {
      for (const s of splitLong(rawSentence, maxWords)) {
        const problem = sentenceProblem(s, maxWords, source.script === "verse");
        if (problem) { drops[problem] = (drops[problem] ?? 0) + 1; continue; }
        const key = s.toLowerCase().replace(/[^a-z]+/g, " ").trim();
        if (key.length < 20 || seen.has(key)) { drops.duplicate = (drops.duplicate ?? 0) + 1; continue; }
        seen.add(key);
        sentences.push(s);
        groups.push(group);
        speakers.push(unit.speaker);
        if (unit.speaker) hasSpeakers = true;
        added += 1;
      }
    }
    if (added > 0) group += 1;
  }

  const shape = (list) => {
    if (list.length <= SENTENCE_CAP) return list;
    const step = list.length / SENTENCE_CAP;
    return Array.from({ length: SENTENCE_CAP }, (_, i) => list[Math.floor(i * step)]);
  };

  return {
    sentences: shape(sentences),
    groups: shape(groups),
    speakers: hasSpeakers ? shape(speakers) : undefined,
    drops,
  };
}

async function copyDictionaries() {
  await fs.mkdir(DICT_DIR, { recursive: true });
  for (const [from, to] of [
    ["node_modules/dictionary-en-gb/index.aff", "en-GB.aff"],
    ["node_modules/dictionary-en-gb/index.dic", "en-GB.dic"],
  ]) {
    await fs.copyFile(path.join(ROOT, from), path.join(DICT_DIR, to));
  }
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const works = [];
  const provenance = [];

  for (const source of SOURCES) {
    try {
      const raw = await fetchText(source.url);
      const collected = collectSentences(source, raw);
      const sentences = collected.sentences;
      if (sentences.length < 30) throw new Error(`only ${sentences.length} usable sentences`);
      works.push({
        id: source.key,
        work: source.work,
        author: source.author,
        year: source.year,
        medium: source.medium,
        themes: source.themes,
        difficulty: source.difficulty,
        verbatim: true,
        sourceUrl: source.url,
        sentences,
        groups: collected.groups,
        ...(collected.speakers ? { speakers: collected.speakers } : {}),
      });
      provenance.push({
        key: source.key,
        work: source.work,
        author: source.author,
        year: source.year,
        medium: source.medium,
        themes: source.themes,
        url: source.url,
        bytes: raw.length,
        checksum: crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16),
        sentences: sentences.length,
        groups: new Set(collected.groups).size,
        status: "ok",
      });
      const dropText = Object.entries(collected.drops).map(([k, v]) => `${k}:${v}`).join(" ") || "none";
      console.log(`ok   ${source.key.padEnd(20)} ${String(sentences.length).padStart(5)} sentences  dropped[${dropText}]  (${raw.length} bytes)`);
    } catch (err) {
      provenance.push({
        key: source.key,
        work: source.work,
        author: source.author,
        year: source.year,
        medium: source.medium,
        themes: source.themes,
        url: source.url,
        sentences: 0,
        status: `failed: ${err instanceof Error ? err.message : String(err)}`,
      });
      console.log(`FAIL ${source.key.padEnd(20)} ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const index = works.map((w) => ({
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
    groupCount: new Set(w.groups).size,
    sample: w.sentences.slice(0, SAMPLE_SIZE),
  }));

  await fs.writeFile(path.join(OUT_DIR, "works.json"), JSON.stringify({ generatedAt: new Date().toISOString(), works }, null, 0), "utf8");
  await fs.writeFile(path.join(OUT_DIR, "works-index.json"), JSON.stringify({ generatedAt: new Date().toISOString(), works: index }, null, 2), "utf8");
  await fs.writeFile(
    path.join(OUT_DIR, "sources.json"),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        note: "Public-domain texts (Project Gutenberg / Project Gutenberg Australia). Nineteen Eighty-Four is public domain in Germany since 2021 (Orwell died 1950). Film passages in media-summaries.ts are hand-written and flagged verbatim:false.",
        sources: provenance,
      },
      null,
      2
    ),
    "utf8"
  );
  await copyDictionaries();
  await fs.rm(path.join(OUT_DIR, "passages.json"), { force: true });

  const total = works.reduce((a, w) => a + w.sentences.length, 0);
  console.log(`\n${works.length}/${SOURCES.length} works, ${total} sentences`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});