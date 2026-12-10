import type { AnalysisReport, GrammarIssue } from "../../lib/types";
import { Label } from "./Primitives";

/**
 * The redline: the candidate's own sentence with editorial proof marks, the way
 * a teacher marks a script. Numbers point at the key below.
 */

export function Redline({ text, issues }: { text: string; issues: GrammarIssue[] }) {
  const sorted = [...issues].sort((a, b) => a.offset - b.offset);
  const segments: { text: string; mark?: number }[] = [];
  let cursor = 0;
  let n = 0;

  for (const issue of sorted) {
    if (issue.offset < cursor || issue.offset >= text.length) continue;
    const end = Math.max(issue.offset + Math.max(1, issue.length), issue.offset + 1);
    if (issue.offset > cursor) segments.push({ text: text.slice(cursor, issue.offset) });
    n += 1;
    segments.push({ text: text.slice(issue.offset, Math.min(end, text.length)), mark: n });
    cursor = Math.min(end, text.length);
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor) });

  return (
    <div>
      <div className="prose-passage whitespace-pre-wrap">
        {segments.map((seg, i) =>
          seg.mark ? (
            <mark key={i} className="proof-caret" title={sorted[seg.mark - 1]?.message}>
              {seg.text}
              <sup className="font-mono text-[0.6rem] align-super ml-0.5 text-redline">{seg.mark}</sup>
            </mark>
          ) : (
            <span key={i}>{seg.text}</span>
          )
        )}
      </div>
      {sorted.length > 0 ? (
        <ol className="mt-3 space-y-1.5 text-sm list-none p-0">
          {sorted.slice(0, 12).map((issue, i) => (
            <li key={issue.id} className="flex gap-2">
              <span className="font-mono text-xs text-redline tnum w-4 shrink-0">{i + 1}.</span>
              <span>
                <span className="font-mono text-[0.7rem] uppercase tracking-wider text-ink-faint mr-2">{issue.ruleId}</span>
                {issue.message}
                {issue.suggestions.length > 0 ? (
                  <span className="text-ink-soft">
                    {" "}
                    → <span className="font-display italic">{issue.suggestions.slice(0, 2).join(" / ")}</span>
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-olive mt-2">No marks. Nothing to correct here.</p>
      )}
    </div>
  );
}

function MiniTable({ rows }: { rows: { a: string; b: string | number; c?: string }[] }) {
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map((row, i) => (
          <tr key={`${row.a}-${i}`} className="border-b border-rule last:border-0">
            <td className="py-1 pr-2 align-top">{row.a}</td>
            <td className="py-1 text-right font-mono tabular-nums w-16 align-top">{row.b}</td>
            <td className="py-1 pl-2 text-ink-faint text-xs align-top">{row.c ?? ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AnalysisPanel({ analysis, defaultOpen = false }: { analysis: AnalysisReport; defaultOpen?: boolean }) {
  const { participation, syntax, cohesion, style, spelling } = analysis;

  return (
    <details open={defaultOpen} className="group w-full">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-1 py-1.5 text-ink-soft hover:text-ink">
        <span className="label">Measurements</span>
        <span className="font-mono text-[10.5px] text-ink-faint">
          {analysis.words}w · {analysis.sentences}s · MATTR {participation.mattr.toFixed(2)}
        </span>
        <span className="ml-auto font-mono text-[10px] uppercase tracking-wider text-ink-faint group-open:hidden">open</span>
        <span className="ml-auto hidden font-mono text-[10px] uppercase tracking-wider text-ink-faint group-open:inline">close</span>
      </summary>

      <div className="mt-2 grid gap-5 md:grid-cols-2">
        <div>
          <Label>Repetition</Label>
          <MiniTable
            rows={[
              ...participation.topContent.slice(0, 6).map((w) => ({ a: w.lemma, b: `×${w.count}`, c: w.forms.join(", ") })),
            ]}
          />
          {participation.repeatedOpenings.length > 0 ? (
            <p className="text-xs text-ink-faint mt-2">
              Openings repeated: {participation.repeatedOpenings.map((o) => `${o.word} ×${o.count}`).join(", ")}
            </p>
          ) : null}
          {participation.repeatedNgrams.length > 0 ? (
            <p className="text-xs text-ink-faint mt-1">
              Repeated groups: {participation.repeatedNgrams.map((g) => `"${g.text}" ×${g.count}`).join("; ")}
            </p>
          ) : null}
        </div>

        <div>
          <Label>Sentences</Label>
          <MiniTable rows={syntax.skeletons.map((s) => ({ a: s.signature, b: `×${s.count}`, c: s.example.slice(0, 42) }))} />
          <p className="text-xs text-ink-faint mt-2">
            avg {syntax.avgWords} words (σ {syntax.stdevWords}) · longest {syntax.longestSentence.words} · passives {syntax.passives.length} · clause markers {syntax.clauseMarkers}
          </p>
        </div>

        <div>
          <Label>Cohesion</Label>
          <MiniTable rows={cohesion.connectives.slice(0, 7).map((c) => ({ a: c.word, b: c.fn, c: `×${c.count}` }))} />
          <p className="text-xs text-ink-faint mt-2">
            Missing link types: {cohesion.missingFunctions.join(", ") || "none"} · paragraphs {cohesion.paragraphs}
          </p>
        </div>

        <div>
          <Label>Style & register</Label>
          <MiniTable
            rows={[
              { a: "Flesch reading ease", b: Math.round(style.fres), c: style.readabilityBand },
              { a: "Gunning fog", b: style.fog, c: "years of schooling" },
              { a: "Adverbs", b: style.adverbs },
              { a: "Contractions", b: style.contractions },
              { a: "Abstract nouns", b: style.abstractNouns },
            ]}
          />
          {style.americanisms.length > 0 ? (
            <p className="text-xs text-vermilion mt-2">
              American spellings: {style.americanisms.map((a) => `${a.found} → ${a.better}`).join(", ")}
            </p>
          ) : null}
          {style.cliches.length > 0 ? <p className="text-xs text-ink-faint mt-1">Clichés: {style.cliches.join("; ")}</p> : null}
          {style.wordiness.length > 0 ? (
            <p className="text-xs text-ink-faint mt-1">
              Wordy: {style.wordiness.map((w) => `"${w.word}" → ${w.better}`).join("; ")}
            </p>
          ) : null}
          {spelling.length > 0 ? (
            <p className="text-xs text-vermilion mt-1">
              Spelling: {spelling.map((s) => `${s.word}${s.suggestions[0] ? ` → ${s.suggestions[0]}` : ""}`).join(", ")}
            </p>
          ) : null}
        </div>
      </div>
    </details>
  );
}