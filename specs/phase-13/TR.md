# TR — Tree-Search Retrieval for Ask-Your-Docs (md-reader Phase 13)

## Feature ID: tree-search-retrieval | Date: 2026-07-08

---

## 1. Architecture Overview

```
Browser → POST /api/ask → server.js (port 4400, CommonJS)   [unchanged]
                               │ fetch to 127.0.0.1:4401
                               ▼
                    ┌──────────────────────────────────────┐
                    │ ai-service/ (ESM TypeScript)          │
                    │                                      │
                    │  index.ts                            │
                    │    ensureTree(root)  [sync, cached]  │
                    │    handleAsk()                       │
                    │         │                            │
                    │  tree.ts │                           │
                    │    buildTree()  [FS walk + regex]    │
                    │    renderTreeAsText()                │
                    │         │                            │
                    │  agent.ts                            │
                    │    createDocsAgent(tier, onFileRead) │
                    │    readDocFile tool  [path-guarded]  │
                    │    MAX_READ_CALLS = 8  [budget]      │
                    └──────────┬───────────────────────────┘
                               │ HTTP (generation calls only)
                    LiteLLM sandbox
                    (claude-3-haiku / claude-4.5-sonnet)
                    [NO embedding calls — removed entirely]
```

**What changed from Phase 9:** The in-memory cosine-similarity vector store and all
embedding machinery (`corpus.ts`, `embeddingModel()`, `Chunk`) are gone. The agent now
receives the corpus outline as prompt context and navigates by calling `readDocFile`
across multiple reasoning turns. No pre-retrieved passages; no embedding API calls.

**What is unchanged:** `server.js` proxy, `POST /api/ask` request/response contract,
`src/` frontend modules, `chatManager.ts`, `chatHistory.ts`, Phase 12 activity-log gate.

---

## 2. ai-service Directory After Phase 13

```
ai-service/
├── .env               (unchanged — LITELLM_BASE_URL, LITELLM_API_KEY)
├── package.json       (unchanged — no new dependencies)
├── tsconfig.json      (unchanged)
└── src/
    ├── index.ts       (modified — see §6)
    ├── inference.ts   (modified — embeddingModel removed)
    ├── agent.ts       (modified — new instructions, onFileRead callback, budget)
    ├── tree.ts        (NEW — heading tree parser and outline renderer)
    └── types.ts       (modified — Chunk interface removed)
    [corpus.ts DELETED]
```

**No new npm dependencies.** `ai-service/package.json` is not modified. The existing
`@ai-sdk/openai-compatible` package remains (used by `inferenceModel()`). The embedding
model method of that package is simply no longer called.

---

## 3. New Module: `ai-service/src/tree.ts`

Target: ≤ 120 lines. No imports beyond `node:fs` and `node:path`.

```typescript
import fs from 'node:fs';
import path from 'node:path';

export interface HeadingNode {
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  children: HeadingNode[];
}

export interface FileEntry {
  path: string;
  headings: HeadingNode[];
}

export const MAX_OUTLINE_DEPTH = 2;

export const SKIP_DIRS = new Set([
  'node_modules', '.git', '.next', 'dist', 'build', '.venv', 'venv',
  '__pycache__', '.turbo', '.cache', 'coverage',
]);

export function collectMdFiles(dirAbs: string, out: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.claude') continue;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      collectMdFiles(path.join(dirAbs, entry.name), out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      out.push(path.join(dirAbs, entry.name));
    }
  }
}

export function parseHeadings(content: string): HeadingNode[] {
  const root: HeadingNode[] = [];
  const stack: HeadingNode[] = [];
  for (const line of content.split('\n')) {
    const m = /^(#{1,6}) (.+)/.exec(line);
    if (!m) continue;
    const level = m[1].length as 1 | 2 | 3 | 4 | 5 | 6;
    const node: HeadingNode = { level, text: m[2].trim(), children: [] };
    while (stack.length > 0 && stack[stack.length - 1].level >= level) stack.pop();
    (stack.length === 0 ? root : stack[stack.length - 1].children).push(node);
    stack.push(node);
  }
  return root;
}

export function buildTree(root: string): FileEntry[] {
  const files: string[] = [];
  collectMdFiles(root, files);
  return files.map((abs) => {
    let content = '';
    try { content = fs.readFileSync(abs, 'utf8'); } catch { /* unreadable — empty headings */ }
    return { path: path.relative(root, abs), headings: parseHeadings(content) };
  });
}

function renderNodes(nodes: HeadingNode[], maxLevel: number, depth: number, out: string[]): void {
  for (const node of nodes) {
    if (node.level > maxLevel) continue;
    out.push('  '.repeat(depth) + '#'.repeat(node.level) + ' ' + node.text);
    renderNodes(node.children, maxLevel, depth + 1, out);
  }
}

export function renderTreeAsText(entries: FileEntry[], maxLevel = MAX_OUTLINE_DEPTH): string {
  const lines: string[] = [];
  for (const entry of entries) {
    lines.push(entry.path);
    renderNodes(entry.headings, maxLevel, 1, lines);
  }
  return lines.join('\n');
}
```

