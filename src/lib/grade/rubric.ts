import type { BucketId, Rubric, RubricCriterion } from "../types";

/**
 * The rubric is data, not code: it is stored in Settings, editable in the app,
 * and injected verbatim into every grading prompt.
 *
 * HONESTY NOTE — the bucket weights below (Inhalt 40 / Ausdruck 40 /
 * Sprachrichtigkeit 20) are a DRAFT placeholder in the shape of the Hessian
 * scheme. The official KCGO/Landesabitur wording could not be fetched (the
 * ministry site was down for maintenance), so `verified` stays false until the
 * criteria are pasted in from the official document and confirmed with the
 * teacher. Nothing in the app presents these weights as official.
 */

const descriptor = (band: [number, number], text: string) => ({ band, text });

export const DEFAULT_RUBRIC: Rubric = {
  id: "he-lk-draft-1",
  name: "Hessen LK English — drafting rubric",
  version: 1,
  source:
    "Draft. Structure follows the KMK Bildungsstandards Englisch (Allgemeine Hochschulreife) and the three Anforderungsbereiche I–III; the bucket weighting is a placeholder to be replaced with the KCGO/Kultusministerium wording.",
  verified: false,
  notes:
    "Paste the official criteria into Settings → Rubric to replace this draft. Sub-weights are shares within a bucket and must add up to 1.0 per bucket.",
  buckets: [
    { id: "inhalt", label: "Inhalt", weight: 40, note: "Task fulfilment, comprehension, accuracy of content" },
    { id: "ausdruck", label: "Ausdrucksvermögen", weight: 40, note: "Structure, register, variety, complexity" },
    { id: "richtigkeit", label: "Sprachrichtigkeit", weight: 20, note: "Grammar, spelling, punctuation" },
  ],
  criteria: [
    {
      id: "task_fit",
      label: "Task fulfilment",
      bucket: "inhalt",
      bucketLabel: "Inhalt",
      weight: 0.5,
      afb: ["I"],
      guidance:
        "Did the answer actually do what was asked (the required transformation, the word limit, the sentence count, the forbidden words)? Losing content or ignoring a constraint caps this score.",
      descriptors: [
        descriptor([0, 2], "Task not done, or the instruction was misunderstood."),
        descriptor([3, 5], "Task attempted but a constraint is broken or content is lost."),
        descriptor([6, 8], "Task done and constraints kept; small losses of nuance."),
        descriptor([9, 10], "Task done exactly, with all information preserved."),
      ],
    },
    {
      id: "content_accuracy",
      label: "Content & comprehension",
      bucket: "inhalt",
      bucketLabel: "Inhalt",
      weight: 0.5,
      afb: ["II"],
      guidance:
        "Is what the answer says about the text true and central? Penalise invented detail, misreading, or a summary that keeps trivia and drops the main claim.",
      descriptors: [
        descriptor([0, 2], "Misreads the text or invents content."),
        descriptor([3, 5], "Partly accurate; keeps detail, misses the central point."),
        descriptor([6, 8], "Accurate and central; one detail misplaced."),
        descriptor([9, 10], "Precisely accurate, central claim captured, nothing invented."),
      ],
    },
    {
      id: "structure",
      label: "Structure & cohesion",
      bucket: "ausdruck",
      bucketLabel: "Ausdrucksvermögen",
      weight: 0.25,
      afb: ["II"],
      guidance:
        "Is the answer organised (main clause carries the main idea, subordination carries the rest) and are the links between ideas explicit and correct?",
      descriptors: [
        descriptor([0, 2], "Unstructured; juxtaposition, no logical links."),
        descriptor([3, 5], "Understandable but loose; links vague or overused."),
        descriptor([6, 8], "Clear organisation and working links."),
        descriptor([9, 10], "Deliberate architecture; links precise and unobtrusive."),
      ],
    },
    {
      id: "register",
      label: "Register & idiom",
      bucket: "ausdruck",
      bucketLabel: "Ausdrucksvermögen",
      weight: 0.25,
      afb: ["III"],
      guidance:
        "Is the register right for the task (formal analysis vs. spoken comment), is the idiom English rather than translated German, and is British English kept consistently?",
      descriptors: [
        descriptor([0, 2], "Wrong register throughout; Germanisms; mixed spelling."),
        descriptor([3, 5], "Register slips; some unidiomatic phrasing."),
        descriptor([6, 8], "Consistent register, mostly idiomatic, British English kept."),
        descriptor([9, 10], "Assured, idiomatic, register exactly right."),
      ],
    },
    {
      id: "variety",
      label: "Lexical & syntactic variety",
      bucket: "ausdruck",
      bucketLabel: "Ausdrucksvermögen",
      weight: 0.25,
      afb: ["III"],
      guidance:
        "Does the answer avoid repeating the same words, openings and sentence shapes? Repetition of the source's vocabulary is not variety.",
      descriptors: [
        descriptor([0, 2], "Heavy repetition of words and sentence shapes."),
        descriptor([3, 5], "Some repetition; two or three sentences share a shape."),
        descriptor([6, 8], "Varied vocabulary and openings; shapes differ."),
        descriptor([9, 10], "Range used purposefully; no filler repetition."),
      ],
    },
    {
      id: "complexity",
      label: "Complexity for LK level",
      bucket: "ausdruck",
      bucketLabel: "Ausdrucksvermögen",
      weight: 0.25,
      afb: ["III"],
      guidance:
        "Is the syntax ambitious enough for the Leistungskurs (B2+/C1) without collapsing into run-ons? Both over-simple and over-stuffed sentences lose points.",
      descriptors: [
        descriptor([0, 2], "Simple sentences only, or unreadable run-ons."),
        descriptor([3, 5], "Mostly simple; subordination rare or clumsy."),
        descriptor([6, 8], "Good subordination and control; occasional overload."),
        descriptor([9, 10], "Confident complex syntax, never out of control."),
      ],
    },
    {
      id: "accuracy",
      label: "Grammar, spelling & punctuation",
      bucket: "richtigkeit",
      bucketLabel: "Sprachrichtigkeit",
      weight: 1,
      afb: ["I"],
      guidance:
        "Count real errors, weighted by how much they disturb meaning. Do not invent errors: the LanguageTool findings are authoritative and are given to you.",
      descriptors: [
        descriptor([0, 2], "Errors throughout; meaning often obscured."),
        descriptor([3, 5], "Frequent errors that a reader notices."),
        descriptor([6, 8], "Occasional slips; meaning always clear."),
        descriptor([9, 10], "Essentially error-free."),
      ],
    },
  ],
};

