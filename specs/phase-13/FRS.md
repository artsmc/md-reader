# FRS — Tree-Search Retrieval for Ask-Your-Docs (md-reader Phase 13)

## Feature ID: tree-search-retrieval | Date: 2026-07-08

---

## 1. Module Inventory

### New modules

| File | Description |
|---|---|
| `ai-service/src/tree.ts` | Heading-tree parser and outline renderer. Owns `HeadingNode`, `FileEntry`, `SKIP_DIRS`, `collectMdFiles`, `parseHeadings`, `buildTree`, `renderTreeAsText`. Replaces all indexing responsibilities of `corpus.ts`. |

### Modified modules

| File | Change summary |
|---|---|
| `ai-service/src/agent.ts` | New `INSTRUCTIONS` constant; `createDocsAgent()` gains `onFileRead` callback param and `MAX_READ_CALLS` budget enforcement in the tool closure. |
| `ai-service/src/index.ts` | Remove `corpus` imports; add `tree` imports; replace `ensureIndexed` async machinery with synchronous `ensureTree`; update `handleAsk` flow; add process-level error handlers; make all `console.error` calls permanent. |
| `ai-service/src/inference.ts` | Remove `embeddingModel()` export. |
| `ai-service/src/types.ts` | Remove `Chunk` interface. |

### Deleted modules

| File | Reason |
|---|---|
| `ai-service/src/corpus.ts` | All public exports are either replaced by `tree.ts` (`collectMdFiles`, tree building) or removed entirely (`embedTexts`, `embedQuery`, `indexRoot`, `searchChunks`, `chunkMarkdown`, `Chunk`). Deleted, not gutted, to prevent dead-code accumulation. |

### Unchanged modules (no edits)

`server.js`, `activityDb.js`, all `src/` frontend modules (`app.ts`, `chatManager.ts`,
`chatHistory.ts`, `searchManager.ts`, etc.), `public/style.css`, `public/sw.js`.

---

## 2. New Module: `ai-service/src/tree.ts`

### 2a. Type definitions

```typescript
/** A single heading node in the parsed tree. Children are nested headings. */
export interface HeadingNode {
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;       // heading text, whitespace-trimmed, '#' chars stripped
  children: HeadingNode[];
}

/** One markdown file's entry in the corpus tree. */
export interface FileEntry {
  path: string;       // relative path from root, using path.sep
  headings: HeadingNode[];  // top-level heading nodes (h1s or first-seen level)
}
```

### 2b. Constants

```typescript
/** Heading levels to include in renderTreeAsText output. Caps context size. */
export const MAX_OUTLINE_DEPTH = 2;

/**
 * Directories never descended into. Must stay identical to server.js's SKIP_DIRS
 * so ai-service indexes the same corpus the file tree shows.
 */
export const SKIP_DIRS = new Set([
  'node_modules', '.git', '.next', 'dist', 'build', '.venv', 'venv',
  '__pycache__', '.turbo', '.cache', 'coverage',
]);
```

### 2c. `collectMdFiles(dirAbs: string, out: string[]): void`

Recursively collects absolute paths of `.md` files (case-insensitive extension check)
under `dirAbs`, appending to `out`. Mirrors `corpus.ts`'s implementation exactly:

- Skips entries whose names start with `.`, except `.claude`.
- Skips directories whose names appear in `SKIP_DIRS`.
- Silently returns on `readdirSync` errors (unreadable directories).

This function is now the single canonical implementation; `corpus.ts`'s copy is deleted.

### 2d. `parseHeadings(content: string): HeadingNode[]`

Parses the heading structure of a markdown file using a stack-based algorithm. Returns
the top-level `HeadingNode[]` (all root-level heading nodes, with children nested).

**Algorithm:**

1. Split `content` on `'\n'`.
2. For each line, test `/^(#{1,6}) (.+)/` (one to six `#` chars, a space, then text).
3. If matched: level = `match[1].length`, text = `match[2].trim()`.
4. Create `node: HeadingNode = { level, text, children: [] }`.
5. Pop the stack while `stack.length > 0 && stack[stack.length - 1].level >= level`.
6. If stack is empty, push to the root array; otherwise push to `stack[last].children`.
7. Push `node` onto the stack.
8. Lines not matching the heading regex are ignored.