**Implementer note:** The `parseHeadings` regex `^(#{1,6}) (.+)` does not filter headings
inside fenced code blocks. This is acceptable for documentation markdown (headings in code
fences are rare and the text is still navigational context). Do not add fence-tracking
complexity unless it causes observed false-positives.

---

## 4. Modified Module: `ai-service/src/agent.ts`

Full replacement of the module (76 lines → ~85 lines). Verified API pattern from
`@mastra/core` installed in `ai-service/node_modules/` — read `dist/agent/agent.d.ts`
and `dist/tools/tool.d.ts` after any `npm install`. If the installed version's API
differs from what is shown here, follow the installed types.

```typescript
import fs from 'node:fs';
import path from 'node:path';
import { createTool } from '@mastra/core/tools';
import { Agent } from '@mastra/core/agent';
import { z } from 'zod';

import { inferenceModel } from './inference.js';
import type { ModelTier } from './types.js';

let currentRoot = process.cwd();

export function setCurrentRoot(root: string): void {
  currentRoot = root;
}

function resolveSafe(root: string, relPath: string): string | null {
  const resolved = path.resolve(root, relPath || '.');
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
  return resolved;
}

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
```

**Key invariant:** `createDocsAgent` must be called once per `POST /ask` request, not
once per process lifetime. The `readCount` closure variable is intentionally per-call.
Do not hoist `readDocFileTool` to module scope.

---

## 5. Modified Module: `ai-service/src/inference.ts`

Remove the `embeddingModel` export. The `getLitellm` lazy accessor and `inferenceModel`
are unchanged.

```typescript
// REMOVE this line — the only change:
export const embeddingModel = () => getLitellm().embeddingModel('titan-embed-text-v2');
```

The `@ai-sdk/openai-compatible` package is still imported and used by `inferenceModel`.
Do NOT remove the package from `package.json`.

---

## 6. Modified Module: `ai-service/src/index.ts`

Full replacement (140 lines → ~100 lines after removing the embedding and concurrency
machinery). Shown in full to make the diff unambiguous:

```typescript
import http from 'node:http';
import { z } from 'zod';

import { buildTree, renderTreeAsText } from './tree.js';
import type { FileEntry } from './tree.js';
import { createDocsAgent, setCurrentRoot } from './agent.js';
import type { AskErrorResponse, AskResponse } from './types.js';

const HOST = '127.0.0.1';
const PORT = 4401;
const MAX_BODY_BYTES = 1_000_000;

// --- Process-level error handlers (FRD §4 Q4 / FRS §4e) ---
// eslint-disable-next-line no-console
process.on('uncaughtException', (err: Error) => {
  console.error('[ai-service] uncaughtException — process will exit:', err);
  process.exit(1);
});
// eslint-disable-next-line no-console
process.on('unhandledRejection', (reason: unknown) => {
  console.error('[ai-service] unhandledRejection (continuing):', reason);
});

const askRequestSchema = z.object({
  question: z.string().min(1),
  root: z.string().min(1),
  model: z.enum(['cheap', 'smart']),
});

// Tree cache — replaced synchronously on root switch.
let cachedRoot: string | null = null;
let cachedTree: FileEntry[] = [];

function ensureTree(root: string): void {
  if (root === cachedRoot) return;
  cachedTree = buildTree(root);
  cachedRoot = root;
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: AskResponse | AskErrorResponse,
): void {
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

async function handleAsk(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  // 1. Parse and validate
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

  // 2. Update tool root and build/use cached tree (synchronous)
  setCurrentRoot(root);
  ensureTree(root);

  // 3. Empty corpus early return (FRD AC-8)
  if (cachedTree.length === 0) {
    sendJson(res, 200, { answer: 'No markdown files found in this root.', sources: [] });
    return;
  }

  // 4. Build prompt with outline
  const treeText = renderTreeAsText(cachedTree);
  const prompt =
    `Corpus outline (file paths and h1–h2 headings):\n${treeText}\n\nQuestion: ${question}`;

  // 5. Run agent (multi-turn tool calling)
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

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/ask') {
    handleAsk(req, res).catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[ai-service] unexpected handleAsk error:', err);
      if (!res.headersSent) sendJson(res, 500, { error: 'internal_error' });
    });
    return;
  }
  sendJson(res, 404, { error: 'not_found' });
});

// eslint-disable-next-line no-console
server.listen(PORT, HOST, () => console.log(`ai-service listening on http://${HOST}:${PORT}`));
```

**Note on removed outer try/catch:** The previous `handleAsk` had a large outer
`try { ... } catch { sendJson(500) }` wrapping the indexing + LLM work. That wrapper is
replaced by: (a) an inner `try/catch` around only `agent.generate()`, and (b) the
`.catch()` on `handleAsk(req, res)` in the server callback, which covers any remaining
unexpected throws. This is structurally equivalent but more granular.

---

## 7. Modified Module: `ai-service/src/types.ts`

Remove only the `Chunk` interface and its jsdoc comment. All other types unchanged.

```typescript
// DELETE this block entirely:
/**
 * A single retrievable unit of the in-memory vector store (TR §5).
 * `vector` is a 1024-dim unit vector from titan-embed-text-v2.
 */
