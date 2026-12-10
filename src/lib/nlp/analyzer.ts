import type { RawFeatures } from "../types";
import { computeFeatures, loadNlp } from "./features";

/**
 * Single entry point for turning text into features.
 * - Browser: a module worker keeps the main thread free while the model loads.
 * - Node (tests / SSR): direct computation.
 * - Any worker failure: transparent fallback to the main thread, with a note.
 */

let worker: Worker | null = null;
let workerBroken = false;
let seq = 0;
const pending = new Map<number, { resolve: (f: RawFeatures) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();

/** Route: reported to the UI so it can say whether the worker is in use. */
export type NlpRoute = "worker" | "main";
let lastRoute: NlpRoute = "main";
export const getNlpRoute = (): NlpRoute => lastRoute;

function getWorker(): Worker | null {
  if (workerBroken) return null;
  if (worker) return worker;
  if (typeof Worker === "undefined") return null;
  try {
    worker = new Worker(new URL("./nlp.worker.ts", import.meta.url), { type: "module", name: "set-piece-nlp" });
    worker.onmessage = (event: MessageEvent<{ id: number; ok: boolean; features?: RawFeatures; error?: string }>) => {
      const { id, ok, features, error } = event.data;
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      clearTimeout(entry.timer);
      if (ok && features) entry.resolve(features);
      else entry.reject(new Error(error ?? "worker failed"));
    };
    worker.onerror = () => {
      workerBroken = true;
      worker = null;
    };
    return worker;
  } catch {
    workerBroken = true;
    return null;
  }
}

async function viaWorker(text: string): Promise<RawFeatures> {
  const w = getWorker();
  if (!w) throw new Error("no worker");
  const id = ++seq;
  return new Promise<RawFeatures>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error("worker timeout"));
    }, 30_000);
    pending.set(id, { resolve, reject, timer });
    w.postMessage({ id, text });
  });
}

async function viaMain(text: string): Promise<RawFeatures> {
  const nlp = await loadNlp();
  return computeFeatures(nlp, text);
}

export async function getFeatures(text: string, opts?: { useWorker?: boolean }): Promise<RawFeatures> {
  const wantWorker = opts?.useWorker ?? true;
  if (wantWorker && typeof Worker !== "undefined" && !workerBroken) {
    try {
      const features = await viaWorker(text);
      lastRoute = "worker";
      return features;
    } catch {
      // fall through to the main thread; the app stays usable
    }
  }
  lastRoute = "main";
  return viaMain(text);
}

/** Preload the model so the first submitted answer is not the slow one. */
export async function warmNlp(opts?: { useWorker?: boolean }): Promise<void> {
  try {
    await getFeatures("The quick brown fox jumps over the lazy dog.", opts);
  } catch {
    /* warming is best-effort */
  }
}
