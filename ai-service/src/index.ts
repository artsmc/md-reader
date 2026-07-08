/**
 * HTTP entry point for ai-service (TR.md §6). Loopback-only server exposing
 * a single `POST /ask` route consumed by server.js's `/api/ask` proxy.
 */
import http from 'node:http';
import { z } from 'zod';

import { chunkCount, embedQuery, indexRoot, searchChunks } from './corpus.js';
import { createDocsAgent, setCurrentRoot } from './agent.js';
import type { AskErrorResponse, AskResponse, Chunk } from './types.js';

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

/** Root the corpus is currently indexed against (TR.md §5, "Re-indexing"). */
let currentRoot: string | null = null;
/** Prevents concurrent re-index races: a second request waits for the first. */
let isIndexing = false;
let indexingPromise: Promise<void> | null = null;

/** Re-indexes `root` if it differs from `currentRoot`, serializing concurrent callers. */
async function ensureIndexed(root: string): Promise<void> {
  while (isIndexing) {
    await indexingPromise;
  }
  if (root === currentRoot) return;
  isIndexing = true;
  indexingPromise = indexRoot(root)
    .then(() => {
      currentRoot = root;
    })
    .finally(() => {
      isIndexing = false;
    });
  await indexingPromise;
}

function sendJson(res: http.ServerResponse, status: number, body: AskResponse | AskErrorResponse): void {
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

  try {
    setCurrentRoot(root);

    try {
      await ensureIndexed(root);
    } catch (err) {
      // indexRoot() batch-embeds every chunk; a failure here is a LiteLLM
      // outage, not an invalid request or a bug in ai-service.
      // eslint-disable-next-line no-console
      console.error('[DIAGNOSTIC] ensureIndexed failed:', err);
      sendJson(res, 502, { error: 'llm_unavailable' });
      return;
    }

    // Empty corpus: answer directly without spending an embedding or LLM
    // call (FRD AC-5).
    if (chunkCount() === 0) {
      sendJson(res, 200, { answer: 'No markdown files found in this root.', sources: [] });
      return;
    }

    let chunks: Chunk[];
    let answerText: string;
    try {
      const queryVector = await embedQuery(question);
      chunks = searchChunks(queryVector, 5);

      const context = chunks.map((c) => c.text).join('\n\n---\n\n');
      const prompt =
        `Context:\n${context || '(no relevant passages found)'}\n\n` + `Question: ${question}`;

      const agent = createDocsAgent(model);
      const result = await agent.generate(prompt);
      answerText = result.text;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[DIAGNOSTIC] embed/generate failed:', err);
      sendJson(res, 502, { error: 'llm_unavailable' });
      return;
    }

    const sources = [...new Set(chunks.map((c) => c.path))];
    sendJson(res, 200, { answer: answerText, sources });
  } catch {
    sendJson(res, 500, { error: 'internal_error' });
  }
}

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/ask') {
    handleAsk(req, res).catch(() => {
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