export interface Chunk {
  path: string;
  heading: string;
  text: string;
  vector: number[];
}
```

After deletion, `types.ts` will be ~20 lines. No other changes.

---

## 8. Deletion: `ai-service/src/corpus.ts`

`corpus.ts` is deleted entirely. Before deleting, verify that no remaining module imports
from it (`tsc --noEmit` will catch any lingering references). The following exports are
deleted with no replacement:

| Removed export | Replacement |
|---|---|
| `SKIP_DIRS` | Moved to `tree.ts` (same values) |
| `collectMdFiles` | Moved to `tree.ts` (same implementation) |
| `chunkMarkdown` | Removed — no chunk-based retrieval |
| `embedTexts` | Removed — no embedding |
| `embedQuery` | Removed — no embedding |
| `indexRoot` | Removed — replaced by synchronous `buildTree` |
| `chunkCount` | Removed — replaced by `cachedTree.length` in `index.ts` |
| `searchChunks` | Removed — replaced by agentic tool calling |
| `store: Chunk[]` | Removed — replaced by `cachedTree: FileEntry[]` |

---

## 9. Pointer Notes for Phase 9 Specs

Add the following note at the very top of each Phase 9 spec file, before the `# FRD`
or `# TR` heading:

**`specs/phase-9/FRD.md`** — prepend:
```
> **Superseded by Phase 13:** The embedding-based retrieval architecture this document
> assumes (detailed in the former `TR.md` §5, "Embedding and In-Memory Vector Store")
> is replaced by tree-search retrieval — see `specs/phase-13/`. The user stories,
> acceptance criteria for the chat panel UI, and model routing (cheap/smart) described
> here remain current.
```

**`specs/phase-9/TR.md`** — prepend:
```
> **Retrieval implementation superseded by Phase 13.**
> §5 (corpus.ts), the embed step in §6, and the Chunk type in §5 are replaced.
> §3 (Mastra Agent API), §4 (LiteLLM wiring), §7 (server.js proxy), §8 (generation
> counter), §9 (ChatManager), and §10 (error handling shape) remain current.
> See `specs/phase-13/TR.md`.
```

---

## 10. `POST /api/ask` Request/Response Contract (Unchanged)

Documented here for completeness. `server.js` proxy is not modified.

**Request:** `POST /ask` to `127.0.0.1:4401`
```json
{ "question": "string (min 1)", "root": "string (min 1)", "model": "cheap | smart" }
```

**Success 200:**
```json
{ "answer": "string", "sources": ["rel/path/a.md", "rel/path/b.md"] }
```
`sources` is an array of deduplicated relative paths of files the agent called
`readDocFile` on. May be empty if the agent answered from the outline alone.

**Error responses (unchanged from Phase 9):**

| HTTP | `error` field | Condition |
|---|---|---|
| 400 | `invalid_request` | Missing/invalid body fields |
| 502 | `llm_unavailable` | `agent.generate()` threw (LiteLLM unreachable or model error) |
| 500 | `internal_error` | Unexpected error in `handleAsk` |

