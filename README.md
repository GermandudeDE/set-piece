# Set Piece — English LK writing trainer (Hessen Q3)

A local-first practice app for sentence-level writing craft. You get **one instruction at a time**
against a passage from Shakespeare, Orwell, Conrad, Du Bois, a speech, a poem, or one of the films you
watched — combine, restructure, compress, outline, connect, shift register — and submit it. The app
measures what can be measured (repetition, sentence shapes, grammar, British spelling) *before* any
model is involved, and optionally adds a model's judgement on top.

Marks are shown as XP, ranks and per-criterion bands, and every answer is stored so you can see what
you keep getting wrong.

> Marks here are **practice marks**. The rubric ships as an editable draft until you confirm it against
> the official criteria (see [The rubric is a draft](#the-rubric-is-a-draft)).

## Screenshot

The start screen of the local build, before any set has been played.

![Set Piece start screen](docs/screenshot-app.png)

---

## Quick start (Windows)

```powershell
npm.cmd install          # npm.ps1 is blocked by the default execution policy — use npm.cmd
npm.cmd run dev          # http://localhost:5183
```

Then: **Start the set** → write → **Submit** (or `Ctrl+Enter`).

```powershell
npm.cmd test             # 64 unit tests
npm.cmd run typecheck
npm.cmd run build        # production build in dist/
npm.cmd run corpus       # re-fetch the public-domain corpus
npm.cmd run verify:corpus
```

First run downloads nothing: the corpus is committed in `src/content/`, and the spelling dictionary
is served from `public/dict/`.

---

## Look and feel

Dark by default, with a full light theme (toggle in the header; the choice is stored with your settings,
and the first paint follows it, so there is no flash).

The interface is a small game HUD rather than a dashboard:

* **rank + XP bar** to the next rank, plus a streak counter that survives across days;
* the set as a **level select** — six chips that ink in as you clear them, clickable to jump back;
* **difficulty pips** and an AFB tag on every objective, with the constraints as pills;
* the score as an animated ring with a **grade letter** and a rough **0–15 points** equivalence
  (a convenience, not an official conversion);
* a **badge board** on the lobby, with locked badges dimmed.

While you write, the objective stays pinned beside the answer pad, so the instruction, the source
sentences and the constraints never scroll out of sight.

## The loop

1. **Pick a focus** (`mixed`, `sentence craft`, `summary & outline`, `argument & comment`), a length
   (4–8 tasks), an optional theme filter, and a **seed**. The same seed always rebuilds the same set —
   the builder is deterministic and tested for it.
2. A set draws **different media where possible** (drama, novel, essay, speech, poetry, film summary),
   never reuses a passage, and climbs in difficulty.
3. Each task shows the instruction, the exact source sentences, and the machine-checkable constraints
   (`≤ 61 words`, `exactly 1 sentence`, `banned: and, but`, …).
4. Submit. You get a score, per-criterion bars, **proof marks** on your own text, and (with a model) three
   priority fixes and one model rewrite of your weakest sentence.

## Three grading modes

| Mode | Needs | What happens |
| --- | --- | --- |
| **Offline** | nothing | Deterministic analysis only: repetition, sentence shapes, links, constraints, readability, British spelling, offline grammar rules. Free, instant, works on a plane. |
| **Copy-paste** | any chatbot | The app builds the *identical* prompt (rubric + task + your answer + measured facts + JSON contract). You paste it into ChatGPT/Claude/etc. and paste the JSON reply back. Fenced blocks, chatty preambles, smart quotes and trailing commas are all tolerated; if the reply is unusable you get a **repair instruction** to send back. |
| **BYOK** | a key | One stateless call through the Vercel AI SDK to OpenRouter, Google, Anthropic, OpenAI, Ollama or any OpenAI-compatible endpoint. |

Provider notes:
* Anthropic needs its browser-access header — the app sets it for you.
* Ollama must be started with `OLLAMA_ORIGINS=*` before the browser may call it.
* Every provider has a **Test connection** button that translates the error (401, CORS, wrong model) into something actionable.

## What is measured, and by what

| Criterion | Bucket | Source |
| --- | --- | --- |
| Task fulfilment | Inhalt | Constraint checks + model |
| Content & comprehension | Inhalt | Key-term coverage (summaries) / model |
| Structure & cohesion | Ausdruck | Linker density and functions, clause marking |
| Register & idiom | Ausdruck | Contractions, Americanisms, clichés, wordiness + model |
| Lexical & syntactic variety | Ausdruck | MATTR, repeated lemmas/openings/shapes/3-grams |
| Complexity for LK level | Ausdruck | Sentence length spread, subordination, fragments, run-ons |
| Grammar, spelling & punctuation | Sprachrichtigkeit | **LanguageTool** (authoritative) with offline fallback |

Deterministic scores are formulas, written out in `src/lib/grade/deterministic.ts`, so every mark can be
traced to a number. Merge rules are in `src/lib/grade/merge.ts`:

1. A broken **hard constraint caps task fulfilment at 3–5/10** — no model can talk it away.
2. A model **quote that is not literally in your answer** invalidates that point.
3. LanguageTool findings **cap the accuracy score**, and offline-only checking caps it at 8/10.
4. Otherwise the model's judgement replaces the deterministic proxy.

Accuracy has a 40-token floor on its error rate, so a 15-word drill with two slips lands around 5/10
instead of 0.

## The rubric is a draft

`Settings → Rubric` holds the live rubric: bucket weights, sub-weights, band descriptors and free text
that is injected into every prompt. Defaults are **Inhalt 40 / Ausdruck 40 / Sprachrichtigkeit 20** in
the shape of the Hessian scheme, with AFB I–III anchors — but the official wording could not be fetched
(the ministry site was down for maintenance) and no search engine was reachable, so:

* the rubric is marked `verified: false` and the app says so on the home screen,
* you can paste the official criteria into the notes field and tick **verified**,
* nothing pretends to be an Abitur grade.

## Library and provenance

The library is a set of **works, not excerpts**. `scripts/fetch-corpus.mjs` downloads 13 public-domain
texts once and keeps every usable sentence: **16 works, ~14,800 sentences** (Macbeth, Hamlet, the
Sonnets, Nineteen Eighty-Four, Frankenstein, Heart of Darkness, Kim, The Great Gatsby, A Modest
Proposal, Walden, The Souls of Black Folk, JFK's Inaugural, Give Me Liberty) plus three hand-written
film summaries of *The Circle*, *Ex Machina* and *The Social Dilemma*.

| | |
| --- | --- |
| Sentences per work | 967 Macbeth · 1,600 Hamlet · 822 Sonnets · 1,600 each for the long novels · 47–74 for the speeches · 74 for Swift |
| Stored as | `works-index.json` (metadata + sample, eager) and `works.json` (~1.5 MB, its own **lazy chunk**, 601 KB gzipped — fetched only when you build a set) |
| Slicing | **at generation time**: each task cuts a fresh window out of the whole work, so the same play never repeats a span |

* A source that fails to download is **dropped and logged**, never guessed at — the Library shows
  per-source status, byte counts, sentence counts and checksums. Essays and speeches allow longer
  sentences (78 words) because Swift and Henry would otherwise be filtered out.
* **A span is a random start plus the next 3–8 sentences, inside one block.** Every sentence carries a `group` and a `speaker`. In verse a group is one speech, so a summary can never mix two characters. In prose a group is a **run of consecutive paragraphs of at least four sentences** — novels have plenty of one-sentence paragraphs, so single paragraphs would starve the summary tasks (1984 averages 1.9 sentences per paragraph). Windows stay continuous in the text and never jump between scenes. Drama tasks show the speaker above each line, and the grading prompt names them too.
* **Fragments are refused.** Any sentence starting lower-case (a cut-off clause) or looking like a stage direction never enters the pool, which is why the counts above are lower than the raw text.
* **Nothing is dropped silently.** Over-long stretches are split at semicolons and dashes rather than thrown away, and the build logs what it rejected (`short / long / duplicate / caps / stage-direction`) per work, so you can see the cost of every filter.
* A set uses each work **at most once**, unless you pin fewer works than the set length.
* *Nineteen Eighty-Four* is public domain in Germany (Orwell died 1950) and was fetched from Project
  Gutenberg Australia.
* Film passages are flagged `verbatim: false`. Task prompts say *"hand-written summary of the work – not
  a quotation"*, and the UI stamps them **OUR SUMMARY**. No screenplay line is ever invented.

### Pin the works you are examined on

`Build a set → Works → choose` lists every work with its sentence count; pin one or several. Pinned
works override the theme filter, and a single pinned work fills the whole set — which is exactly what
you want before a **Macbeth** exam:

* press **Macbeth drill** on the lobby (pins Macbeth, sets length 6), or
* press *choose* and tick Macbeth yourself.

Six tasks, six different task kinds, six different spans from across the play — and a fresh set of
spans on every seed.

### Add your own text

`Library → Paste your own text`: paste a scene, an article, a handout (eight sentences or more, since
spans are cut from the whole text). It is split into sentences, tagged, and joins the pool — and can be
pinned like any bundled work. This is also the honest way to include *The Circle* or *Ex Machina*
dialogue you actually have.

## Context discipline

Grading is a **single stateless call**. Nothing from earlier tasks is ever sent.

* Answer is clipped at ~420 tokens before it leaves the app, with a visible warning.
* Prompt ≈ 1.5–2.4k tokens in (rubric + task + source + measured facts + JSON contract), ≤900 out.
* At most **one** repair retry; never a chain of calls.
* In `offline` mode nothing leaves the machine except an optional LanguageTool request (text only).

## Data and privacy

Everything is in this browser's **IndexedDB** (Dexie). Export a JSON backup any time from
`Settings → Data`; import it on another machine. The bureau habit: `Delete all practice data` wipes
sets, answers, reports and badges, keeping your settings.

API keys: with **Keep this session only** ticked (the default) the key is never written to disk. Keys are
otherwise stored in `localStorage`, which is fine on a machine only you use — and not otherwise.

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `npm.ps1 cannot be loaded` | Execution policy. Use `npm.cmd …` for every command. |
| "LanguageTool is rate-limited" | The free public server allows a limited number of requests per minute. Wait a minute, or run a local LanguageTool server and set its URL in Settings. |
| "Ollama" fails instantly | Start Ollama with `OLLAMA_ORIGINS=*`; otherwise it refuses browser origins. |
| Model marks look inflated/deflated | Lower the temperature (0.2 is the default) and check your rubric weights. The prompt forbids score-spreading, but a wrong rubric produces wrong marks. |
| `corpus` script fails for one source | That is expected and handled: the source is dropped, the rest still builds. Re-run later. |

## Project layout

```
src/
  lib/
    types.ts                 shared domain types
    analysis/                text.ts (repetition/syntax/cohesion), style.ts, constraints.ts, spelling.ts, index.ts
    nlp/                     wink-nlp features, web worker, analyzer with Node fallback
    grammar/languagetool.ts  LanguageTool client + offline rules
    tasks/                   rng.ts, generators.ts (10 task kinds), buildSet.ts
    grade/                   rubric.ts, deterministic.ts, merge.ts, run.ts
      llm/ …                 prompt.ts, schema.ts, providers.ts, llm.ts, manual.ts, budget.ts
    game/xp.ts               xp, ranks, streaks, badges
    db/db.ts                 Dexie schema, queries, export/import
    analytics/queries.ts     trends, criterion averages, word frequency, error ledger, CSV
    settings/store.ts        persisted settings (session-only key handling)
  content/                   works.json (lazy chunk), works-index.json, sources.json, media-summaries.ts, index.ts
  ui/                        screens + editorial components (score dial, redline, set strip)
scripts/                     fetch-corpus.mjs, verify-corpus.mjs
tests/                       64 vitest cases
```

## Known limits

* This drills **sentences**, not whole essays. There is no essay grader here, deliberately.
* Content accuracy for non-summary tasks is a conservative default offline; it needs a model to be fair.
* Style findings from LanguageTool (`picky` level) are advisory and are weighted low in accuracy.
* The 0–15 points chip and the S/A/B/C grade letter are presentation only; the 0–100 total is what the rubric computes.
* The film summaries are paraphrase; never present them to a teacher as quotations.