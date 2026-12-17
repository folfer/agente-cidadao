import { createAnthropic } from '@ai-sdk/anthropic';
import { createDeepSeek } from '@ai-sdk/deepseek';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';

/** Picks the chat model from env: LLM_PROVIDER (deepseek | openai | anthropic | ollama) + LLM_MODEL. */
export function modelFromEnv(env = process.env): { model: LanguageModel; modelId: string } {
  const provider = env.LLM_PROVIDER || 'deepseek';
  const modelId = env.LLM_MODEL || (provider === 'deepseek' ? 'deepseek-flash' : undefined);
  if (!modelId) throw new Error(`Set LLM_MODEL for provider "${provider}".`);
  switch (provider) {
    case 'deepseek':
      return { model: createDeepSeek()(modelId), modelId };
    case 'openai':
      return { model: createOpenAI()(modelId), modelId };
    case 'anthropic':
      return { model: createAnthropic()(modelId), modelId };
    case 'ollama':
      return { model: createOpenAICompatible({ name: 'ollama', baseURL: env.OLLAMA_BASE_URL || 'http://localhost:11434/v1' })(modelId), modelId };
    default:
      throw new Error(`Unknown LLM_PROVIDER "${provider}".`);
  }
}

/** USD per 1M tokens. Only list prices we have checked; other models need PRICE_* env vars. */
const PRICES: Record<string, { input: number; cachedInput: number; output: number }> = {
  // DeepSeek list price at peak hours, checked 2026-12-17 (off-peak is half).
  'deepseek-flash': { input: 0.3, cachedInput: 0.006, output: 1.2 },
};

export function pricesFor(modelId: string, env = process.env) {
  if (env.PRICE_INPUT_PER_MTOK && env.PRICE_OUTPUT_PER_MTOK) {
    const input = Number(env.PRICE_INPUT_PER_MTOK);
    return { input, cachedInput: Number(env.PRICE_CACHED_INPUT_PER_MTOK ?? input), output: Number(env.PRICE_OUTPUT_PER_MTOK) };
  }
  return PRICES[modelId];
}
