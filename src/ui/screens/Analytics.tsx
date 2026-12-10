import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Answer, GradeReport } from "../../lib/types";
import { db } from "../../lib/db/db";
import { criterionAverages, crutchWords, errorLedger, scoreTrend, sentenceHistogram, summarise, timeVsScore, toCsv, wordFrequency } from "../../lib/analytics/queries";
import { useSettings } from "../../lib/settings/store";
import { useGame } from "../hooks";
import { Card, EmptyState, Label, Meter, ScoreDial, SectionHead, Stat } from "../components/Primitives";

function download(name: string, text: string, mime: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Analytics() {
  const { settings } = useSettings();
  const { reports: liveReports } = useGame();
  const [reports, setReports] = useState<GradeReport[]>([]);
  const [answers, setAnswers] = useState<Answer[]>([]);

  useEffect(() => {
    let alive = true;
    Promise.all([db.reports.orderBy("createdAt").toArray(), db.answers.toArray()])
      .then(([r, a]) => {
        if (!alive) return;
        setReports(r);
        setAnswers(a);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [liveReports.length]);

  const summary = summarise(reports, answers);
  const trend = scoreTrend(reports);
  const criteria = criterionAverages(reports, settings.rubric);
  const words = wordFrequency(reports);
  const crutches = crutchWords(reports);
  const errors = errorLedger(reports);
  const histogram = sentenceHistogram(reports);
  const timing = timeVsScore(reports, answers);

  if (reports.length === 0) {
    return <EmptyState title="No data yet">Mark a few tasks and this page fills itself from the stored reports.</EmptyState>;
  }

  return (
    <div className="space-y-8">
      <div>
        <Label>Data</Label>
        <h1 className="text-3xl mt-1">Your numbers</h1>
        <p className="text-sm text-ink-soft mt-1">
          Everything here is computed from stored reports — no estimates, except the explicit ones marked as proxies.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Card><Stat label="Tasks" value={summary.tasks} /></Card>
        <Card><Stat label="Sets" value={summary.sets} /></Card>
        <Card><Stat label="Average" value={summary.avgTotal} hint="of 100" /></Card>
        <Card><Stat label="Best" value={summary.best} /></Card>
        <Card><Stat label="Words" value={summary.words} /></Card>
        <Card><Stat label="Minutes" value={summary.minutes} /></Card>
      </div>

      <section className="grid gap-6 lg:grid-cols-2">
        <Card>
          <SectionHead kicker="Trend" title="Score per task" />
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trend}>
                <CartesianGrid stroke="var(--color-rule)" strokeDasharray="2 3" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "var(--color-ink-faint)" }} stroke="var(--color-rule)" />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "var(--color-ink-faint)" }} stroke="var(--color-rule)" />
                <Tooltip contentStyle={{ background: "var(--color-paper-raised)", border: "1px solid var(--color-rule)", fontSize: 12 }} />
                <Line type="monotone" dataKey="total" stroke="var(--color-vermilion)" strokeWidth={2} dot={{ r: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <SectionHead kicker="Profile" title="Criteria radar" right={<ScoreDial total={summary.avgTotal} size={72} caption="avg" />} />
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={criteria.map((c) => ({ criterion: c.label.split(" ")[0], score: c.average }))} outerRadius="72%">
                <PolarGrid stroke="var(--color-rule)" />
                <PolarAngleAxis dataKey="criterion" tick={{ fontSize: 10, fill: "var(--color-ink-soft)" }} />
                <Radar dataKey="score" stroke="var(--color-ink)" fill="var(--color-ink)" fillOpacity={0.14} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
          <p className="text-xs text-ink-faint">Scale 0–10, averaged over {reports.length} marked tasks.</p>
        </Card>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <Card>
          <SectionHead kicker="Vocabulary" title="Most used content words" />
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left">
                <th className="label py-1">lemma</th>
                <th className="label py-1 text-right">uses</th>
                <th className="label py-1 text-right">answers</th>
              </tr>
            </thead>
            <tbody>
              {words.map((w) => (
                <tr key={w.lemma} className="border-t border-rule">
                  <td className="py-1">{w.lemma}</td>
                  <td className="py-1 text-right font-mono tabular-nums">{w.count}</td>
                  <td className="py-1 text-right font-mono tabular-nums text-ink-faint">{w.answers}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {crutches.length > 0 ? (
            <p className="text-xs text-vermilion mt-2">
              Crutches (recur across answers): {crutches.map((c) => `${c.lemma} (${c.answers})`).join(", ")}
            </p>
          ) : null}
        </Card>

        <Card>
          <SectionHead kicker="Accuracy" title="Error ledger" />
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left">
                <th className="label py-1">rule</th>
                <th className="label py-1">category</th>
                <th className="label py-1 text-right">count</th>
              </tr>
            </thead>
            <tbody>
              {errors.map((e) => (
                <tr key={e.ruleId} className="border-t border-rule">
                  <td className="py-1 font-mono text-xs">{e.ruleId}</td>
                  <td className="py-1 text-ink-soft">{e.category}</td>
                  <td className="py-1 text-right font-mono tabular-nums">{e.count}</td>
                </tr>
              ))}
              {errors.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-2 text-ink-faint">
                    No findings recorded.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Card>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <Card>
          <SectionHead kicker="Shape" title="Sentence length distribution" />
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={histogram}>
                <CartesianGrid stroke="var(--color-rule)" strokeDasharray="2 3" vertical={false} />
                <XAxis dataKey="bucket" tick={{ fontSize: 10, fill: "var(--color-ink-faint)" }} stroke="var(--color-rule)" />
                <YAxis tick={{ fontSize: 10, fill: "var(--color-ink-faint)" }} stroke="var(--color-rule)" allowDecimals={false} />
                <Tooltip contentStyle={{ background: "var(--color-paper-raised)", border: "1px solid var(--color-rule)", fontSize: 12 }} />
                <Bar dataKey="count" fill="var(--color-ink)" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <SectionHead kicker="Time" title="Seconds spent vs mark" />
          <table className="w-full text-sm">
            <tbody>
              {timing.slice(-10).reverse().map((t, i) => (
                <tr key={`${t.taskId}-${i}`} className="border-t border-rule">
                  <td className="py-1 font-mono text-xs text-ink-faint">{t.taskId.split("-")[0]}</td>
                  <td className="py-1 w-32">
                    <Meter value={t.total} max={100} />
                  </td>
                  <td className="py-1 text-right font-mono tabular-nums">{Math.round(t.seconds / 60)} min</td>
                  <td className="py-1 text-right font-mono tabular-nums w-14">{t.total.toFixed(0)}</td>
                </tr>
              ))}
              {timing.length === 0 ? (
                <tr>
                  <td className="py-2 text-ink-faint">No timing stored yet.</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Card>
      </section>

      <div className="flex gap-2">
        <button className="btn" onClick={() => download(`set-piece-scores-${Date.now()}.csv`, toCsv(reports), "text/csv")}>
          Export scores (CSV)
        </button>
        <button
          className="btn btn-quiet"
          onClick={() => download(`set-piece-data-${Date.now()}.json`, JSON.stringify(reports, null, 2), "application/json")}
        >
          Export reports (JSON)
        </button>
      </div>
    </div>
  );
}