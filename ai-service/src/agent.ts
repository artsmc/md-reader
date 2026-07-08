/**
 * Mastra docs-qa agent and its sole tool (TR.md §4).
 *
 * The agent receives a heading outline of the entire corpus in the prompt and
 * navigates it by calling `readDocFile` across multiple reasoning turns. The
 * tool mirrors server.js's `resolveSafe()` path-traversal guard so the LLM can
 * never read outside the active corpus root, and enforces a per-question read
 * budget (`MAX_READ_CALLS`).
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
 * to a new root.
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

/** Per-question ceiling on `readDocFile` tool calls (TR.md §4). */
const MAX_READ_CALLS = 8;

const MODEL_ALIAS: Record<ModelTier, string> = {
  cheap: 'claude-3-haiku',
  smart: 'claude-4.5-sonnet',
};

const INSTRUCTIONS =
  'You are a documentation Q&A assistant. You have access to a heading outline of the ' +
  'entire corpus in the prompt. Use the readDocFile tool to read files that appear ' +
  'relevant to the question — start with the most promising file(s) based on their ' +
  'headings. Read as few files as needed to answer accurately. Always cite the relative ' +
  'path(s) of the files you read. If after reading the relevant files you still cannot ' +
  'find the answer, say so explicitly rather than guessing.';

/**
 * Builds a docs-qa Agent for the requested model tier (TR.md §4).
 *
 * `readDocFileTool` is constructed fresh on every call so its `readCount`
 * budget is per-question, not per-process. `onFileRead` is invoked only when a
 * file is read successfully within budget; index.ts uses it to collect the
 * `sources` list.
 */
export function createDocsAgent(
  tier: ModelTier,
  onFileRead?: (path: string) => void,
): Agent {
  let readCount = 0;

  const readDocFileTool = createTool({
    id: 'readDocFile',
    description: 'Read a .md file from the current corpus root.',
    inputSchema: z.object({ path: z.string() }),
    execute: async ({ path: relPath }) => {
      if (readCount >= MAX_READ_CALLS) {
        return {
          content: `(budget exceeded — ${MAX_READ_CALLS} files already read for this question; try a more specific question)`,
        };
      }
      const abs = resolveSafe(currentRoot, relPath);
      if (!abs) return { content: '' };
      try {
        const content = fs.readFileSync(abs, 'utf8');
        readCount++;
        onFileRead?.(relPath);
        return { content };
      } catch {
        return { content: '' };
      }
    },
  });

  return new Agent({
    id: 'docs-qa',
    name: 'Docs QA',
    instructions: INSTRUCTIONS,
    model: inferenceModel(MODEL_ALIAS[tier]),
    tools: { readDocFile: readDocFileTool },
  });
}
