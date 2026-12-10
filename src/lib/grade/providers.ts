import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { generateText, type LanguageModel } from "ai";
import type { ProviderId, ProviderSettings } from "../types";

/**
 * BYOK provider registry. Stored keys never leave the browser except as the
 * Authorization header of the provider you chose. Direct browser calls are
 * supported by all of these providers, with two known caveats surfaced in the
 * UI: Anthropic needs its browser-access header, Ollama needs OLLAMA_ORIGINS.
 */

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  needsKey: boolean;
  defaultModel: string;
  models: string[];
  note: string;
}

export const PROVIDERS: ProviderInfo[] = [
  {
    id: "openrouter",
    label: "OpenRouter",
    needsKey: true,
    defaultModel: "openrouter/auto",
    models: ["openrouter/auto", "anthropic/claude-sonnet-4.5", "google/gemini-2.5-flash", "openai/gpt-4o-mini", "meta-llama/llama-3.3-70b-instruct"],
    note: "One key for many models, includes free tiers. Good default.",
  },
  {
    id: "google",
    label: "Google Gemini",
    needsKey: true,
    defaultModel: "gemini-2.5-flash",
    models: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
    note: "Generous free tier and fast JSON mode.",
  },
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    needsKey: true,
    defaultModel: "claude-sonnet-4-5",
    models: ["claude-sonnet-4-5", "claude-haiku-4-5", "claude-opus-4-1"],
    note: "Strong on style feedback. Uses the browser-access header automatically.",
  },
  {
    id: "openai",
    label: "OpenAI",
    needsKey: true,
    defaultModel: "gpt-4o-mini",
    models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"],
    note: "Understands structured output reliably.",
  },
  {
    id: "ollama",
    label: "Ollama (local)",
    needsKey: false,
    defaultModel: "llama3.1",
    models: ["llama3.1", "qwen2.5:7b", "mistral"],
    note: "Fully offline and free. Start Ollama with OLLAMA_ORIGINS=* so the browser may call it.",
  },
  {
    id: "custom",
    label: "Custom OpenAI-compatible",
    needsKey: true,
    defaultModel: "",
    models: [],
    note: "Any endpoint that speaks /v1/chat/completions (LM Studio, vLLM, a proxy…).",
  },
];

export function providerInfo(id: ProviderId): ProviderInfo {
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0]!;
}

export function createModel(settings: ProviderSettings): LanguageModel {
  const apiKey = settings.apiKey?.trim() || "missing-key";
  switch (settings.provider) {
    case "openrouter": {
      const provider = createOpenRouter({ apiKey });
      return provider.chat(settings.model || providerInfo("openrouter").defaultModel);
    }
    case "google": {
      const provider = createGoogle({ apiKey });
      return provider(settings.model || providerInfo("google").defaultModel);
    }
    case "anthropic": {
      const provider = createAnthropic({
        apiKey,
        headers: { "anthropic-dangerous-direct-browser-access": "true" },
      });
      return provider(settings.model || providerInfo("anthropic").defaultModel);
    }
    case "ollama": {
      const provider = createOpenAI({
        baseURL: settings.baseUrl?.trim() || "http://localhost:11434/v1",
        apiKey: "ollama",
      });
      return provider.chat(settings.model || providerInfo("ollama").defaultModel);
    }
    case "custom": {
      const provider = createOpenAI({ baseURL: settings.baseUrl?.trim(), apiKey });
      return provider.chat(settings.model);
    }
    case "openai":
    default: {
      const provider = createOpenAI({ apiKey });
      return provider(settings.model || providerInfo("openai").defaultModel);
    }
  }
}

export interface ConnectionResult {
  ok: boolean;
  message: string;
}

/** One tiny call so a wrong key or wrong model fails loudly, not silently. */
export async function testConnection(settings: ProviderSettings): Promise<ConnectionResult> {
  try {
    const model = createModel(settings);
    const result = await generateText({
      model,
      prompt: "Reply with the single word OK.",
      maxOutputTokens: 16,
      temperature: 0,
      maxRetries: 0,
    });
    const text = (result.text ?? "").trim();
    return { ok: true, message: `Connected. Model replied: "${text.slice(0, 40) || "(empty)"}"` };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const lower = raw.toLowerCase();
    let hint = "";
    if (lower.includes("401") || lower.includes("invalid api key") || lower.includes("unauthorized")) {
      hint = " The key was rejected — check that it is the right key for this provider.";
    } else if (lower.includes("cors") || lower.includes("failed to fetch") || lower.includes("networkerror")) {
      hint =
        settings.provider === "ollama"
          ? " Ollama blocks browser origins by default: start it with OLLAMA_ORIGINS=* and try again."
          : " The request was blocked before reaching the API. Some providers refuse direct browser calls; try OpenRouter, Gemini, OpenAI or Anthropic, all of which allow it.";
    } else if (lower.includes("404") || lower.includes("model")) {
      hint = " The model name may be wrong — copy the exact id from the provider's model list.";
    }
    return { ok: false, message: `${raw}${hint}` };
  }
}