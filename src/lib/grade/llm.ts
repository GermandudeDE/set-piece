import { generateObject, generateText } from "ai";
import type { LlmFeedback, ProviderSettings } from "../types";
import { createModel } from "./providers";
import { llmGradeSchema, parseLlmGrade } from "./schema";
import { buildPrompt, type PromptInput } from "./prompt";
import { OUTPUT_TOKEN_BUDGET } from "./budget";

/**
 * One grading call, at most one repair. No conversation, no history, no chain —
 * that is the whole context strategy.
 */

export interface LlmGradeOutcome {
  ok: boolean;
  feedback?: LlmFeedback;
  error?: string;
  modelInfo: string;
  promptTokens: number;
  notes: string[];
  retried: boolean;
}

function explain(err: unknown, provider: ProviderSettings): string {
  const raw = err instanceof Error ? err.message : String(err);
  const low = raw.toLowerCase();
  if (low.includes("401") || low.includes("invalid api key") || low.includes("unauthorized")) {
    return `${raw} — the API key was rejected.`;
  }
  if (low.includes("cors") || low.includes("failed to fetch") || low.includes("networkerror")) {
    return provider.provider === "ollama"
      ? `${raw} — Ollama needs OLLAMA_ORIGINS=* to accept browser requests.`
      : `${raw} — the request never reached the API (CORS or network). Check your connection or try another provider.`;
  }
  if (low.includes("429") || low.includes("rate")) return `${raw} — rate limited. Wait a moment or pick a smaller model.`;
  if (low.includes("model")) return `${raw} — the model id may be wrong. Check it in Settings.`;
  return raw;
}

export async function gradeWithLlm(input: PromptInput, provider: ProviderSettings): Promise<LlmGradeOutcome> {
  const built = buildPrompt(input);
  const modelInfo = `${provider.provider} · ${provider.model || "(default)"}`;
  const notes = [...built.notes];
  const model = createModel(provider);
  const temperature = Math.max(0, Math.min(1, Number(provider.temperature ?? 0.2)));

  try {
    const result = await generateObject({
      model,
      system: built.system,
      prompt: built.user,
      schema: llmGradeSchema,
      temperature,
      maxOutputTokens: OUTPUT_TOKEN_BUDGET,
      maxRetries: 0,
    });
    const parsed = parseLlmGrade(JSON.stringify(result.object));
    if (!parsed.ok || !parsed.feedback) {
      return { ok: false, error: parsed.error, modelInfo, promptTokens: built.tokens, notes, retried: false };
    }
    return { ok: true, feedback: parsed.feedback, modelInfo, promptTokens: built.tokens, notes, retried: false };
  } catch (firstError) {
    try {
      const result = await generateText({
        model,
        system: built.system,
        prompt: `${built.user}\n\nReply with the JSON object only — no prose, no code fences.`,
        temperature,
        maxOutputTokens: OUTPUT_TOKEN_BUDGET,
        maxRetries: 0,
      });
      const parsed = parseLlmGrade(result.text);
      if (parsed.ok && parsed.feedback) {
        notes.push("The first reply was not usable JSON, so one repair pass was made.");
        return { ok: true, feedback: parsed.feedback, modelInfo, promptTokens: built.tokens, notes, retried: true };
      }
      return { ok: false, error: parsed.error ?? "The model did not return usable JSON.", modelInfo, promptTokens: built.tokens, notes, retried: true };
    } catch {
      return { ok: false, error: explain(firstError, provider), modelInfo, promptTokens: built.tokens, notes, retried: false };
    }
  }
}