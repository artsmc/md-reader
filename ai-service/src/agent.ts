/**
 * Mastra docs-qa agent and its sole tool (TR.md §3).
 *
 * Intentionally minimal per the FRD's MVP boundary: one agent, one tool,
 * no workflow. `readDocFile` mirrors server.js's `resolveSafe()` path-
 * traversal guard so the LLM can never read outside the active corpus root.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createTool } from '@mastra/core/tools';
import { Agent } from '@mastra/core/agent';
import { z } from 'zod';

import { inferenceModel } from './inference.js';
import type { ModelTier } from './types.js';

/**
 * Corpus root the `readDocFile` tool reads relative to. index.ts owns this
 * value and updates it via `setCurrentRoot()` whenever `POST /ask` switches
 * to a new root (TR.md §5, "Re-indexing").
 */
let currentRoot = process.cwd();

export function setCurrentRoot(root: string): void {
  currentRoot = root;
}

/**
 * Resolves `relPath` against `root` and rejects any path that escapes it
 * (mirrors `resolveSafe()` in server.js).
 */
function resolveSafe(root: string, relPath: string): string | null {
  const resolved = path.resolve(root, relPath || '.');
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    return null;
  }
  return resolved;
}

export const readDocFile = createTool({
  id: 'readDocFile',
  description: 'Read a .md file from the current corpus root.',
  inputSchema: z.object({ path: z.string() }),
  execute: async ({ path: relPath }) => {
    const abs = resolveSafe(currentRoot, relPath);
    if (!abs) return { content: '' };
    try {
      return { content: fs.readFileSync(abs, 'utf8') };
    } catch {
      return { content: '' };
    }
  },
});

const MODEL_ALIAS: Record<ModelTier, string> = {
  cheap: 'claude-3-haiku',
  smart: 'claude-4.5-sonnet',
};

const INSTRUCTIONS =
  'You are a documentation Q&A assistant. Answer questions using only the ' +
  'retrieved passages provided in the prompt. Always cite the source file(s) ' +
  'the answer came from. If the provided context is empty or does not contain ' +
  'the answer, say so explicitly rather than guessing.';

/** Builds a docs-qa Agent for the requested model tier (TR.md §4). */
export function createDocsAgent(tier: ModelTier): Agent {
  return new Agent({
    id: 'docs-qa',
    name: 'Docs QA',
    instructions: INSTRUCTIONS,
    model: inferenceModel(MODEL_ALIAS[tier]),
    tools: { readDocFile },
  });
}
