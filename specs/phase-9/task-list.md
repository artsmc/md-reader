# Task List: Ask-Your-Docs AI Panel (md-reader Phase 9)

**Feature ID:** ask-your-docs | **Phase:** md-reader Phase 9

Full design in `specs/phase-9/TR.md` and `FRD.md`. Read TR.md §3 (Mastra
implementer note) before Phase 2 — verify installed `@mastra/core` type definitions
before writing `agent.ts`; Mastra's release cadence is fast.

**Agent assignments:** Phases 1-3 → `mastra-core-developer`; Phase 4 → `express-api-developer`;
Phase 5 → `frontend-developer`; Phase 6 → `ui-developer`; Phase 7 → `frontend-developer`.

Phases 4, 5, and 6 may run in parallel (disjoint files: `server.js` / new
`src/chatManager.ts`+`index.html`+`app.ts` / `public/style.css`).

---

## Phase 1 — ai-service Scaffolding

- [ ] **1.1** — Create `ai-service/package.json` (`"type":"module"`, deps: `@mastra/core
  @ai-sdk/openai-compatible zod dotenv`, devDeps: `typescript tsx`, start: `tsx src/index.ts`)
  and `tsconfig.json` (`module:node16, moduleResolution:node16, strict:true`).
  Run `npm install` inside `ai-service/`. Root `package.json` must remain unchanged.
  Verify: `node_modules/@mastra/core` exists; install exits 0.

- [ ] **1.2** — Create `ai-service/src/types.ts` (`AskRequest`, `AskResponse`, `Chunk`
  interfaces per TR §6/§5) and `ai-service/src/inference.ts` (`createOpenAICompatible`
  pattern from TR §4, `import 'dotenv/config'` at top).
  Verify: `npx tsx src/inference.ts` exits without error.

---

## Phase 2 — Mastra Agent and readDocFile Tool

- [ ] **2.1** — Before writing: read `node_modules/@mastra/core/dist/tools/tool.d.ts`
  and `dist/agent/agent.d.ts` from inside `ai-service/`. Confirm `createTool`,
  `Agent`, and `agent.generate()` match TR §3. If API differs, follow installed types
  and note the divergence. Implement `readDocFile` tool with path-traversal guard
  (TR §3) and `createDocsAgent(tier)` factory. Verify: `npx tsx -e
  "import('./src/agent.ts')"` exits 0.

---

## Phase 3 — Embedding, Retrieval, and HTTP Server

- [ ] **3.1** — Implement `ai-service/src/corpus.ts`: chunker (H2/H3 boundaries, 500-word
  max, 20-word min, prepend `[path] heading:`); batch embedder via
  `embeddingModel().doEmbed({ values: chunkTexts })`; in-memory `Chunk[]` store;
  `cosineSim` (dot product on unit vectors); `topK(vec, k=5)` returning chunks
  with score > 0.3. Export `indexRoot(root): Promise<void>` and `searchChunks`.
  Use same SKIP_DIRS list as `server.js` for file traversal. Verify: smoke test
  — index a 2-3 file directory, embed a query, confirm at least one chunk returned.

- [ ] **3.2** — Implement `ai-service/src/index.ts`: `http.createServer` on
  `127.0.0.1:4401`. POST /ask validates body (zod), tracks `currentRoot` +
  `isIndexing` flag. On root change → `indexRoot()`. Empty store → return "No
  markdown files found". Embed question → `searchChunks` → build prompt →
  `agent.generate()` → `{ answer: result.text, sources: [...unique paths] }`.
  Wrap in try/catch: 502 on LLM errors, 400 on bad input. Verify: `npm run start`
  starts; curl with missing `question` returns 400.

---

## Phase 4 — server.js Proxy Route

- [ ] **4.1** — Add `POST /api/ask` to `server.js` before the Vite middleware block
  (TR §7). `fetch` to `127.0.0.1:4401/ask`, `AbortSignal.timeout(30_000)`.
  503 on ECONNREFUSED/TypeError; forward non-200 as 502. server.js must NOT
  import or read `LITELLM_API_KEY`. Verify: with ai-service stopped, curl returns
  HTTP 503 `{ "error": "service_unavailable" }` within 2 s.

---

## Phase 5 — Frontend Chat Panel

- [ ] **5.1** — Create `src/chatManager.ts` with `ChatManager` class (TR §9).
  Generation counter guard must mirror `dirPicker.ts`'s `fetchNearby()` exactly
  (TR §8): increment before fetch, check after fetch AND after `.json()`.
  `reset()` increments counter + clears panel. Model toggle: checkbox →
  `model: 'cheap' | 'smart'` in request. Render `.chat-msg--user/--ai/--error/
  --loading`. `.chat-msg--ai` includes `.chat-sources`. Module ≤ 150 lines;
  no imports from `app.ts`. Verify: `npm run type-check` clean.

- [ ] **5.2** — Wire in `app.ts` + `index.html`: toolbar toggle button; `<div
  id="chat-panel"></div>` in layout. In `app.ts`: instantiate `ChatManager`,
  `chat.init()` in `init()`, `chat.reset()` from `resetStateForRootChange()`.
  Escape handler: `chat.isOpen()` after `palette.isOpen()`, before `rootModal`.
  Verify: `npm run lint && npm run type-check && npm run build` all clean.

---

## Phase 6 — CSS

- [ ] **6.1** — Add to `public/style.css`: `#chat-panel` (positioned pane, `.hidden`-
  toggled), `.chat-msg--user/--ai/--loading` (use existing `--accent`/`--text`
  variables), `.chat-msg--error` (use `#e06c6c`, the exact hardcoded hex already
  used by `.root-error` — this codebase has no `--danger` custom property, don't
  invent one), `.chat-sources` (`.dir-suggestion-group` label style: 10px,
  `var(--text-dim)`, uppercase, 0.06em letter-spacing). No new CSS custom properties.

---

## Phase 7 — Verification

- [ ] **7.1** — Code-trace: verify generation counter covers both pre- and post-`.json()`
  checks (TR §8). Grep `src/` and `server.js` for `LITELLM_API_KEY` — must be
  zero matches. Trace `../../../etc/passwd` through `readDocFile` guard — confirm
  early return `{ content: "" }`.

- [ ] **7.2** — `agent-browser` validation: ask a question (answer + sources appear);
  stop ai-service then ask (503 message in ≤ 2 s); switch root and ask immediately
  (new-root answer, not old-root); toggle "Smart model" and confirm `model:"smart"`
  in request body.

- [ ] **7.3** — `npm run lint && npm run type-check && npm run build` all clean.
  Update `memory-bank/activeContext.md` and `memory-bank/progress.md`.
  Commit: `feat(phase-9): ask-your-docs AI panel (Mastra + LiteLLM)`.
