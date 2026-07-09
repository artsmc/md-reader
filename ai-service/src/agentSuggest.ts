/**
 * Mastra suggest-edit agent (TR.md §1.1).
 *
 * A tools-free, single-shot rewriting agent: it receives a markdown snippet plus
 * surrounding document context in the prompt and returns the rewritten snippet in
 * one completion. Unlike `createDocsAgent` in agent.ts, it needs no tools or
 * reasoning loop — there is nothing to fetch or navigate, so `agent.generate(prompt)`
 * is called once and its text inserted verbatim to replace the original snippet.
 */
import { Agent } from '@mastra/core/agent';
import { inferenceModel } from './inference.js';
import type { ModelTier } from './types.js';

const MODEL_ALIAS: Record<ModelTier, string> = {
  cheap: 'claude-3-haiku',
  smart: 'claude-4.5-sonnet',
};

const INSTRUCTIONS =
  'You are a markdown editing assistant. You receive a snippet of markdown text ' +
  'and its surrounding document context. Rewrite or improve the snippet. ' +
  'Return ONLY the rewritten markdown — no explanation, no preamble, no ' +
  'surrounding text. Your output is inserted verbatim to replace the original snippet.';

export function createSuggestAgent(tier: ModelTier): Agent {
  return new Agent({
    id: 'suggest-edit',
    name: 'Suggest Edit',
    instructions: INSTRUCTIONS,
    model: inferenceModel(MODEL_ALIAS[tier]),
  });
}
