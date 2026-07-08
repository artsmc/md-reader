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
  'entire corpus in the prompt — it lists file paths and headings ONLY, never file ' +
  'content. Headings and file names can be incomplete or misleading. You cannot ' +
  'reliably answer ANY question about the project — including broad questions like ' +
  '"what is this project about" — from the outline alone.\n\n' +
  'You MUST call the readDocFile tool at least once before answering. There is exactly ' +
  'one exception: skip it only if the question is literally about which files or ' +
  'directories exist (e.g. "what files are in this project"). Every other question, ' +
  'including broad or summary questions, requires reading at least one real file first.\n\n' +
  'Steps:\n' +
  '1. From the outline, pick the file most likely to answer the question — for broad ' +
  'or summary questions, an overview/README-style file (e.g. a top-level CLAUDE.md or ' +
  'README.md) is usually the best first read.\n' +
  '2. Call readDocFile on it.\n' +
  '3. If it does not fully answer the question, read further relevant files (up to ' +
  'your budget) rather than guessing.\n' +
  '4. Compose your answer using only what you actually read.\n\n' +
  'Always cite the relative path(s) of every file you actually read. If, after reading ' +
  'the relevant files, you still cannot find the answer, say so explicitly rather than ' +
  'guessing.';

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
