import { estimateTokens } from "./budget";
import { renderForClipboard, type PromptInput } from "./prompt";
import { parseLlmGrade, repairPrompt } from "./schema";

/**
 * Copy-paste mode: same prompt, rendered for a chatbot the user already pays
 * for. The only thing this mode adds is tolerance when the reply comes back
 * wrapped in prose.
 */

export interface ManualPrompt {
  text: string;
  tokens: number;
}

export function manualPrompt(input: PromptInput): ManualPrompt {
  const text = renderForClipboard(input);
  return { text, tokens: estimateTokens(text) };
}

export const parseManualReply = parseLlmGrade;
export const repairInstruction = repairPrompt;