export interface AggregateResult {
  buckets: Record<BucketId, number>;
  total: number;
  weighted: Record<string, number>;
}

/** Bucket score 0-10, total 0-100. Missing criteria count as absent, not zero. */
export function aggregate(scores: Record<string, number>, rubric: Rubric): AggregateResult {
  const buckets: Record<BucketId, number> = { inhalt: 0, ausdruck: 0, richtigkeit: 0 };
  const weighted: Record<string, number> = {};

  for (const bucket of rubric.buckets) {
    const criteria = rubric.criteria.filter((c) => c.bucket === bucket.id);
    let sum = 0;
    let weightSum = 0;
    for (const c of criteria) {
      const score = scores[c.id];
      if (typeof score !== "number" || Number.isNaN(score)) continue;
      const clamped = Math.max(0, Math.min(10, score));
      sum += clamped * c.weight;
      weightSum += c.weight;
    }
    buckets[bucket.id] = Math.round((weightSum > 0 ? sum / weightSum : 0) * 10) / 10;
  }

  let total = 0;
  for (const bucket of rubric.buckets) {
    total += (bucket.weight / 100) * buckets[bucket.id] * 10;
  }

  for (const c of rubric.criteria) {
    const bucket = rubric.buckets.find((b) => b.id === c.bucket);
    const bucketWeight = bucket?.weight ?? 0;
    const score = scores[c.id] ?? 0;
    weighted[c.id] = Math.round(bucketWeight / 100 * c.weight * score * 10 * 10) / 10;
  }

  return { buckets, total: Math.round(total * 10) / 10, weighted };
}

export function criteriaFor(rubric: Rubric, bucket: BucketId): RubricCriterion[] {
  return rubric.criteria.filter((c) => c.bucket === bucket);
}

/** Clamps weights so a hand-edited rubric cannot produce a nonsensical total. */
export function sanitiseRubric(rubric: Rubric): Rubric {
  const buckets = rubric.buckets.map((b) => ({ ...b, weight: Math.max(0, Number(b.weight) || 0) }));
  const bucketTotal = buckets.reduce((a, b) => a + b.weight, 0) || 100;
  const normalised = buckets.map((b) => ({ ...b, weight: Math.round(b.weight / bucketTotal * 1000) / 10 }));

  const criteria = rubric.criteria.map((c) => {
    const sameBucket = rubric.criteria.filter((x) => x.bucket === c.bucket);
    const sum = sameBucket.reduce((a, x) => a + (Number(x.weight) || 0), 0) || 1;
    return { ...c, weight: Math.round((Number(c.weight) || 0) / sum * 1000) / 1000 };
  });

  return { ...rubric, buckets: normalised, criteria };
}

/** Compact rubric block for the LLM prompt (~250 tokens, deliberately terse). */
export function rubricForPrompt(rubric: Rubric): string {
  const lines: string[] = [];
  lines.push(`Rubric: ${rubric.name} (${rubric.verified ? "confirmed by the user" : "DRAFT - weights are placeholders"}).`);
  lines.push(`Buckets: ${rubric.buckets.map((b) => `${b.label} ${b.weight}%`).join(" · ")}`);
  for (const c of rubric.criteria) {
    const bands = c.descriptors.map((d) => `${d.band[0]}-${d.band[1]}: ${d.text}`).join(" | ");
    lines.push(`- ${c.id} (${c.label}, ${c.bucketLabel}, AFB ${c.afb.join("/")}, weight ${c.weight}): ${c.guidance} Bands → ${bands}`);
  }
  return lines.join("\n");
}