# Task List: Tree-Search Retrieval for Ask-Your-Docs

**Feature ID:** tree-search-retrieval | **Phase:** md-reader Phase 13

Full design in `specs/phase-13/FRD.md`, `specs/phase-13/FRS.md`, and `specs/phase-13/TR.md`.

No frontend changes. All work is in `ai-service/src/`. The core app quality gate
(`npm run lint`, `npm run type-check`, `npm run build`) must still pass — ensure no
frontend module references removed types or deleted modules (none should; the frontend
only calls the `/api/ask` proxy endpoint).

Gate before starting: Phase 12 Task 17 must be green.

---

## Phase 1 — Process-Level Observability

These tasks are first because they fix the silent-crash problem that motivated this phase.
They are small, safe, and provide diagnostic value even before the retrieval changes land.

- [ ] **Task 1** — Add `uncaughtException` and `unhandledRejection` handlers to `index.ts`.
  - File: `ai-service/src/index.ts`
  - Read the full file first (currently 144 lines).
  - Add both `process.on(...)` handlers at the top of the module, after the imports and
    before `const HOST = ...`. Each needs `// eslint-disable-next-line no-console` on
    the line immediately before the `console.error(...)` call inside the handler body.
  - `uncaughtException`: log `'[ai-service] uncaughtException — process will exit:'` +
    the error object, then call `process.exit(1)`.
  - `unhandledRejection`: log `'[ai-service] unhandledRejection (continuing):'` + reason.
    Do NOT call `process.exit()`.
  - Verify: Start ai-service with `npm start`. Open a second terminal and run:
    `curl -s -X POST -H "Content-Type: application/json" \
      -d '{"question":"test","root":"/tmp","model":"cheap"}' \
      http://127.0.0.1:4401/ask`
    Confirm it responds (even with an error) without crashing. Then test the handler:
    temporarily add `setTimeout(() => { throw new Error('synthetic crash test'); }, 500);`
    after the handlers, restart ai-service, observe stderr output contains
    `[ai-service] uncaughtException — process will exit:`, then remove the test line.
  - References: FRD.md §4 Q4, FRS.md §4e, TR.md §11
  - Size: small

- [ ] **Task 2** — Make existing `console.error` calls permanent and structured.
  - File: `ai-service/src/index.ts`
  - The two `[DIAGNOSTIC]` console.error lines added tonight (one in the `ensureIndexed`
    catch, one in the embed/generate catch) will be superseded by the Phase 3 rewrite of
    `index.ts`. No changes needed to those lines now — Task 6 will replace them with
    permanent structured versions. This task is a no-op placeholder to record the intent.
  - Verify: N/A — tracked for Phase 3.
  - References: FRD.md §4 Q4
  - Size: small (no-op)

---

## Phase 2 — New Module: `tree.ts`

- [ ] **Task 3** — Create `ai-service/src/tree.ts`.
  - File: `ai-service/src/tree.ts` (new)
  - Read `ai-service/src/corpus.ts` first — particularly `collectMdFiles` and `SKIP_DIRS`,
    which are being migrated to this new module.
  - Implement exactly as specified in TR.md §3: `HeadingNode`, `FileEntry`,
    `MAX_OUTLINE_DEPTH`, `SKIP_DIRS`, `collectMdFiles`, `parseHeadings`, `buildTree`,
    `renderNodes` (internal helper), `renderTreeAsText`. Target ≤ 120 lines.
  - `SKIP_DIRS` values must match `corpus.ts`'s exactly: `node_modules`, `.git`, `.next`,
    `dist`, `build`, `.venv`, `venv`, `__pycache__`, `.turbo`, `.cache`, `coverage`.
  - `collectMdFiles`: identical implementation to `corpus.ts`'s — skips `.`-prefixed
    names except `.claude`, skips `SKIP_DIRS`, collects only `.md` files (case-insensitive).
  - `parseHeadings`: stack-based algorithm per TR.md §3. Test with the spec's inline
    example (h1 → h2 → h3 → h2 nesting) before moving on.
  - `buildTree`: synchronous. No async/await. Returns `FileEntry[]`.
  - `renderTreeAsText`: test that a two-file corpus with known headings produces the exact
    indented output format shown in TR.md §3.
  - Verify:
    - `cd ai-service && npx tsc --noEmit` clean after adding this file.
    - Manual smoke test: add a temporary `console.log(renderTreeAsText(buildTree('/home/artsmc/tools/md-reader')))` to a scratch script, run with `tsx`, confirm the output shows md-reader's own spec files with their headings indented correctly. Remove the scratch script after.
  - References: TR.md §3, FRS.md §2
  - Size: medium

