/// <reference lib="webworker" />
import { computeFeatures, loadNlp } from "./features";

/**
 * The NLP worker. Only raw features cross the boundary — analysis happens on
 * the main thread in pure functions, which keeps this file trivial and testable.
 */

type Req = { id: number; text: string };
type Res = { id: number; ok: true; features: ReturnType<typeof computeFeatures> } | { id: number; ok: false; error: string };

self.onmessage = async (event: MessageEvent<Req>) => {
  const { id, text } = event.data;
  try {
    const nlp = await loadNlp();
    const features = computeFeatures(nlp, text);
    (self as unknown as DedicatedWorkerGlobalScope).postMessage({ id, ok: true, features } satisfies Res);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    (self as unknown as DedicatedWorkerGlobalScope).postMessage({ id, ok: false, error } satisfies Res);
  }
};
