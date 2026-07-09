# TR — Batched File Reads for Ask-Your-Docs Retrieval (md-reader Phase 15)

## Feature ID: batched-file-reads | Date: 2026-07-08

---

## 1. Architecture Overview

The overall flow is unchanged from Phase 13. The only runtime change is inside
`ai-service/src/agent.ts`: the `readDocFile` tool's schema and execute function are
replaced; everything else in the call chain is identical.

```
Browser → POST /api/ask → server.js (port 4400, CommonJS)   [unchanged]
                               │ fetch to 127.0.0.1:4401
                               ▼
                    ┌──────────────────────────────────────┐
                    │ ai-service/ (ESM TypeScript)          │
                    │                                      │
                    │  index.ts              [unchanged]   │
                    │    ensureTree(root)  [sync, cached]  │
                    │    handleAsk()                       │
                    │         │                            │
                    │  tree.ts               [unchanged]   │
                    │    buildTree()  [FS walk + regex]    │
                    │    renderTreeAsText()                │
                    │         │                            │
                    │  agent.ts              [MODIFIED]    │
                    │    createDocsAgent(tier, onFileRead) │
                    │    readDocFiles tool  [ARRAY INPUT]  │
                    │    MAX_READ_FILES = 8 [per-file]     │
                    │    MAX_BATCH_SIZE = 5 [per-call cap] │
                    └──────────┬───────────────────────────┘
                               │ HTTP (generation calls only)
                    LiteLLM sandbox
                    (claude-3-haiku / claude-4.5-sonnet)
```

**What changed from Phase 13:** `readDocFile` tool is renamed `readDocFiles`. Its
`inputSchema` changes from `{ path: z.string() }` to
`{ paths: z.array(z.string()).min(1).max(MAX_BATCH_SIZE) }`. The return shape changes
from `{ content: string }` to `{ results: Array<{ path: string; content: string }> }`.
`MAX_READ_CALLS` is renamed `MAX_READ_FILES` (same numeric value, different semantic:
counts per-file, not per-call). `MAX_BATCH_SIZE = 5` is added as a new constant.
`INSTRUCTIONS` gains explicit batching guidance in Step 1.

**What is unchanged:** `index.ts`, `tree.ts`, `inference.ts`, `types.ts`, `server.js`
proxy, `POST /api/ask` request/response contract, all `src/` frontend modules,
`chatManager.ts`, `chatHistory.ts`, Phase 12 activity-log infrastructure.

---

## 2. ai-service Directory After Phase 15

```
ai-service/
├── .env               (unchanged — LITELLM_BASE_URL, LITELLM_API_KEY)
├── package.json       (unchanged — no new dependencies)
├── tsconfig.json      (unchanged)
└── src/
    ├── index.ts       (unchanged)
    ├── inference.ts   (unchanged)
    ├── agent.ts       (MODIFIED — new tool schema, budget rename, instructions update)
    ├── tree.ts        (unchanged)
    └── types.ts       (unchanged)
```

**No new npm dependencies.** `ai-service/package.json` is not modified. The change is
a pure logic replacement inside `agent.ts`.

---

## 3. New Constants in `agent.ts`

Two constants replace `MAX_READ_CALLS`:

```typescript
/** Total files the agent may read per question (counts per file, not per call). */
const MAX_READ_FILES = 8;

/** Maximum paths allowed in a single `readDocFiles` call. */
const MAX_BATCH_SIZE = 5;
```

`MAX_READ_CALLS` is removed entirely. The rename to `MAX_READ_FILES` documents the
semantic shift: the budget counts individual files read, not tool invocations. The
numeric value is unchanged at 8.

`MAX_BATCH_SIZE = 5` is a new, independent cap on the array length per call. It
operates as a belt-and-suspenders bound: even if all 8 budget slots were available,
the agent cannot request more than 5 files in a single call. Rationale for 5:
- Covers the most common multi-file cases (2–3 files for synthesis; up to 5 for
  broad explorations) without encouraging carpet-bombing reads.
- Remains well within Claude's context window even if all 5 files are large.
- With `MAX_READ_FILES = 8`, the worst case across all calls is 5 + 3 = 8 files —
  the existing absolute ceiling, now reachable in two calls instead of eight.

---

## 4. Modified Module: `ai-service/src/agent.ts`