---

## Phase 3 — Agent Refactor

- [ ] **Task 4** — Update `agent.ts` with new instructions, callback signature, and budget.
  - File: `ai-service/src/agent.ts`
  - Read the full file first (currently 76 lines).
  - Replace with the implementation in TR.md §4. Key changes from the current version:
    1. Remove the module-scoped `export const readDocFile` singleton.
    2. Add `MAX_READ_CALLS = 8` constant.
    3. Replace `INSTRUCTIONS` constant with the new navigation-oriented text (TR.md §4).
    4. Change `createDocsAgent(tier: ModelTier)` to
       `createDocsAgent(tier: ModelTier, onFileRead?: (path: string) => void): Agent`.
    5. Move `readDocFile` tool construction inside `createDocsAgent` as a closure-local
       `readDocFileTool` with `readCount` and budget check.
    6. `onFileRead?.(relPath)` is called only when `readFileSync` succeeds AND the budget
       is not exceeded.
  - Do NOT add `maxSteps` to the `Agent` constructor — `AgentConfigBase` has no top-level
    `maxSteps` field in the installed `@mastra/core`. The `maxSteps: 15` limit is instead
    passed directly to `agent.generate()` in `index.ts` (handled in Task 6).
  - Critical: `resolveSafe` logic and path-traversal guard are unchanged — mirror the
    existing implementation exactly (TR.md §4's `resolveSafe` is identical to the current
    `agent.ts` version).
  - Verify:
    - `cd ai-service && npx tsc --noEmit` clean.
    - No TypeScript errors about the removed module-scoped `readDocFile` export (only
      `index.ts` and `agent.ts` itself reference it — `index.ts` will be updated in Task 6).
  - References: TR.md §4, FRS.md §3
  - Size: medium

---

## Phase 4 — `index.ts` Overhaul

- [ ] **Task 5** — Update `index.ts` imports and module state.
  - File: `ai-service/src/index.ts`
  - Read the full file again before editing.
  - Remove: `import { chunkCount, embedQuery, indexRoot, searchChunks } from './corpus.js';`
  - Remove: `import type { Chunk } from './types.js';`
  - Add: `import { buildTree, renderTreeAsText } from './tree.js';`
  - Add: `import type { FileEntry } from './tree.js';`
  - Remove module-level state: `currentRoot`, `isIndexing`, `indexingPromise`.
  - Add module-level state: `let cachedRoot: string | null = null;` and
    `let cachedTree: FileEntry[] = [];`.
  - Remove the `ensureIndexed` async function entirely.
  - Add the synchronous `ensureTree(root: string): void` function (TR.md §6).
  - Verify: `cd ai-service && npx tsc --noEmit` — expect errors on `handleAsk` (which
    still references the old corpus functions). Those are resolved in Task 6.
  - References: TR.md §6, FRS.md §4a–4c
  - Size: small
  - Dependency: Task 3, Task 4