**Edge cases:**
- Empty content → returns `[]`.
- Headings inside fenced code blocks (` ``` `) are included; the parser does not
  distinguish code fences from prose. This is acceptable: a `# Title` inside a code
  fence is rare in documentation markdown and the heading text is still useful context
  for navigation. A future phase may add fence-awareness if needed.
- Skipped levels (e.g., h1 → h3 with no h2): h3 becomes a direct child of h1. The
  rendered outline text preserves the semantic nesting using indentation, not level numbers.

### 2e. `buildTree(root: string): FileEntry[]`

Builds the complete corpus heading tree. **Synchronous.** No network calls, no LiteLLM
calls, no async I/O.

1. Call `collectMdFiles(root, files)` to collect all `.md` absolute paths.
2. For each absolute path: read with `fs.readFileSync(abs, 'utf8')`; on any error, use
   empty string.
3. Compute `relPath = path.relative(root, abs)`.
4. Call `parseHeadings(content)` to get the heading tree.
5. Return `FileEntry[]` in filesystem-traversal order.

**Performance target:** ≤ 500 ms for 2,000 files on a local SSD (verified empirically
during development; add a `console.time('buildTree')` / `console.timeEnd('buildTree')`
pair during dev testing, remove before ship).

### 2f. `renderTreeAsText(entries: FileEntry[], maxLevel?: number): string`

Produces a compact indented text representation of the corpus for inclusion in the
agent's prompt. `maxLevel` defaults to `MAX_OUTLINE_DEPTH` (2).

**Output format:**

```
path/to/file.md
  # Document Title
    ## Section One
    ## Section Two
path/to/other.md
  # Overview
```

Rules:
- Each `FileEntry` produces one line: `entry.path`.
- Headings are recursively rendered, indented 2 spaces per nesting depth relative to the
  file line. Heading text is prefixed with the `#` characters matching its level.
- Only headings with `node.level <= maxLevel` are rendered. Children of a suppressed
  node are also suppressed (the entire subtree below `maxLevel` is omitted).
- Files with no headings appear as a single line (path only), with no indented children.
- Output is `lines.join('\n')`. No trailing newline.

**Context size bound:** At `MAX_OUTLINE_DEPTH = 2` (h1 + h2 only), a 1,611-file corpus
with ~5 headings per file produces ~10,000–15,000 lines ≈ 80–120 KB ≈ 20,000–30,000
tokens. This fits within Claude's 200k context window but is at the high end for cheap
models. If prompt budget becomes a concern in practice, `MAX_OUTLINE_DEPTH` can be
lowered to 1 (filenames + h1 only) without changing any other code.

---

## 3. Modified Module: `ai-service/src/agent.ts`

### 3a. Updated `INSTRUCTIONS` constant

The current instructions say "Answer questions using only the retrieved passages provided
in the prompt." This is no longer accurate — the agent now navigates actively.

New constant:

```typescript
const INSTRUCTIONS =
  'You are a documentation Q&A assistant. You have access to a heading outline of the ' +
  'entire corpus in the prompt. Use the readDocFile tool to read files that appear ' +
  'relevant to the question — start with the most promising file(s) based on their ' +
  'headings. Read as few files as needed to answer accurately. Always cite the relative ' +
  'path(s) of the files you read. If after reading the relevant files you still cannot ' +
  'find the answer, say so explicitly rather than guessing.';
```

### 3b. New constant: `MAX_READ_CALLS`

```typescript
/** Maximum readDocFile invocations per question (tool-call budget, FRD §4 Q5). */
const MAX_READ_CALLS = 8;
```

### 3c. Updated `createDocsAgent` signature

```typescript
export function createDocsAgent(
  tier: ModelTier,
  onFileRead?: (path: string) => void,
): Agent
```

- `onFileRead`: optional callback. Called once per successful `readDocFile` execution
  (i.e., when `resolveSafe` succeeds and `readFileSync` succeeds). Not called when the
  path fails the traversal check or the file is unreadable. Not called on budget-exceeded
  calls (those return a synthetic message without reading anything).

### 3d. Budget-enforcing `readDocFile` tool (closure-local)

`createDocsAgent` creates a new tool instance on every call — not a module-scoped
singleton — to ensure the budget counter is per-question, not shared across requests.

```typescript
export function createDocsAgent(tier: ModelTier, onFileRead?: (path: string) => void): Agent {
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

**Note for implementer:** Check whether the installed `@mastra/core` version's `Agent`
constructor accepts a `maxSteps` option. If it does, add `maxSteps: 15` to the options
object as an outer turn limit. If the API has changed from what this spec describes,
follow the installed types (consistent with Phase 9 TR.md §3's implementer note).

### 3e. Removed export: module-scoped `readDocFile`

The previous module-scoped `export const readDocFile` singleton is removed. The tool is
now constructed per call inside `createDocsAgent`. The `setCurrentRoot` export is kept
unchanged; `agent.ts` still owns `currentRoot`.

---

## 4. Modified Module: `ai-service/src/index.ts`

### 4a. Import changes

Remove:
```typescript
import { chunkCount, embedQuery, indexRoot, searchChunks } from './corpus.js';
import type { Chunk } from './types.js';
```

Add:
```typescript
import { buildTree, renderTreeAsText } from './tree.js';
import type { FileEntry } from './tree.js';
```

### 4b. Module-level state changes

Remove: `isIndexing: boolean`, `indexingPromise: Promise<void> | null`, `currentRoot: string | null`

Add:
```typescript
let cachedRoot: string | null = null;
let cachedTree: FileEntry[] = [];
```

### 4c. `ensureIndexed()` → `ensureTree(root: string): void`

Replace the async `ensureIndexed` with a synchronous function:

```typescript
function ensureTree(root: string): void {
  if (root === cachedRoot) return;
  cachedTree = buildTree(root);
  cachedRoot = root;
}
```

No `await`, no concurrency guard, no `isIndexing` flag. This is safe because:
- `buildTree` is synchronous.
- Node's event loop is single-threaded; no two `handleAsk` calls can interleave
  synchronous operations.

### 4d. `handleAsk()` updated flow

1. Parse and validate request body (unchanged — zod schema, `readBody`).
2. Call `setCurrentRoot(root)` (unchanged).
3. Call `ensureTree(root)` — synchronous, no `await`.
4. If `cachedTree.length === 0`: send 200 `{ answer: 'No markdown files found in this root.', sources: [] }` — no LLM call.
5. Build prompt:
   ```typescript
   const treeText = renderTreeAsText(cachedTree);
   const prompt =
     `Corpus outline (file paths and h1–h2 headings):\n${treeText}\n\nQuestion: ${question}`;
   ```
6. Initialize source tracker:
   ```typescript
   const readPaths: string[] = [];
   const agent = createDocsAgent(model, (p) => readPaths.push(p));
   ```
7. Call `agent.generate(prompt)` inside a `try/catch`. On success:
   ```typescript
   const sources = [...new Set(readPaths)];
   sendJson(res, 200, { answer: result.text, sources });
   ```
   On catch: log error + send 502.
8. The outer `catch` that was previously at the bottom of `handleAsk` remains for
   any error not caught by the inner try.

### 4e. Process-level error handlers

Added at module top, before `server.listen()`. Both require `// eslint-disable-next-line no-console` per the project's ESLint config.

```typescript
process.on('uncaughtException', (err: Error) => {
  // eslint-disable-next-line no-console
  console.error('[ai-service] uncaughtException — process will exit:', err);
  process.exit(1);
});

process.on('unhandledRejection', (reason: unknown) => {
  // eslint-disable-next-line no-console
  console.error('[ai-service] unhandledRejection (continuing):', reason);
});
```

**Why `unhandledRejection` does not exit:** In Phase 9, the crash was suspected to be an
unhandled rejection from inside `indexRoot()` / `embedTexts()`. If that is confirmed,
the root cause is removed (embeddings are gone); but the handler is added anyway as a
defensive measure. Exiting on every unhandled rejection would make the service too
fragile; the logged warning is sufficient for diagnosis.

### 4f. Permanent structured logging

The two `console.error` calls added as temporary diagnostics tonight become permanent:
- The `ensureIndexed` catch site: replace with the new `ensureTree` (which cannot fail
  asynchronously), so this specific catch site no longer exists; the error it was guarding
  against is eliminated.
- The `embed/generate` catch site: rename label from `[DIAGNOSTIC]` to `[ai-service]`:
  ```typescript
  // eslint-disable-next-line no-console
  console.error('[ai-service] agent.generate failed:', err);
  ```

The outer `catch` block at the bottom of `handleAsk` also gets a log line:
```typescript
} catch (err) {
  // eslint-disable-next-line no-console
  console.error('[ai-service] unexpected handleAsk error:', err);
  sendJson(res, 500, { error: 'internal_error' });
}
```

---

## 5. Modified Module: `ai-service/src/inference.ts`

Remove the `embeddingModel` export:

```typescript
// DELETE this export:
export const embeddingModel = () => getLitellm().embeddingModel('titan-embed-text-v2');
```

`getLitellm()` and `inferenceModel()` are kept unchanged. The `@ai-sdk/openai-compatible`
package remains in `package.json` — it is still needed for `inferenceModel()`.

---

## 6. Modified Module: `ai-service/src/types.ts`

Remove the `Chunk` interface. Retain all other types unchanged:
- `ModelTier`
- `AskRequest`
- `AskResponse`
- `AskErrorResponse`

The `Chunk` interface's jsdoc note ("the embedding-era type") should be removed along with
the interface itself; do not leave a commented-out block.

---

## 7. Dependency Changes

**No new npm packages.** The `ai-service/package.json` `dependencies` block is unchanged.
The `@ai-sdk/openai-compatible` package is still used (for `inferenceModel`). `zod`,
`@mastra/core`, and `dotenv` are unchanged. `devDependencies` are unchanged.

`embeddingModel()` was the only consumer of `getLitellm().embeddingModel(...)`. Its
removal means the embedding model endpoint is never called, but the package itself does
not need to be removed — unused method access on an installed package is not a problem.

---

## 8. `POST /api/ask` Flow: Before and After

### Phase 9 flow (being replaced)

```
validate → ensureIndexed (async, may block) → chunkCount() === 0? → embedQuery(question)
→ searchChunks(queryVector, 5) → build prompt with passages → agent.generate(prompt)
→ extract sources from chunks → return { answer, sources }
```

### Phase 13 flow (new)

```
validate → ensureTree(root) (sync, instant if cached) → cachedTree.length === 0?
→ renderTreeAsText(cachedTree) → build prompt with outline + question
→ agent.generate(prompt) [multi-turn: agent calls readDocFile 1–8 times]
→ collect onFileRead paths → return { answer, sources }
```

Key differences:
- No embedding at index time, no embedding at query time.
- No pre-retrieved passages in the prompt; the agent decides what to read.
- Sources come from tool-call tracking, not from a pre-computed chunk array.
- The prompt is larger (outline text) but the retrieved content is richer (full files
  instead of 500-word chunks).

---

## 9. Frontend Impact

**None.** The `POST /api/ask` request and response shapes are unchanged:
- Request: `{ question: string, root: string, model: 'cheap' | 'smart' }`
- Success 200: `{ answer: string, sources: string[] }`
- Error non-200: `{ error: string }`

`chatManager.ts`, `chatHistory.ts`, the "Indexing…" state display, the generation
counter, and the model toggle are all untouched. The "Indexing…" state will never be
shown for Phase 13 roots (tree build is synchronous and fast), but the UI code path for
it is harmless and can be removed in a future cleanup phase.

---

## 10. Validation Rules and Constraints

| Constraint | Rule |
|---|---|
| Path traversal in `readDocFile` | `resolveSafe(currentRoot, relPath)` must return non-null; behavior unchanged from Phase 9 |
| Path traversal in `ensureTree` | `buildTree(root)` only reads files returned by `collectMdFiles(root, ...)`, which returns only paths under `root` |
| `LITELLM_API_KEY` isolation | Never serialized into any response; unchanged from Phase 9 |
| `corpus.ts` deletion | All its exports must be removed from `index.ts` import before deletion; TypeScript will catch any lingering references |
| `ai-service/package.json` | `"type": "module"` must remain; no new `dependencies` entries |
| `server.js` | Zero changes; CommonJS constraint unchanged |
| Module line-length | `tree.ts` and updated `agent.ts` / `index.ts` must stay ≤ 150 lines each; split if exceeded |
| ESLint `no-console` | All `console.error` and `console.log` statements need `// eslint-disable-next-line no-console` |
