/** Sanity gate for the corpus: counts, sentence hygiene, index consistency. */
import fs from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const worksFile = JSON.parse(await fs.readFile(path.join(ROOT, "src", "content", "works.json"), "utf8"));
const indexFile = JSON.parse(await fs.readFile(path.join(ROOT, "src", "content", "works-index.json"), "utf8"));
const sources = JSON.parse(await fs.readFile(path.join(ROOT, "src", "content", "sources.json"), "utf8"));

const problems = [];
const FRONT = /project gutenberg|ebook no|copyright|all rights reserved|distributed proofread/i;

for (const w of worksFile.works) {
  const id = w.id;
  if (!w.work || !w.author || !w.medium) problems.push(`${id}: missing metadata`);
  if (!Array.isArray(w.themes) || w.themes.length === 0) problems.push(`${id}: no themes`);
  if (!Number.isFinite(w.difficulty) || w.difficulty < 1 || w.difficulty > 6) problems.push(`${id}: difficulty out of range`);
  if (!Array.isArray(w.sentences) || w.sentences.length < 8) problems.push(`${id}: fewer than 8 sentences`);

  if (w.groups) {
    if (w.groups.length !== w.sentences.length) problems.push(`${id}: groups length mismatch`);
    else {
      const seenGroups = new Set();
      let prev = null;
      for (const g of w.groups) {
        if (g !== prev) {
          if (seenGroups.has(g)) problems.push(`${id}: group ${g} is not contiguous`);
          seenGroups.add(g);
          prev = g;
        }
      }
    }
  }
  if (w.speakers && w.speakers.length !== w.sentences.length) problems.push(`${id}: speakers length mismatch`);
  if (w.speakers) {
    const named = w.speakers.filter(Boolean).length;
    if (named === 0) problems.push(`${id}: speakers present but empty`);
  }

  const seen = new Set();
  for (const s of w.sentences ?? []) {
    const words = s.split(/\s+/).length;
    if (words < 4 || words > 90) problems.push(`${id}: sentence length ${words}`);
    if (FRONT.test(s)) problems.push(`${id}: boilerplate leaked: ${s.slice(0, 40)}`);
    const letters = s.replace(/[^A-Za-z]/g, "");
    const caps = s.replace(/[^A-Z]/g, "");
    if (letters.length > 0 && caps.length / letters.length > 0.5) problems.push(`${id}: shouting caps: ${s.slice(0, 40)}`);
    const key = s.toLowerCase().replace(/[^a-z]+/g, " ").trim();
    if (seen.has(key)) problems.push(`${id}: duplicate sentence`);
    seen.add(key);
  }
}

for (const meta of indexFile.works) {
  const match = worksFile.works.find((w) => w.id === meta.id);
  if (!match) problems.push(`${meta.id}: in index but not in works`);
  else if (match.sentences.length !== meta.sentenceCount) problems.push(`${meta.id}: index count mismatch`);
}

const total = worksFile.works.reduce((a, w) => a + w.sentences.length, 0);
console.log(`works: ${worksFile.works.length}`);
console.log(`sentences: ${total}`);
console.log(`sources ok: ${sources.sources.filter((s) => s.status === "ok").length}/${sources.sources.length}`);
for (const w of worksFile.works.slice().sort((a, b) => b.sentences.length - a.sentences.length)) {
  console.log(`  ${String(w.sentences.length).padStart(5)}  ${w.id.padEnd(22)} ${w.medium}`);
}
const media = [...new Set(worksFile.works.map((w) => w.medium))];
console.log(`media: ${media.join(", ")}`);

const unique = [...new Set(problems)];
console.log(unique.length === 0 ? "corpus OK" : `PROBLEMS (${unique.length}):\n  ${unique.slice(0, 15).join("\n  ")}`);
process.exit(unique.length === 0 ? 0 : 1);