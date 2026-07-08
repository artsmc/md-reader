import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import 'dotenv/config';

const getLitellm = () =>
  createOpenAICompatible({
    name: 'litellm',
    baseURL: process.env.LITELLM_BASE_URL ?? 'http://localhost:4000/v1',
    apiKey: process.env.LITELLM_API_KEY ?? '',
  });

/**
 * Chat/completion model for a given LiteLLM model alias.
 * Model routing (TR §4): 'cheap' → claude-3-haiku; 'smart' → claude-4.5-sonnet.
 */
export const inferenceModel = (model: string) => getLitellm()(model);
