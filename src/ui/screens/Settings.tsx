import { useRef, useState } from "react";
import { PROVIDERS, providerInfo, testConnection } from "../../lib/grade/providers";
import { DEFAULT_RUBRIC } from "../../lib/grade/rubric";
import { exportAll, importAll, resetEverything } from "../../lib/db/db";
import type { BucketId, ProviderId } from "../../lib/types";
import { useSettings } from "../../lib/settings/store";
import { Card, Label, SectionHead, Stamp } from "../components/Primitives";

export default function Settings() {
  const { settings, update, updateProvider, setRubric, resetRubric, resetAll } = useSettings();
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const info = providerInfo(settings.provider.provider);
  const rubric = settings.rubric;

  async function runTest() {
    setTesting(true);
    setTest(null);
    try {
      setTest(await testConnection(settings.provider));
    } finally {
      setTesting(false);
    }
  }

  function setBucketWeight(id: BucketId, weight: number) {
    setRubric({ ...rubric, buckets: rubric.buckets.map((b) => (b.id === id ? { ...b, weight } : b)) });
  }

  function setCriterionWeight(criterionId: string, weight: number) {
    setRubric({ ...rubric, criteria: rubric.criteria.map((c) => (c.id === criterionId ? { ...c, weight } : c)) });
  }

  async function doExport() {
    const bundle = await exportAll();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `set-piece-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function doImport(file: File) {
    try {
      const bundle = JSON.parse(await file.text());
      const result = await importAll(bundle);
      setNote(`Imported ${result.sets} sets and ${result.reports} reports.`);
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <Label>Settings</Label>
        <h1 className="text-3xl mt-1">How it marks, and who marks</h1>
      </div>

      <section>
        <SectionHead kicker="Model (optional)" title="BYOK provider" />
        <Card>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <Label>Provider</Label>
              <select
                className="field mt-1"
                value={settings.provider.provider}
                onChange={(e) => {
                  const provider = e.target.value as ProviderId;
                  updateProvider({ provider, model: providerInfo(provider).defaultModel });
                  setTest(null);
                }}
              >
                {PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-ink-faint mt-1">{info.note}</p>
            </div>

            <div>
              <Label>Model id</Label>
              <input
                className="field mt-1 font-mono text-sm"
                list="model-options"
                value={settings.provider.model}
                placeholder={info.defaultModel || "model id"}
                onChange={(e) => updateProvider({ model: e.target.value })}
              />
              <datalist id="model-options">
                {info.models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            {settings.provider.provider !== "ollama" ? (
              <div>
                <Label>API key</Label>
                <input
                  className="field mt-1 font-mono text-sm"
                  type="password"
                  value={settings.provider.apiKey}
                  onChange={(e) => updateProvider({ apiKey: e.target.value })}
                  placeholder="stored in this browser"
                />
                <label className="flex items-center gap-2 text-xs text-ink-soft mt-2">
                  <input
                    type="checkbox"
                    checked={settings.provider.sessionOnly}
                    onChange={(e) => updateProvider({ sessionOnly: e.target.checked })}
                  />
                  Keep this session only (never written to disk)
                </label>
              </div>
            ) : null}

            {settings.provider.provider === "ollama" || settings.provider.provider === "custom" ? (
              <div>
                <Label>Base URL</Label>
                <input
                  className="field mt-1 font-mono text-sm"
                  value={settings.provider.baseUrl ?? ""}
                  placeholder={settings.provider.provider === "ollama" ? "http://localhost:11434/v1" : "https://your-endpoint/v1"}
                  onChange={(e) => updateProvider({ baseUrl: e.target.value })}
                />
                {settings.provider.provider === "ollama" ? (
                  <p className="text-xs text-ink-faint mt-1">Start Ollama with OLLAMA_ORIGINS=* so the browser may call it.</p>
                ) : null}
              </div>
            ) : null}

            <div>
              <Label>Temperature · {settings.provider.temperature.toFixed(1)}</Label>
              <input
                className="w-full mt-2"
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={settings.provider.temperature}
                onChange={(e) => updateProvider({ temperature: Number(e.target.value) })}
              />
              <p className="text-xs text-ink-faint">Low values keep marking consistent. 0.2 is the default.</p>
            </div>
          </div>

          <div className="flex items-center gap-3 mt-4">
            <button className="btn btn-quiet" onClick={runTest} disabled={testing}>
              {testing ? "Testing…" : "Test connection"}
            </button>
            {test ? (
              <span className={`text-sm ${test.ok ? "text-olive" : "text-vermilion"}`}>
                {test.ok ? "✓ " : "✕ "}
                {test.message}
              </span>
            ) : null}
          </div>
        </Card>
      </section>

      <section>
        <SectionHead kicker="Grammar" title="LanguageTool" />
        <Card>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.languageTool} onChange={(e) => update({ languageTool: e.target.checked })} />
            Use LanguageTool for real grammar, spelling and style checks
          </label>
          <p className="text-xs text-ink-faint mt-1">
            The free public server is CORS-open and needs no key; anonymous use is rate-limited. If it is unreachable, offline rules run
            instead and the accuracy score is capped at 8/10.
          </p>
          <div className="grid gap-3 md:grid-cols-2 mt-3">
            <div>
              <Label>Variant</Label>
              <select
                className="field mt-1"
                value={settings.languageVariant}
                onChange={(e) => update({ languageVariant: e.target.value as "en-GB" | "en-US" })}
              >
                <option value="en-GB">British English (default for Hessen)</option>
                <option value="en-US">American English</option>
              </select>
            </div>
            <div>
              <Label>Server URL (optional, for a local server)</Label>
              <input
                className="field mt-1 font-mono text-xs"
                value={settings.languageToolUrl ?? ""}
                placeholder="https://api.languagetool.org/v2/check"
                onChange={(e) => update({ languageToolUrl: e.target.value })}
              />
            </div>
          </div>
        </Card>
      </section>

      <section>
        <SectionHead
          kicker="Rubric"
          title="What the marks mean"
          right={rubric.verified ? <Stamp tone="olive">confirmed</Stamp> : <Stamp tone="amber">draft</Stamp>}
        />
        <Card>
          <p className="text-sm text-ink-soft">{rubric.source}</p>
          <label className="flex items-center gap-2 text-sm mt-3">
            <input type="checkbox" checked={rubric.verified} onChange={(e) => setRubric({ ...rubric, verified: e.target.checked })} />
            I have checked this against the official criteria / my teacher
          </label>

          <div className="grid gap-3 md:grid-cols-3 mt-4">
            {rubric.buckets.map((b) => (
              <div key={b.id}>
                <Label>{b.label} weight %</Label>
                <input
                  className="field mt-1 font-mono"
                  type="number"
                  min={0}
                  max={100}
                  value={b.weight}
                  onChange={(e) => setBucketWeight(b.id, Number(e.target.value))}
                />
                <p className="text-xs text-ink-faint mt-1">{b.note}</p>
              </div>
            ))}
          </div>

          <div className="mt-5">
            <Label>Sub-weights inside each bucket</Label>
            <div className="grid gap-2 md:grid-cols-2 mt-2">
              {rubric.criteria.map((c) => (
                <div key={c.id} className="flex items-center gap-2">
                  <span className="text-sm flex-1">
                    {c.label} <span className="text-ink-faint text-xs">({c.bucketLabel})</span>
                  </span>
                  <input
                    className="field w-20 font-mono text-sm"
                    type="number"
                    min={0}
                    max={1}
                    step={0.05}
                    value={c.weight}
                    onChange={(e) => setCriterionWeight(c.id, Number(e.target.value))}
                  />
                </div>
              ))}
            </div>
            <p className="text-xs text-ink-faint mt-1">Weights are re-normalised so each bucket sums to 1.0.</p>
          </div>

          <div className="mt-5">
            <Label>Official criteria / notes (sent to the model with every mark)</Label>
            <textarea
              className="field mt-1 h-28 text-sm"
              value={rubric.notes}
              onChange={(e) => setRubric({ ...rubric, notes: e.target.value })}
              placeholder="Paste the KCGO / teacher wording here once you have it."
            />
          </div>

          <div className="flex gap-2 mt-3">
            <button className="btn btn-quiet text-xs" onClick={resetRubric}>
              Reset to the draft
            </button>
            <button
              className="btn btn-quiet text-xs"
              onClick={() => setRubric({ ...DEFAULT_RUBRIC, name: rubric.name, verified: rubric.verified })}
            >
              Restore default weights
            </button>
          </div>
        </Card>
      </section>

      <section>
        <SectionHead kicker="Data" title="Yours, and portable" />
        <Card>
          <p className="text-sm text-ink-soft">
            Everything lives in this browser's IndexedDB. Export before clearing site data, or to move to another machine.
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            <button className="btn btn-quiet" onClick={doExport}>
              Export everything (JSON)
            </button>
            <button className="btn btn-quiet" onClick={() => fileRef.current?.click()}>
              Import a backup
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) doImport(file);
              }}
            />
            <button
              className="btn btn-quiet"
              onClick={async () => {
                if (!confirm("Delete every set, answer, report and badge? Settings stay.")) return;
                await resetEverything();
                resetAll();
                setNote("All practice data deleted.");
              }}
            >
              Delete all practice data
            </button>
          </div>
          {note ? <p className="text-sm mt-2 text-ink-soft">{note}</p> : null}
        </Card>
      </section>

      <section>
        <SectionHead kicker="Honesty" title="What this app does not do" />
        <Card>
          <ul className="text-sm space-y-2 list-none p-0">
            <li>— It does not invent quotations. Passages marked <em>our summary</em> are written by us, not script lines.</li>
            <li>— It does not send your answers anywhere unless you switch on BYOK, enable LanguageTool, or paste into a chatbot yourself.</li>
            <li>— It does not replace your teacher: the rubric is a draft until you confirm it against the official document.</li>
            <li>— It does not grade essays. This is sentence-level craft, one exercise at a time.</li>
          </ul>
        </Card>
      </section>
    </div>
  );
}