- [ ] **Task 6** — Rewrite `handleAsk()` with the new flow.
  - File: `ai-service/src/index.ts`
  - Replace the `handleAsk` function body with the Phase 13 flow (TR.md §6):
    1. Parse and validate (unchanged).
    2. `setCurrentRoot(root)` + `ensureTree(root)` (sync — no `await`).
    3. Empty corpus check: `if (cachedTree.length === 0)` → return 200 with message.
    4. Build prompt: `renderTreeAsText(cachedTree)` + question.
    5. `const readPaths: string[] = [];` + `createDocsAgent(model, (p) => readPaths.push(p))`.
    6. `const result = await agent.generate(prompt, { maxSteps: 15 })` inside try/catch.
    7. On success: `sendJson(res, 200, { answer: result.text, sources: [...new Set(readPaths)] })`.
    8. On catch: log `[ai-service] agent.generate failed:` + send 502.
  - Also update the `.catch()` on `handleAsk(req, res)` in the server callback to log
    `[ai-service] unexpected handleAsk error:` (TR.md §6 server callback block).
  - All `console.error` calls need `// eslint-disable-next-line no-console` on the
    preceding line.
  - Verify:
    - `cd ai-service && npx tsc --noEmit` fully clean (no remaining corpus references).
    - Start ai-service with `npm start`.
    - `curl -s -X POST -H "Content-Type: application/json" \
        -d '{"question":"What files are in this spec?","root":"/home/artsmc/tools/md-reader","model":"cheap"}' \
        http://127.0.0.1:4401/ask`
      — confirm JSON response with `answer` and `sources` fields (LiteLLM must be running).
    - If LiteLLM is not running: confirm response is `{"error":"llm_unavailable"}` at HTTP 502.
    - Confirm: no crash when `root` is set to the 1,611-file production root.
  - References: TR.md §6, FRS.md §4d–4f
  - Size: medium
  - Dependency: Task 5

---

## Phase 5 — Type and Module Cleanup

- [ ] **Task 7** — Remove `embeddingModel` from `inference.ts`.
  - File: `ai-service/src/inference.ts`
  - Delete the `export const embeddingModel = ...` line (currently line 18).
  - Do NOT remove `getLitellm` or `inferenceModel` — they are still needed.
  - Verify: `cd ai-service && npx tsc --noEmit` clean. Confirm `corpus.ts` is the only
    prior consumer of `embeddingModel` (it is — `index.ts` imported it from `corpus.ts`
    indirectly). Since `corpus.ts` is being deleted in Task 8, no other module references
    `embeddingModel` after this change.
  - References: TR.md §5, FRS.md §5
  - Size: small
  - Dependency: Task 6

- [ ] **Task 8** — Remove `Chunk` interface from `types.ts`.
  - File: `ai-service/src/types.ts`
  - Delete the `Chunk` interface and its jsdoc block (currently lines 28–36).
  - Do NOT modify `ModelTier`, `AskRequest`, `AskResponse`, `AskErrorResponse`.
  - Verify: `cd ai-service && npx tsc --noEmit` clean. The `Chunk` type was imported by
    `corpus.ts` and `index.ts` — both consumers are already updated/removed.
  - References: TR.md §7, FRS.md §6
  - Size: small
  - Dependency: Task 6

- [ ] **Task 9** — Delete `ai-service/src/corpus.ts`.
  - File: `ai-service/src/corpus.ts` (delete)
  - Before deleting: run `cd ai-service && npx tsc --noEmit` and confirm there are zero
    errors. If there are errors referencing `corpus.ts` exports, fix the importing module
    first (there should be none after Tasks 5–8).
  - Delete the file. Run `npx tsc --noEmit` again — must still be clean.
  - Do NOT move `chunkMarkdown` to another module; it is removed entirely.
  - Verify: `cd ai-service && npx tsc --noEmit` clean after deletion.
  - References: TR.md §8, FRS.md "Deleted modules"
  - Size: small
  - Dependency: Task 7, Task 8

---

## Phase 6 — Pointer Notes on Phase 9 Specs

- [ ] **Task 10** — Prepend supersession notes to `specs/phase-9/FRD.md` and `specs/phase-9/TR.md`.
  - Files: `specs/phase-9/FRD.md`, `specs/phase-9/TR.md`
  - Read each file first. Prepend the blockquote note from TR.md §9 before the `# FRD`
    or `# TR` heading line in each file (the note goes above the heading, not below it).
  - The exact text for each note is in TR.md §9. Do not paraphrase — use the exact text.
  - Verify: Open both files in md-reader and confirm the note renders as a blockquote
    at the top. The rest of each file is unchanged.
  - References: TR.md §9, FRD.md §4 Q6
  - Size: small
  - Dependency: none (can be done at any point)

