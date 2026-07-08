/**
 * Mastra docs-qa agent and its sole tool (TR.md §4).
 *
 * The agent receives a heading outline of the entire corpus in the prompt and
 * navigates it by calling `readDocFiles` across multiple reasoning turns. The
 * tool mirrors server.js's `resolveSafe()` path-traversal guard applied to every
 * path in the batch independently, enforces a per-question per-file read budget
 * (`MAX_READ_FILES`), and caps the number of paths per single call (`MAX_BATCH_SIZE`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createTool } from '@mastra/core/tools';
import { Agent } from '@mastra/core/agent';
import { z } from 'zod';

import { inferenceModel } from './inference.js';
import type { ModelTier } from './types.js';

/**
 * Corpus root the `readDocFiles` tool reads relative to. index.ts owns this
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

/** Total files the agent may read per question (counts per file, not per call). */
const MAX_READ_FILES = 8;

/** Maximum paths allowed in a single `readDocFiles` call. */
const MAX_BATCH_SIZE = 5;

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
  'You MUST call the readDocFiles tool at least once before answering. There is exactly ' +
  'one exception: skip it only if the question is literally about which files or ' +
  'directories exist (e.g. "what files are in this project"). Every other question, ' +
  'including broad or summary questions, requires reading at least one real file first.\n\n' +
  'Steps:\n' +
  '1. From the outline, identify the file(s) most likely to answer the question. For ' +
  'broad or summary questions, an overview/README-style file (e.g. a top-level CLAUDE.md ' +
  'or README.md) is usually the best first read. If multiple files look relevant upfront, ' +
  'request them together in one call by passing all their paths as an array — e.g. ' +
  '{ "paths": ["CLAUDE.md", "docs/overview.md"] }. For a single file, pass a one-element ' +
  'array — e.g. { "paths": ["README.md"] }.\n' +
  '2. Call readDocFiles with the identified path(s).\n' +
  '3. If the results do not fully answer the question, read further relevant files (up to ' +
  'your budget) rather than guessing — again batching any you can identify together.\n' +
  '4. Compose your answer using only what you actually read.\n\n' +
  'Always cite the relative path(s) of every file you actually read. If, after reading ' +
  'the relevant files, you still cannot find the answer, say so explicitly rather than ' +
  'guessing.';

/**
 * Builds a docs-qa Agent for the requested model tier (TR.md §4).
 *
 * `readDocFilesTool` is constructed fresh on every call so its `readCount`
 * budget is per-question, not per-process. `onFileRead` is invoked once per
 * successfully-read file within budget (not once per tool call); index.ts uses
 * it to collect the `sources` list.
 */
export function createDocsAgent(
  tier: ModelTier,
  onFileRead?: (path: string) => void,
): Agent {
  let readCount = 0;

  const readDocFilesTool = createTool({
    id: 'readDocFiles',
    description:
      'Read one or more .md files from the current corpus root. Pass a single path for a ' +
      'targeted read, or multiple paths to batch-fetch related files in one call.',
    inputSchema: z.object({
      paths: z.array(z.string()).min(1).max(MAX_BATCH_SIZE),
    }),
    execute: async ({ paths: relPaths }) => {
      const results: Array<{ path: string; content: string }> = [];
      for (const relPath of relPaths) {
        if (readCount >= MAX_READ_FILES) {
          results.push({
            path: relPath,
            content: `(budget exceeded — ${MAX_READ_FILES} files already read for this question; try a more specific question)`,
          });
          continue;
        }
        const abs = resolveSafe(currentRoot, relPath);
        if (!abs) {
          results.push({ path: relPath, content: '' });
          continue;
        }
        try {
          const content = fs.readFileSync(abs, 'utf8');
          readCount++;
          onFileRead?.(relPath);
          results.push({ path: relPath, content });
        } catch {
          results.push({ path: relPath, content: '' });
        }
      }
      return { results };
    },
  });

  return new Agent({
    id: 'docs-qa',
    name: 'Docs QA',
    instructions: INSTRUCTIONS,
    model: inferenceModel(MODEL_ALIAS[tier]),
    tools: { readDocFiles: readDocFilesTool },
  });
}
