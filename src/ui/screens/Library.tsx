import { useMemo, useState } from "react";
import { CORPUS_NOTE, GENERATED_AT, MEDIA_IN_CORPUS, SOURCES, WORK_META, totalSentences } from "../../content";
import { splitSentences } from "../../lib/nlp/features";
import { addUserPassage, newId } from "../../lib/db/db";
import { THEME_LABELS, type Medium, type Passage } from "../../lib/types";
import { useSettings } from "../../lib/settings/store";
import { usePassages } from "../hooks";
import { Card, EmptyState, Label, SectionHead, Stamp } from "../components/Primitives";

const MEDIA: Medium[] = ["drama", "novel", "essay", "speech", "poetry", "film", "journalism"];

export default function Library() {
  const { byId, own } = usePassages();
  const { settings, update } = useSettings();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const [draft, setDraft] = useState({
    work: "",
    author: "",
    medium: "novel" as Medium,
    difficulty: 3,
    themes: "custom",
    text: "",
  });

  const rows = useMemo(() => {
    const all = [
      ...WORK_META,
      ...own.map((p) => ({
        id: p.id,
        work: p.work,
        author: p.author,
        year: p.year,
        medium: p.medium,
        themes: p.themes,
        difficulty: p.difficulty,
        verbatim: p.verbatim,
        sourceUrl: p.sourceUrl,
        sentenceCount: p.sentences.length,
        sample: p.sentences.slice(0, 4),
        userAdded: true,
      })),
    ];
    const q = query.trim().toLowerCase();
    return q ? all.filter((w) => `${w.work} ${w.author} ${w.themes.join(" ")}`.toLowerCase().includes(q)) : all;
  }, [query, own]);

  const pinned = settings.workIds ?? [];

  async function saveOwn() {
    const sentences = splitSentences(draft.text).filter((s) => s.split(/\s+/).length >= 3);
    if (!draft.work.trim() || sentences.length < 8) {
      setSaved("Needs a title and at least eight sentences (more is better — spans are cut from the whole text).");
      return;
    }
    const passage: Passage = {
      id: `own-${newId()}`,
      work: draft.work.trim(),
      author: draft.author.trim() || "added by you",
      medium: draft.medium,
      themes: draft.themes.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean),
      difficulty: Math.max(1, Math.min(6, draft.difficulty)),
      text: sentences.join(" "),
      sentences,
      verbatim: true,
      note: "Pasted in by you.",
      userAdded: true,
    };
    await addUserPassage(passage);
    setSaved(`Saved "${passage.work}" with ${sentences.length} sentences — it can be pinned in the builder now.`);
    setDraft({ work: "", author: "", medium: "novel", difficulty: 3, themes: "custom", text: "" });
    window.location.reload();
  }

  return (
    <div className="space-y-6">
      <div>
        <Label>Library</Label>
        <h1 className="mt-1.5 text-[1.7rem]">Works, not excerpts</h1>
        <p className="mt-2 max-w-prose text-[13px] text-ink-soft">{CORPUS_NOTE}</p>
        <p className="mt-1 font-mono text-[10px] uppercase tracking-wider text-ink-faint">corpus built {GENERATED_AT.slice(0, 10)}</p>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <Label>Works</Label>
          <div className="mt-1.5 font-mono text-[1.5rem] tnum leading-none">{WORK_META.length + own.length}</div>
        </Card>
        <Card>
          <Label>Sentences</Label>
          <div className="mt-1.5 font-mono text-[1.5rem] tnum leading-none">{totalSentences().toLocaleString("en-GB")}</div>
        </Card>
        <Card>
          <Label>Media</Label>
          <div className="mt-1.5 text-[12.5px]">{MEDIA_IN_CORPUS.join(", ")}</div>
        </Card>
        <Card>
          <Label>Sources fetched</Label>
          <div className="mt-1.5 font-mono text-[1.5rem] tnum leading-none">
            {SOURCES.filter((s) => s.status === "ok").length}
            <span className="text-[13px] text-ink-faint">/{SOURCES.length}</span>
          </div>
        </Card>
      </section>

      <section>
        <SectionHead
          kicker="Browse"
          title="Works in the pool"
          right={<input className="field max-w-[16rem] !py-1.5 !text-[12px]" placeholder="Search…" value={query} onChange={(e) => setQuery(e.target.value)} />}
        />
        <div className="space-y-2">
          {rows.map((w) => {
            const isOpen = open === w.id;
            const isPinned = pinned.includes(w.id);
            return (
              <div key={w.id} className="card p-3">
                <div className="flex items-start gap-3">
                  <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(isOpen ? null : w.id)}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-medium">{w.work}</span>
                      <span className="pill">{w.medium}</span>
                      <span className="pill">{w.sentenceCount} sentences</span>
                      <span className="pill">d{w.difficulty}</span>
                      {w.verbatim ? <Stamp tone="olive">quotation</Stamp> : <Stamp tone="amber">our summary</Stamp>}
                    </div>
                    <div className="mt-1 text-[11.5px] text-ink-faint">
                      {w.author}
                      {w.year ? ` · ${w.year}` : ""} · {w.themes.map((t) => THEME_LABELS[t] ?? t).join(" · ")}
                    </div>
                  </button>
                  <button
                    className={`btn ${isPinned ? "btn-accent" : "btn-quiet"} !px-2 !py-1 !text-[11px]`}
                    onClick={() => update({ workIds: isPinned ? pinned.filter((id) => id !== w.id) : [...pinned, w.id] })}
                  >
                    {isPinned ? "pinned" : "pin"}
                  </button>
                </div>
                {isOpen ? (
                  <div className="mt-3 border-t border-rule pt-2">
                    {w.sample.map((s, i) => (
                      <p key={i} className="prose-passage mb-1 text-[0.95rem]">
                        <span className="mr-2 font-mono text-[10px] align-top text-ink-faint">{i + 1}</span>
                        {s}
                      </p>
                    ))}
                    <p className="mt-1 text-[11px] text-ink-faint">
                      Sample only — tasks cut random windows from all {w.sentenceCount} sentences.
                      {w.sourceUrl ? ` Source: ${w.sourceUrl}` : ""}
                    </p>
                    {byId(w.id)?.note ? <p className="mt-1 text-[11px] text-amber">{byId(w.id)?.note}</p> : null}
                  </div>
                ) : null}
              </div>
            );
          })}
          {rows.length === 0 ? <EmptyState title="Nothing matches">Clear the search.</EmptyState> : null}
        </div>
      </section>

      <section>
        <SectionHead kicker="Provenance" title="Where every sentence came from" />
        <div className="grid gap-2 md:grid-cols-2">
          {SOURCES.map((s) => (
            <div key={s.key} className="card-flat flex items-start justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <div className="text-[13px] font-medium">{s.work}</div>
                <div className="text-[11px] text-ink-faint">
                  {s.author} · {s.medium} · {s.year ?? "?"}
                </div>
                <div className="truncate text-[10.5px] text-ink-faint">{s.url}</div>
              </div>
              <div className="shrink-0 text-right">
                <div className="tnum font-mono text-[13px]">{s.sentences}</div>
                {s.status === "ok" ? <Stamp tone="olive">ok</Stamp> : <Stamp tone="vermilion">failed</Stamp>}
              </div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-ink-faint">
          Failed sources are dropped, never guessed. Run <code className="font-mono">npm.cmd run corpus</code> to rebuild.
        </p>
      </section>

      <section>
        <SectionHead kicker="Add" title="Paste your own text" />
        <Card>
          <p className="text-[13px] text-ink-soft">
            A scene from <em>The Circle</em>, an article, your teacher's handout. Eight sentences or more, because tasks cut spans out
            of the whole text.
          </p>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <div>
              <Label>Work / title</Label>
              <input className="field mt-1" value={draft.work} onChange={(e) => setDraft({ ...draft, work: e.target.value })} />
            </div>
            <div>
              <Label>Author / source</Label>
              <input className="field mt-1" value={draft.author} onChange={(e) => setDraft({ ...draft, author: e.target.value })} />
            </div>
            <div>
              <Label>Medium</Label>
              <select className="field mt-1" value={draft.medium} onChange={(e) => setDraft({ ...draft, medium: e.target.value as Medium })}>
                {MEDIA.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Themes (comma separated)</Label>
              <input className="field mt-1" value={draft.themes} onChange={(e) => setDraft({ ...draft, themes: e.target.value })} />
            </div>
            <div>
              <Label>Difficulty 1–6</Label>
              <input
                className="field mt-1"
                type="number"
                min={1}
                max={6}
                value={draft.difficulty}
                onChange={(e) => setDraft({ ...draft, difficulty: Number(e.target.value) })}
              />
            </div>
          </div>
          <div className="mt-3">
            <Label>Text</Label>
            <textarea
              className="field answer-pad mt-1"
              value={draft.text}
              onChange={(e) => setDraft({ ...draft, text: e.target.value })}
              placeholder="Paste the passage or scene here (8+ sentences)."
            />
          </div>
          <div className="mt-3 flex items-center gap-3">
            <button className="btn" onClick={saveOwn}>
              Add to library
            </button>
            <span className="text-[11px] text-ink-faint">
              {draft.text ? `${splitSentences(draft.text).length} sentences detected` : ""}
            </span>
          </div>
          {saved ? <p className="mt-2 text-[13px] text-olive">{saved}</p> : null}
        </Card>
      </section>
    </div>
  );
}