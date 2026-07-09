/**
 * HTTP entry point for ai-service (TR.md §6). Loopback-only server exposing
 * a single `POST /ask` route consumed by server.js's `/api/ask` proxy.
 */
import http from 'node:http';
import { z } from 'zod';

import { buildTree, renderTreeAsText } from './tree.js';
import type { FileEntry } from './tree.js';
import { createDocsAgent, setCurrentRoot } from './agent.js';
import { createSuggestAgent } from './agentSuggest.js';
import type { AskErrorResponse, AskResponse, SuggestResponse } from './types.js';

// --- Process-level error handlers (FRD §4 Q4 / TR.md §11) ---
// A crash with zero logged output made tonight's failure undiagnosable; these
// handlers guarantee a stderr entry before the process dies (uncaughtException)
// or continues (unhandledRejection).
process.on('uncaughtException', (err: Error) => {
  // eslint-disable-next-line no-console
  console.error('[ai-service] uncaughtException — process will exit:', err);
  process.exit(1);
});
process.on('unhandledRejection', (reason: unknown) => {
  // eslint-disable-next-line no-console
  console.error('[ai-service] unhandledRejection (continuing):', reason);
});

/** Loopback only — must never be reachable from outside the local machine. */
const HOST = '127.0.0.1';
const PORT = 4401;

/** Guards against unbounded request bodies before JSON.parse. */
const MAX_BODY_BYTES = 1_000_000;

const askRequestSchema = z.object({
  question: z.string().min(1),
  root: z.string().min(1),
  model: z.enum(['cheap', 'smart']),
});

const suggestRequestSchema = z.object({
  snippet: z.string().min(1),
  context: z.string(),
  model: z.enum(['cheap', 'smart']),
  instruction: z.string().min(1),
});

/**
 * Heading-tree cache, replaced synchronously on root switch (TR.md §6).
 * `buildTree` is a pure FS walk + regex parse with no external calls, so the
 * Phase 9 `isIndexing`/`indexingPromise` concurrency guard is no longer needed.
 */
let cachedRoot: string | null = null;
let cachedTree: FileEntry[] = [];

/** Rebuilds the heading tree if `root` differs from the cached root (synchronous). */
function ensureTree(root: string): void {
  if (root === cachedRoot) return;
  cachedTree = buildTree(root);
  cachedRoot = root;
}

function sendJson(res: http.ServerResponse, status: number, body: AskResponse | AskErrorResponse | SuggestResponse): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(payload);
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error('body_too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function handleAsk(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  let parsedBody: unknown;
  try {
    const raw = await readBody(req);
    parsedBody = raw ? JSON.parse(raw) : {};
  } catch {
    sendJson(res, 400, { error: 'invalid_request' });
    return;
  }

  const parsed = askRequestSchema.safeParse(parsedBody);
  if (!parsed.success) {
    sendJson(res, 400, { error: 'invalid_request' });
    return;
  }
  const { question, root, model } = parsed.data;

  // Point the readDocFiles tool at this root, then build/use the cached
  // heading tree (synchronous — no async, no embedding, no LLM call).
  setCurrentRoot(root);
  ensureTree(root);

  // Empty corpus: answer directly without an LLM call (FRD AC-8).
  if (cachedTree.length === 0) {
    sendJson(res, 200, { answer: 'No markdown files found in this root.', sources: [] });
    return;
  }

  // Compact h1–h2 outline of the whole corpus becomes the agent's navigation map.
  const treeText = renderTreeAsText(cachedTree);
  const prompt = `Corpus outline (file paths and h1–h2 headings):\n${treeText}\n\nQuestion: ${question}`;

  // Run the agent with multi-turn tool calling; collect sources via the
  // onFileRead callback (only files the agent actually read within budget).
  try {
    const readPaths: string[] = [];
    const agent = createDocsAgent(model, (p) => readPaths.push(p));
    const result = await agent.generate(prompt, { maxSteps: 15 });
    const sources = [...new Set(readPaths)];
    sendJson(res, 200, { answer: result.text, sources });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[ai-service] agent.generate failed:', err);
    sendJson(res, 502, { error: 'llm_unavailable' });
  }
}

async function handleSuggestEdit(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  let parsedBody: unknown;
  try {
    const raw = await readBody(req);
    parsedBody = raw ? JSON.parse(raw) : {};
  } catch {
    sendJson(res, 400, { error: 'invalid_request' });
    return;
  }

  const parsed = suggestRequestSchema.safeParse(parsedBody);
  if (!parsed.success) {
    sendJson(res, 400, { error: 'invalid_request' });
    return;
  }
  const { snippet, context, model, instruction } = parsed.data;

  const promptParts: string[] = [];
  if (context) promptParts.push(`Document context:\n${context}`);
  promptParts.push(`Snippet:\n${snippet}`);
  promptParts.push(`Instruction: ${instruction}`);
  const prompt = promptParts.join('\n\n');

  try {
    const agent = createSuggestAgent(model);
    const result = await agent.generate(prompt);
    sendJson(res, 200, { suggestion: stripPreamble(result.text) });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[ai-service] suggest agent.generate failed:', err);
    sendJson(res, 502, { error: 'llm_unavailable' });
  }
}

/**
 * Strips a common LLM lead-in line (e.g. "Here's a rewritten version:") that
 * precedes the actual content despite agentSuggest.ts's explicit "no preamble"
 * instruction — observed live with claude-3-haiku, which doesn't reliably
 * follow that instruction. Defense-in-depth: prompt instructions alone aren't
 * a structural guarantee, and this text is inserted verbatim into the user's
 * document, so a stray lead-in sentence would be a visible, confusing bug.
 * Conservative: only strips a single short framing line followed by a blank
 * line, never touches multi-line or ambiguous content.
 */
function stripPreamble(text: string): string {
  const lines = text.split('\n');
  const leadIn = /^(here'?s?( is)?|sure|okay|certainly|i'?ve|i have)\b.{0,80}:\s*$/i;
  if (lines.length > 2 && leadIn.test(lines[0].trim()) && lines[1].trim() === '') {
    return lines.slice(2).join('\n').trim();
  }
  return text.trim();
}

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/ask') {
    handleAsk(req, res).catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[ai-service] unexpected handleAsk error:', err);
      if (!res.headersSent) sendJson(res, 500, { error: 'internal_error' });
    });
    return;
  }
  if (req.method === 'POST' && req.url === '/suggest-edit') {
    handleSuggestEdit(req, res).catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[ai-service] unexpected handleSuggestEdit error:', err);
      if (!res.headersSent) sendJson(res, 500, { error: 'internal_error' });
    });
    return;
  }
  sendJson(res, 404, { error: 'not_found' });
});

server.listen(PORT, HOST, () => {
  // eslint-disable-next-line no-console
  console.log(`ai-service listening on http://${HOST}:${PORT}`);
});
