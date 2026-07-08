> **Retrieval implementation superseded by Phase 13.**
> §5 (corpus.ts), the embed step in §6, and the Chunk type in §5 are replaced.
> §3 (Mastra Agent API), §4 (LiteLLM wiring), §7 (server.js proxy), §8 (generation
> counter), §9 (ChatManager), and §10 (error handling shape) remain current.
> See `specs/phase-13/TR.md`.

# TR — Ask-Your-Docs AI Panel (md-reader Phase 9)

## Feature ID: ask-your-docs | Date: 2026-07-08

## 1. Architecture Overview

```
Browser → POST /api/ask → server.js (port 4400, CommonJS)
                               │ fetch to 127.0.0.1:4401
                               ▼
                         ai-service/ (ESM TypeScript, loopback only)
                         Mastra Agent + readDocFile tool
                         In-memory cosine-similarity store
                               │
                         LiteLLM sandbox (titan-embed-text-v2 + claude-3-haiku)
```

Core app gains one route; zero new npm deps. LITELLM_API_KEY lives only in
ai-service's process env — never serialized into any browser-reachable response.

## 2. ai-service Directory and Dependencies

```
ai-service/
├── .env              (already exists, gitignored)
├── package.json      ("type":"module"; isolated dep tree)
├── tsconfig.json     (module:node16, strict:true, target:es2022)
└── src/
    ├── index.ts      (http.createServer on 127.0.0.1:4401, POST /ask)
    ├── inference.ts  (createOpenAICompatible wiring)
    ├── agent.ts      (Mastra Agent + readDocFile tool)
    └── corpus.ts     (chunker, batch embedder, cosine store)
```

**`dependencies`:** `@mastra/core`, `@ai-sdk/openai-compatible`, `zod`, `dotenv`
**`devDependencies`:** `typescript`, `tsx`   **start:** `tsx src/index.ts`

## 3. Mastra Agent and Tool API (Verified)

API confirmed from `@mastra/core@1.2.0` (globally installed) and the scrum-master
live codebase at `apps/mastra/src/mastra/agents/ask-albert-agent.ts`.

**Implementer:** read `node_modules/@mastra/core/dist/tools/tool.d.ts` and
`dist/agent/agent.d.ts` after `npm install`. If the installed version's API
differs from this spec, follow the installed types.

```typescript
// agent.ts
import { createTool } from '@mastra/core/tools';
import { Agent }      from '@mastra/core/agent';
import { z } from 'zod';

export const readDocFile = createTool({
  id: 'readDocFile', description: 'Read a .md file from the current corpus root.',
  inputSchema: z.object({ path: z.string() }),
  execute: async ({ path }) => {
    const abs = nodePath.resolve(currentRoot, path);
    if (!abs.startsWith(currentRoot + nodePath.sep)) return { content: '' };
    return { content: fs.readFileSync(abs, 'utf8') };
  },
});

export const docsAgent = new Agent({
  id: 'docs-qa', name: 'Docs QA',
  instructions: 'Answer questions from retrieved passages. Cite source files. ' +
                'If context is empty, say so rather than guessing.',
  model: inferenceModel('claude-3-haiku'),   // see §4 for model routing
  tools: { readDocFile },
});
// Usage: const result = await docsAgent.generate(prompt); → result.text
```

## 4. LiteLLM Provider Wiring (Verified Pattern)

Use `@ai-sdk/openai-compatible` (NOT `@ai-sdk/openai`). Confirmed working against
the same LiteLLM sandbox in the scrum-master (`apps/mastra/src/mastra/inference.ts`).

```typescript
// inference.ts
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import 'dotenv/config';

const getLitellm = () => createOpenAICompatible({
  name: 'litellm',
  baseURL: process.env.LITELLM_BASE_URL ?? 'http://localhost:4000/v1',
  apiKey:  process.env.LITELLM_API_KEY  ?? '',
});

export const inferenceModel = (model: string) => getLitellm()(model);
export const embeddingModel = ()              => getLitellm().embeddingModel('titan-embed-text-v2');
```

**Model routing:** `cheap` → `claude-3-haiku`; `smart` → `claude-4.5-sonnet`.
Frontend sends `model: 'cheap' | 'smart'`; ai-service maps to the model alias.

## 5. Embedding and In-Memory Vector Store (corpus.ts)

**Chunking:** Split each `.md` file on H2/H3 boundaries (`\n## `, `\n### `); further
split sections > 500 words at blank-line boundaries. Prepend `[path] heading:` to
each chunk text. Discard chunks < 20 words. Record: `{ path, heading, text, vector }`.

