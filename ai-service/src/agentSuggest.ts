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
  'You are a markdown editing assistant. You receive a snippet of markdown text, ' +
  'its surrounding document context, and a specific instruction for how to edit it. ' +
  'Follow the instruction exactly. ' +
  'Your ENTIRE response is inserted verbatim, character-for-character, to replace ' +
  'the original snippet in a live document. Because of this:\n' +
  '- Output ONLY the rewritten markdown itself.\n' +
  '- Do NOT include any preamble, lead-in, or framing sentence (e.g. "Here is a ' +
  'rewritten version:", "Sure, here\'s the improved text:", "I\'ve rewritten this ' +
  'as follows:"). These are forbidden even if brief.\n' +
  '- Do NOT wrap the output in a code fence unless the original snippet itself was a ' +
  'code block.\n' +
  '- Do NOT add a closing remark or explanation after the rewritten text.\n' +
  'Correct response for a snippet like "this is a bland sentence": simply the ' +
  'improved sentence, nothing else. Nothing before it, nothing after it.';

export function createSuggestAgent(tier: ModelTier): Agent {
  return new Agent({
    id: 'suggest-edit',
    name: 'Suggest Edit',
    instructions: INSTRUCTIONS,
    model: inferenceModel(MODEL_ALIAS[tier]),
  });
}