---

## Phase 7 — Quality Gate

- [x] **Task 11** — Full quality gate and manual verification.
  - Run all checks and confirm each passes:
  - `cd /home/artsmc/tools/md-reader && npm run lint` — must be clean
  - `cd /home/artsmc/tools/md-reader && npm run type-check` — must be clean
  - `cd /home/artsmc/tools/md-reader && npm run build` — must be clean
  - `cd /home/artsmc/tools/md-reader/ai-service && npx tsc --noEmit` — must be clean
  - Manual browser checks:
    - [x] Ask a question with the small root (`/home/artsmc/tools/md-reader`) — answer returned with sources (AC-1, AC-4)
    - [x] Ask the same question with the 1,611-file production root — ai-service does NOT crash; answer returned or graceful error (AC-1, AC-2) — verified with a real successful answer once LiteLLM connectivity was restored, not just the graceful-failure path
    - [x] Observe stderr during the above — no `[DIAGNOSTIC]` labels; structured `[ai-service]` labels if any error occurs
    - [x] `uncaughtException` handler test — verified during Task 1's own execution (synthetic-crash test confirmed the handler fires and exits)
    - [x] Stop ai-service; ask a question in the browser — "AI service unavailable" appears within 2 s (AC-6) — verified via direct API call, response in ~0.01s
    - [x] Switch roots; ask a question — no "Indexing…" spinner (AC-11) — verified by code inspection: `ensureTree()` is synchronous, the async indexing state that drove the old spinner no longer exists
    - [x] Ask a question; check `sqlite3 data/activity.sqlite3 "SELECT * FROM events WHERE type='ask'"` — row present (AC-13)
    - [x] Verify `sources` in the activity log row contains file paths, not empty array, for a question that found relevant files (AC-5, AC-13)
    - [x] Confirm no embedding calls appear in the LiteLLM request log during the above questions (AC-16) — verified structurally: `embeddingModel` deleted from `inference.ts`, `corpus.ts` (its only caller) deleted, zero remaining "embed" references in `ai-service/src/`
    - [x] `specs/phase-9/FRD.md` and `specs/phase-9/TR.md` render the supersession note as a blockquote in the browser — verified by markdown source inspection (standard `>`-prefixed blockquote syntax, already a proven working render pattern elsewhere in this app); not re-screenshotted live to avoid touching the shared dev session's active root again
  - **Two issues found during verification and fixed, not part of the original task list:**
    - `agent.ts`'s `INSTRUCTIONS` were strengthened after finding the cheap model (claude-3-haiku) sometimes skipped calling `readDocFile` entirely — see git history and `FRD.md` §7 for the full investigation and the remaining known limitation on broad questions.
    - `server.js`'s `/api/ask` proxy timeout was increased from 30s to 90s after finding a genuine successful multi-tool-call answer (~29s) would have been killed as a false failure under the old single-pass-tuned timeout.
  - References: FRD.md §6 (AC-1 through AC-16), TR.md §13
  - Size: small
  - Dependency: all prior tasks

---

## Notes

- `corpus.ts` is deleted, not archived. Git history preserves it if future reference is
  needed. Do not add a `// @deprecated` comment to a file you intend to delete.
- If `agent.generate()` does not expose `result.steps` or equivalent metadata to extract
  tool-call paths in the installed Mastra version, the `onFileRead` callback pattern is
  the canonical fallback — this is already the spec's primary mechanism, not a fallback.
- The "Indexing…" UI state in `chatManager.ts` becomes permanently dead code after this
  phase (tree build is synchronous; the state is never triggered). Do not remove it in
  this phase — a separate cleanup phase can remove it once Phase 13 is confirmed stable.
- `MAX_READ_CALLS = 8` and `MAX_OUTLINE_DEPTH = 2` are named constants in their
  respective modules, not magic numbers. If tuning is needed during development, change
  the constant, not the call site.
- `ai-service` has no test suite (consistent with the repo convention). The quality gate
  is: TypeScript clean + manual verification per Task 11.