**Embedding:** Collect all `.md` files recursively (same SKIP_DIRS as server.js),
chunk them, then batch-embed in one call:
`const { embeddings } = await embeddingModel().doEmbed({ values: chunkTexts });`
Returns `number[][]` — one 1024-dim unit vector per chunk.

**Cosine search:** For unit vectors, dot product = cosine similarity. Scan all stored
vectors, sort descending, return top-5 where score > 0.3. No external DB.

**Re-indexing:** ai-service tracks `currentRoot`. On `POST /ask`, if `body.root !==
currentRoot`, clear the store and call `indexRoot(newRoot)` before answering.
`isIndexing: boolean` prevents concurrent re-index races.

## 6. POST /ask Endpoint (ai-service/src/index.ts)

`http.createServer` on `127.0.0.1:4401`. Single route: `POST /ask`.

**Request:** `{ question: string, root: string, model: 'cheap' | 'smart' }`
**Success 200:** `{ answer: string, sources: string[] }`
**Error:** `{ error: string }` at HTTP 400 (bad input) / 502 (LLM error) / 500 (unexpected)

**Flow:** validate (zod) → root changed? index → empty store? return "No markdown files"
→ embed question → cosine top-5 → build prompt → `docsAgent.generate(prompt)` →
collect unique source paths → return `{ answer: result.text, sources }`.

## 7. POST /api/ask Proxy in server.js

Add before the Vite middleware block:

```javascript
app.post('/api/ask', async (req, res) => {
  const { question, root, model } = req.body || {};
  if (typeof question !== 'string' || !question.trim())
    return res.status(400).json({ error: 'invalid_request' });
  try {
    const r = await fetch('http://127.0.0.1:4401/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, root: root || ROOT_DIR, model: model || 'cheap' }),
      signal: AbortSignal.timeout(30_000),
    });
    return res.status(r.ok ? 200 : 502).json(await r.json());
  } catch (err) {
    const down = err.code === 'ECONNREFUSED' || err.name === 'TypeError';
    return res.status(503).json({ error: down ? 'service_unavailable' : 'proxy_error' });
  }
});
```

`fetch` is a Node 20+ global. server.js does NOT read LITELLM_API_KEY.

## 8. Stale-Request Generation Counter

**Frontend** — mirrors `dirPicker.ts`'s `fetchNearby()` pattern exactly:

```typescript
private _generation = 0;
async submit(question: string): Promise<void> {
  this._generation++;
  const gen = this._generation;
  this.showLoading();
  try {
    const res = await fetch('/api/ask', { method: 'POST', ... });
    if (gen !== this._generation) return;        // root switched mid-request
    const data = await res.json();
    if (gen !== this._generation) return;        // guard after .json() too
    this.renderAnswer(data);
  } catch { if (gen !== this._generation) return; this.renderError(); }
}
reset(): void { this._generation++; this.clearPanel(); }  // call from resetStateForRootChange()
```

**ai-service side:** `currentRoot` comparison on each request; `isIndexing` boolean
prevents concurrent re-index races (second request waits for the first to finish).

## 9. Frontend Chat Panel (src/chatManager.ts)

New module, ≤ 150 lines. No imports from `app.ts` (no cycles).

```typescript
export class ChatManager {
  constructor(panelEl: HTMLElement, toggleBtnEl: HTMLElement)
  init(): void      // inject DOM, attach events, wire toolbar toggle
  reset(): void     // increment _generation, clear panel — call on root change
  isOpen(): boolean
  open(): void; close(): void
}
```

Panel: `#chat-messages` (scrollable) + input row (text input, submit button,
"Smart model" checkbox). Messages: `.chat-msg--user`, `.chat-msg--ai` with
`.chat-sources`, `.chat-msg--error`, `.chat-msg--loading`. Escape: `chat.isOpen()`
check after `palette.isOpen()`, before `rootModal`, in the existing handler chain.

## 10. Error Handling Strategy

| Layer | Scenario | Handling |
|---|---|---|
| Frontend | 503 `/api/ask` | "AI service unavailable" `.chat-msg--error` |
| Frontend | 502 `/api/ask` | "AI backend unreachable" `.chat-msg--error` |
| Frontend | fetch throws | "Request failed" `.chat-msg--error` |
| Frontend | Generation mismatch | Silently discard — do not render |
| server.js | ECONNREFUSED or timeout | 503 `{ error: "service_unavailable" }` |
| server.js | ai-service non-200 | Forward as 502 + body |
| ai-service | Empty corpus | 200 `{ answer: "No markdown files…", sources: [] }` |
| ai-service | LiteLLM unreachable | 502 `{ error: "llm_unavailable" }` |
| ai-service | readDocFile path traversal | `{ content: "" }` — never throw |
| ai-service | Malformed body | 400 `{ error: "invalid_request" }` |
