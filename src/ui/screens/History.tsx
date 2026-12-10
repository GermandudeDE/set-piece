import { useEffect, useState } from "react";
import type { GradeReport, SetRecord } from "../../lib/types";
import { listSets, reportsForSet } from "../../lib/db/db";
import { useUi } from "../store";
import { Card, EmptyState, Label, ScoreDial, SectionHead } from "../components/Primitives";

export default function History() {
  const { openSet, setScreen } = useUi();
  const [rows, setRows] = useState<{ set: SetRecord; reports: GradeReport[] }[]>([]);

  useEffect(() => {
    let alive = true;
    listSets(100)
      .then(async (sets) => {
        const out = await Promise.all(sets.map(async (s) => ({ set: s, reports: await reportsForSet(s.id) })));
        if (alive) setRows(out);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <SectionHead kicker="Archive" title="Every set you have started" right={<button className="btn btn-quiet text-xs" onClick={() => setScreen("home")}>Home</button>} />
      {rows.length === 0 ? <EmptyState title="Nothing here yet">Your first set will appear once you build one.</EmptyState> : null}
      <div className="space-y-2">
        {rows.map(({ set, reports }) => {
          const avg = reports.length ? reports.reduce((a, r) => a + r.total, 0) / reports.length : 0;
          return (
            <Card key={set.id} className="flex items-center justify-between gap-4">
              <div>
                <Label>{new Date(set.createdAt).toLocaleString("en-GB")}</Label>
                <div className="font-display text-lg mt-1">{set.focus} set</div>
                <div className="text-xs text-ink-faint mt-1">{set.label}</div>
                <div className="text-xs text-ink-faint mt-1">
                  {reports.length}/{set.tasks.length} marked · {set.completedAt ? "completed" : "unfinished"}
                </div>
              </div>
              <div className="flex items-center gap-3">
                {reports.length > 0 ? <ScoreDial total={Math.round(avg * 10) / 10} size={78} caption="avg" /> : null}
                <div className="flex flex-col gap-1">
                  <button className="btn btn-quiet text-xs" onClick={() => openSet(set)}>
                    Open
                  </button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}