**From server.js proxy to browser:**

| HTTP | `error` field | Condition |
|---|---|---|
| 503 | `service_unavailable` | ECONNREFUSED — ai-service not running |
| 502 | (forwarded) | ai-service returned non-200 |

---

## 11. Error Handling Strategy

| Layer | Scenario | Handling |
|---|---|---|
| `process` | `uncaughtException` | Log to stderr + `process.exit(1)` |
| `process` | `unhandledRejection` | Log to stderr; server continues |
| `index.ts` | `agent.generate()` throws | Log `[ai-service] agent.generate failed:` + HTTP 502 |
| `index.ts` | Unexpected `handleAsk` error | Log `[ai-service] unexpected handleAsk error:` + HTTP 500 |
| `index.ts` | Body too large / invalid JSON | HTTP 400 `invalid_request`; no log |
| `index.ts` | Zod validation fails | HTTP 400 `invalid_request`; no log |
| `index.ts` | Empty corpus | HTTP 200 with message; no LLM call |
| `agent.ts` | Path traversal attempt | `resolveSafe` returns null → `{ content: '' }` |
| `agent.ts` | File unreadable | `readFileSync` catch → `{ content: '' }` |
| `agent.ts` | Budget exceeded | Returns budget message content; no throw |
| `tree.ts` | `readdirSync` error | Silent return from `collectMdFiles` |
| `tree.ts` | `readFileSync` error | Empty string content; `parseHeadings('')` → `[]` |
| `server.js` | ECONNREFUSED | HTTP 503 `service_unavailable` (unchanged) |
| `server.js` | ai-service non-200 | HTTP 502 forwarded (unchanged) |
| Frontend | HTTP 503 | "AI service unavailable" `.chat-msg--error` (unchanged) |
| Frontend | HTTP 502 | "AI backend unreachable" `.chat-msg--error` (unchanged) |
| Frontend | Generation mismatch | Silently discard (unchanged) |

---

## 12. Performance and Scaling Model

| Metric | Phase 9 | Phase 13 |
|---|---|---|
| Index cost (root switch) | `O(N_files × N_chunks)` embedding API calls — crashed at 1,611 files | `O(N_files)` synchronous FS reads — 100–300 ms at 1,611 files |
| Prompt size | ~5–10 KB (5 retrieved passages × 500 words) | ~30–80 KB (h1+h2 outline of full corpus) |
| LLM calls per question | 1 embedding + 1 generation | 0 embedding + 1 generation (multi-turn, 1–8 tool calls) |
| Corpus size limit | ~200 files (implicit, crashed above) | No hard limit — tested target: 2,000 files |
| P95 latency target (≤ 50 files) | ≤ 10 s | ≤ 10 s (same — agent reads few files for small corpora) |
| P95 latency target (any size) | Undefined (crashed) | ≤ 30 s |
| Memory footprint | O(N_chunks × 1024 floats) vectors — ~500 MB at 50,000 chunks | `FileEntry[]` — ~5–10 MB at 2,000 files, headings-only |

**Context window note:** At `MAX_OUTLINE_DEPTH = 2`, the outline for a 1,611-file corpus
with ~5 h1/h2 headings per file averages ~10,000 lines ≈ 80 KB ≈ 20,000 tokens. Claude
3 Haiku's 200k context window accommodates this comfortably even before adding the question
and tool-call turns. If a pathological corpus generates a larger outline (dense h1/h2
usage, many files), `MAX_OUTLINE_DEPTH` can be lowered to 1 (filename + h1 only) in
`tree.ts` without any other code change.

---

## 13. Quality Gate

The following must all pass before Phase 13 is considered complete:

1. `cd ai-service && npx tsc --noEmit` — no TypeScript errors
2. `cd ai-service && npx tsc --noEmit` emits zero references to deleted `corpus.ts` or removed `Chunk`
3. `npm run lint` (repo root) — clean
4. `npm run type-check` (repo root) — clean
5. `npm run build` (repo root) — clean (frontend bundle unchanged)
6. Manual: ask a question against the 1,611-file root — ai-service does not crash
7. Manual: ai-service logs appear for an `uncaughtException` test (see task-list.md verification step)
8. Manual: Phase 12 activity log records an `ask` row after a successful question
9. Manual: `GET /api/ask-history` still returns previously recorded entries