Full replacement. Read the current file (117 lines) before implementing. The key
invariant from Phase 13 is preserved: `createDocsAgent` must be called once per
`POST /ask` request, and `readCount` is a per-question closure variable. Do not
hoist the tool or `readCount` to module scope.

```typescript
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
```

**Key structural notes for the implementer:**

1. **`readCount` is per-query, per-file.** It increments once per successfully-read
   file inside the loop, not once per tool call. A call requesting 3 files increments
   `readCount` by 3 (or by however many files it could serve before the budget ran out).

2. **Budget-exceeded paths still appear in `results`.** The budget-exceeded message is
   returned as `content` for overflow paths so the agent can acknowledge the limit and
   synthesize a partial answer rather than receiving a silent empty result.

3. **`onFileRead` fires inside the loop, after `readCount++`.** It fires only for files
   that were actually read within budget. Budget-exceeded paths, `resolveSafe`-rejected
   paths, and `readFileSync`-failed paths do NOT trigger `onFileRead`. The `sources`
   array in `index.ts` therefore continues to list only files that contributed real
   content to the answer.

4. **`resolveSafe` applied to every element independently.** A traversal-attempt path
   returns `{ path, content: '' }` without stopping or affecting the rest of the loop.

5. **Tool registration key updated.** `tools: { readDocFiles: readDocFilesTool }` —
   the key in the `tools` object must match the tool `id` exactly so Mastra resolves
   it correctly when the agent emits a tool call.

6. **`index.ts` is unchanged.** `createDocsAgent(model, (p) => readPaths.push(p))` still
   works because `onFileRead` fires once per successfully-read file in the new
   implementation, preserving the `sources` collection contract exactly.

7. **`maxSteps: 15` in `agent.generate()` (in `index.ts`) is unchanged.** The outer
   step bound still guards against infinite loops. With batching, a typical 3-file
   answer now completes in ~3 turns (identify → batch read → answer) instead of ~7
   turns (identify → read 1 → reason → read 2 → reason → read 3 → answer), so the
   15-step ceiling is no more likely to be hit than before.

---

## 5. No Changes to Other Modules

| Module | Status | Reason |
|---|---|---|
| `ai-service/src/index.ts` | Unchanged | `createDocsAgent` signature unchanged; `onFileRead` callback contract preserved |
| `ai-service/src/tree.ts` | Unchanged | Heading-tree building is not the bottleneck; `MAX_OUTLINE_DEPTH = 2` unchanged |
| `ai-service/src/inference.ts` | Unchanged | Model routing unaffected |
| `ai-service/src/types.ts` | Unchanged | `AskResponse`, `AskErrorResponse`, `ModelTier` unchanged |
| `server.js` | Unchanged | Proxy timeout stays at 90 s (FRD §4 Q7); no other changes needed |
| `src/` frontend modules | Unchanged | `/api/ask` response contract is unchanged |
| `public/style.css` | Unchanged | No UI changes |
| `ai-service/package.json` | Unchanged | No new npm dependencies |

---

## 6. `POST /api/ask` Request/Response Contract (Unchanged)

Documented here for completeness. Nothing about this contract changes in Phase 15.

**Request:** `POST /ask` to `127.0.0.1:4401`
```json
{ "question": "string (min 1)", "root": "string (min 1)", "model": "cheap | smart" }
```

**Success 200:**
```json
{ "answer": "string", "sources": ["rel/path/a.md", "rel/path/b.md"] }
```

`sources` is still an array of deduplicated relative paths of files the agent actually
read within budget. The tool's return type change (`{ results }` instead of `{ content }`)
is internal to the agent execution — `index.ts` collects sources via the `onFileRead`
callback, not by inspecting tool return values directly. The response shape is unaffected.

**Error responses:** Unchanged from Phase 13 (TR.md §10):

| HTTP | `error` field | Condition |
|---|---|---|
| 400 | `invalid_request` | Missing/invalid body fields |
| 502 | `llm_unavailable` | `agent.generate()` threw |
| 500 | `internal_error` | Unexpected error in `handleAsk` |

---

## 7. Error Handling Strategy

Changes from Phase 13 TR.md §11 are noted inline.

| Layer | Scenario | Handling |
|---|---|---|
| `process` | `uncaughtException` | Log to stderr + `process.exit(1)` [unchanged] |
| `process` | `unhandledRejection` | Log to stderr; server continues [unchanged] |
| `index.ts` | `agent.generate()` throws | Log + HTTP 502 [unchanged] |
| `index.ts` | Unexpected `handleAsk` error | Log + HTTP 500 [unchanged] |
| `index.ts` | Body too large / invalid JSON | HTTP 400 `invalid_request` [unchanged] |
| `index.ts` | Zod validation fails | HTTP 400 `invalid_request` [unchanged] |
| `index.ts` | Empty corpus | HTTP 200 with message; no LLM call [unchanged] |
| `agent.ts` | Path traversal in a batch element | `resolveSafe` returns null → `{ path, content: '' }` in results array; loop continues [CHANGED: now per-element, not per-call] |
| `agent.ts` | File unreadable in a batch | `readFileSync` catch → `{ path, content: '' }` in results array; loop continues [CHANGED: per-element] |
| `agent.ts` | Budget exceeded mid-batch | Budget-exceeded message as `content` for remaining paths in results array; loop continues [CHANGED: per-element, not whole-call rejection] |
| `agent.ts` | Zod rejects empty array | Mastra returns schema error to agent before `execute` runs; agent must retry |
| `agent.ts` | Zod rejects array > `MAX_BATCH_SIZE` | Mastra returns schema error to agent before `execute` runs; agent must split and retry |
| `tree.ts` | `readdirSync` error | Silent return [unchanged] |
| `tree.ts` | `readFileSync` error | Empty headings [unchanged] |
| `server.js` | ECONNREFUSED | HTTP 503 `service_unavailable` [unchanged] |
| `server.js` | ai-service non-200 | HTTP 502 forwarded [unchanged] |
| Frontend | HTTP 503 | "AI service unavailable" `.chat-msg--error` [unchanged] |
| Frontend | HTTP 502 | "AI backend unreachable" `.chat-msg--error` [unchanged] |

---

## 8. Performance Model

| Metric | Phase 13 | Phase 15 |
|---|---|---|
| LLM turns for a 1-file answer | ~3 turns (identify → tool call → answer) | ~3 turns — no change |
| LLM turns for a 3-file answer | ~7 turns (3 sequential tool calls + 3 reasoning + 1 answer) | ~3 turns (1 batch call + 1 reasoning + 1 answer) |
| Observed latency, 3-file answer (smart tier) | ~26–29 s (measured Phase 13) | ~10–15 s (estimated; confirmed in Task 5) |
| Observed latency, 1-file answer (smart tier) | ~2–10 s | ~2–10 s (no change expected) |
| Max files per question | 8 (per `MAX_READ_CALLS`) | 8 (per `MAX_READ_FILES` — same ceiling, new name) |
| Max files per single call | 1 | 5 (new `MAX_BATCH_SIZE`) |
| ai-service proxy timeout | 90 s | 90 s (unchanged) |

The latency estimate for the batch case assumes the agent identifies all relevant files
from the outline in its first reasoning turn and issues them in one call. If the agent
still chooses to read files incrementally (one at a time), the performance is identical
to Phase 13. The INSTRUCTIONS update aims to make batching the agent's default when
multiple candidates are visible from the outline, but it cannot force this — the actual
behavior is model-dependent and must be verified manually (Task 5).

---

## 9. Quality Gate

The following must all pass before Phase 15 is considered complete:

1. `cd ai-service && npx tsc --noEmit` — no TypeScript errors
2. `npm run lint` (repo root) — clean
3. `npm run type-check` (repo root) — clean
4. `npm run build` (repo root) — clean (frontend bundle unchanged)
5. `grep -rn 'MAX_READ_CALLS' ai-service/src/` — zero results
6. `grep -rn "readDocFile[^s]" ai-service/src/` — zero results (only `readDocFiles` remains)
7. Manual smart-tier test: 2–3 file question ≤ 15 s; `sources` lists individual file paths (not batches)
8. Manual smart-tier test: 1-file question ≤ 10 s; no regression from Phase 13
9. Manual cheap-tier test: compare behavior on Phase 13's two reference question types and document result in task-list.md Task 6
10. Manual: Phase 12 activity log records an `ask` row after a successful question; `sources` field populated
