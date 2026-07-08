# FRD — Tree-Search Retrieval for Ask-Your-Docs (md-reader Phase 13)

## Feature ID: tree-search-retrieval | Date: 2026-07-08

> **Supersedes:** `specs/phase-9/FRD.md §5` (retrieval architecture) and the corresponding
> sections of `specs/phase-9/TR.md` (§5 Embedding and In-Memory Vector Store, §6 flow steps
> that reference embed-question and cosine-search). Everything else from Phase 9 remains
> current: the `POST /api/ask` request/response contract, cheap/smart model routing, the
> `ChatManager` / `ChatHistoryManager` frontend, the `server.js` proxy, and the Phase 12
> activity-logging gate are all unchanged.

---

## 1. Overview

Phase 9 introduced an embedding-based retrieval pipeline: every markdown file under the
active root is chunked, every chunk is batch-embedded in one `embeddingModel().doEmbed()`
call, and the resulting vectors are kept in memory. A user question is embedded at query
time, cosine similarity ranks the top-5 chunks, and those passages are stuffed into the
agent's prompt as pre-retrieved context.

That design carries an implicit small-corpus assumption. Tonight, a question against a
real 1,611-file root crashed the entire ai-service Node process with zero logged output.
No catch block fired. Phase 9's own FRD targeted "P95 ≤ 10 s on a ≤ 200-file root" — the
size cap was always there, just never enforced. The crash mechanism is still unconfirmed
(OOM from holding ~1,600 files' worth of chunk text plus embedding vectors simultaneously,
or an unhandled promise rejection that Node's default `--unhandled-rejections=throw`
behavior turned into a process exit) but the cause is unambiguous: a single synchronous
`doEmbed({ values: allChunkTexts })` call on a large corpus.

Phase 13 replaces that retrieval path entirely. It also adds the process-level error
observability that made tonight's crash undiagnosable.

---

## 2. Background: Design Alternatives Considered and Rejected

Four approaches were evaluated tonight before this direction was chosen.

### 2a. PageIndex Python OSS library (github.com/VectifyAI/PageIndex)

MIT-licensed, self-hosted, uses LiteLLM internally. Rejected because ai-service is
TypeScript/ESM. Depending on a Python library would require a subprocess bridge
(`child_process.spawn` + stdin/stdout protocol), adding real operational complexity and
a new runtime dependency for no clear benefit over a native TypeScript implementation.

### 2b. PageIndex hosted MCP server (api.pageindex.ai/mcp)

Rejected on two independent grounds:
1. Requires a separate PageIndex API key/subscription beyond the existing LiteLLM sandbox.
2. Requires uploading document content to PageIndex's cloud — a fundamental mismatch for a
   local tool that browses potentially sensitive or compliance-adjacent private repos. This
   is the same rationale that led Phase 8 to reject PlantUML's public rendering server:
   no third-party network calls with user content.

### 2c. `pageindex-ts` community TypeScript port (github.com/joshuaswarren/pageindex-ts)

Inspected the actual source tonight (not just documentation):
- `parsers.ts`'s `parseMarkdown()` is a clean ~100-line reference: stack-based nested tree
  from `#`–`######` headings, zero exotic runtime dependencies.
- `llm.ts`'s `callLLM()` is a literal unimplemented stub: `// TODO: Integrate with
  OpenClaw's LLM providers` followed by `return "";`. It never calls any real LLM.
- `buildSearchContext()` / `flattenNode()` flatten the entire tree to text and truncate to
  a hardcoded 10,000 characters for one single-shot classification prompt. This is the same
  class of failure as the current embedding approach: most of a 1,611-file corpus would be
  truncated away.
- 1 commit, 5 stars, no releases.

Rejected as a dependency. Its markdown-tree-parsing shape is noted as a loose conceptual
reference for `tree.ts`'s `parseHeadings()`, nothing more.

### 2d. Embedding-only scaling fix (batching, streaming, worker threads)

The embedding path could in principle be patched: batch in groups of N files, stream
results, run in a worker thread to avoid blocking the event loop. All of these fix the
crash mode but not the fundamental cost model: embedding 1,611 files at index time means
~1,611 × (chunk count) API calls to LiteLLM, which is slow, expensive, and must be
re-paid on every root switch. The tree-search approach pays zero embedding cost at index
time and zero at query time — only generation calls are made, and only for the files the
agent actually decides to read.

---

## 3. Chosen Direction: Heading-Tree Navigation with Agentic Tool Calling

Replace the embedding + cosine-similarity path with:

1. **Heading-tree index** — at root-switch time, walk all `.md` files synchronously, parse
   h1–h6 headings using a regex-based stack parser, and store as a `FileEntry[]` tree in
   memory. Zero LLM calls. Zero embedding calls. Estimated time for 1,611 files on local
   SSD: 100–300 ms.

2. **Compact outline in the prompt** — render the heading tree as indented text (h1 and h2
   only, to bound context size) and pass it to the Mastra agent as the question prompt's
   prefix. The agent sees the entire corpus structure as navigable context.

3. **Agent-driven exploration via `readDocFile`** — the existing `readDocFile` tool is
   already part of `agent.ts`. Rather than receiving pre-retrieved passages, the agent now
   actively reads whichever files its reasoning identifies as relevant. Mastra's
   `Agent.generate()` already supports multi-turn tool calling natively.

4. **Source tracking via callback** — `createDocsAgent()` accepts an `onFileRead` callback
   injected by `index.ts`. Each successful `readDocFile` call records the path, replacing
   the current `chunks.map(c => c.path)` source extraction.

---

## 4. Open Design Questions — Decisions and Rationale

### Q1: Full replace vs. hybrid by corpus size

**Decision: Full replace. Embeddings are removed entirely.**

Rationale:
- A hybrid (embeddings for small roots, tree-search for large) reintroduces crash risk
  the moment a "small" root grows past the threshold. There is no safe static threshold.
- The tree-search approach works correctly for small roots: a 10-file root produces a
  trivially small heading outline and the agent finds its answer in 1–2 tool calls.
- Maintaining two retrieval paths doubles the code surface and test surface with no
  measurable quality benefit — the agent reading actual file content is strictly more
  faithful than cosine-similarity over truncated chunks.
- Removing `embeddingModel()` and the `titan-embed-text-v2` endpoint call simplifies the
  LiteLLM dependency: only completion/generation calls remain, which have clearer error
  modes and smaller latency variance.

### Q2: Per-node summaries — yes or no

**Decision: No per-node summaries. Zero LLM calls at index time.**

Rationale:
- LLM-generated summaries at index time would cost 1 LLM call × file/section count.
  For 1,611 files this is ≥ 1,611 API calls, replacing one scaling problem (OOM from
  embeddings) with another (latency/cost from summarization). This does not solve the
  problem; it relocates it.
- Raw heading text plus file paths is sufficient navigational context. The agent can
  identify likely-relevant files from heading titles alone, then read them selectively.
- If raw headings prove insufficient (a future observation), a `readSection(path, heading)`
  tool reading only one heading's content can be added in a later phase without disturbing
  the rest of this architecture.

### Q3: Re-indexing cost model

**Decision: Synchronous tree build, simple root-key cache, no async concurrency guards.**

`buildTree(root)` is a pure synchronous FS walk + regex operation. It does not call any
external API. For 1,611 files it takes ~100–300 ms, acceptable on every root switch.
Because there is no async operation, the `isIndexing` / `indexingPromise` concurrency
guard in `index.ts` becomes unnecessary and is removed. `ensureTree(root)` is a
synchronous function: `if (root === cachedRoot) return; cachedTree = buildTree(root);
cachedRoot = root;`.

### Q4: Error observability overhaul

**Decision: Two permanent changes in index.ts.**

(a) All `console.error` calls at catch sites in `handleAsk()` become permanent (the two
    temporary `[DIAGNOSTIC]` lines added tonight are renamed and their `eslint-disable`
    comments are made permanent, not removed). Every catch site logs the real error object.

(b) Process-level handlers are added at module top before `server.listen()`:
- `process.on('uncaughtException', ...)` — logs the error and calls `process.exit(1)`.
  This ensures the crash mode that occurred tonight produces a visible log entry before
  the process dies, enabling diagnosis.
- `process.on('unhandledRejection', ...)` — logs the reason but does NOT call
  `process.exit()`. Replaces Node's default `--unhandled-rejections=throw` behavior with
  a logged warning that allows the server to continue serving other requests.

### Q5: Tool-call budget

**Decision: `MAX_READ_CALLS = 8` soft limit per question.**

`createDocsAgent()` maintains a per-session `readCount` counter in the tool closure.
After 8 successful `readDocFile` calls, subsequent calls return:
`{ content: '(budget exceeded — ${MAX_READ_CALLS} files already read; try a more specific question)' }`

The agent receives this as the file's "content" and can synthesize a partial answer with a
note to the user. This is a soft limit: the agent continues running rather than throwing.
If Mastra's `Agent.generate()` accepts a `maxSteps` parameter in the installed version, it
is set to `15` total agent turns as an outer bound. Sources are collected only from calls
that returned real content (not budget-exceeded calls).

### Q6: Supersession of Phase 9 specs

**Decision: Phase 13's FRD explicitly supersedes Phase 9 §5 retrieval architecture.**

A pointer note will be prepended to `specs/phase-9/FRD.md` and `specs/phase-9/TR.md`
indicating which sections are superseded by Phase 13 and which remain current.

**What remains current from Phase 9:**
- `POST /api/ask` request/response contract: `{ question, root, model }` → `{ answer, sources }`
- Cheap/smart model routing (`MODEL_ALIAS` in `agent.ts`)
- Chat panel UI: `src/chatManager.ts`, `src/chatHistory.ts`
- Error response shape: `{ error: string }` at non-200
- `server.js` proxy route (unchanged)
- Phase 12 activity-logging gate (success = HTTP 200 with `{ answer, sources }`)

**What is replaced by Phase 13:**
- Phase 9 §5 "Embedding and In-Memory Vector Store" (`corpus.ts` in its entirety)
- Phase 9 §6 flow: embed-question → cosine top-5 → stuff passages into prompt
- Phase 9 TR.md §5 types: `Chunk` interface in `types.ts`
- `inference.ts`'s `embeddingModel()` export
- The `ensureIndexed()` / `isIndexing` / `indexingPromise` concurrency machinery

---

## 5. User Stories

**US-1 — Question answered from any size root**
As a user browsing docs in any root (small or large), I want to type a question and
receive a synthesized answer drawn from the actual files, regardless of how many files
the root contains, so I am never subject to a silent process crash.

Acceptance: ai-service does not crash for roots with 1–2,000+ markdown files.
Answer is returned within 30 s (P95, smart model, any corpus size).

**US-2 — AI service unavailable state (unchanged from Phase 9 US-2)**
As a user with ai-service not running, I want to see a clear "AI service unavailable"
message in the chat panel, not a broken spinner or an opaque error.

Acceptance: Panel shows the unavailable message within 2 s. The rest of md-reader is
unaffected.

**US-3 — Root-switch isolation (unchanged from Phase 9 US-3)**
As a user who switches roots mid-session, I want questions asked after the switch to
reflect the new root's docs.

Acceptance: The first question after a root switch triggers a synchronous tree rebuild
(fast, no "Indexing…" spinner needed — see AC-11). Stale-root answers are prevented by
the generation counter on the frontend (unchanged).

**US-4 — Escalation to a smarter model (unchanged from Phase 9 US-4)**
As a user with a complex multi-file synthesis question, I want to opt into the smart
model for that question.

Acceptance: Chat panel model toggle works; default is cheap.

**US-5 — Empty root (unchanged from Phase 9 US-5)**
As a user whose root contains no markdown files, I want a clear explanation.

Acceptance: "No markdown files found in this root." without an LLM call.

**US-6 — Crash produces a log entry**
As an operator running ai-service, I want any process crash to produce a log entry
before the process exits, so I can diagnose the cause.

Acceptance: An `uncaughtException` or `unhandledRejection` event is logged to stderr with
the full error object before the process exits (or in the case of unhandled rejections,
before continuing).

---

## 6. Acceptance Criteria

| # | Criterion |
|---|---|
| AC-1 | ai-service does not crash for any corpus size up to 2,000 `.md` files |
| AC-2 | Answer returned for a 1,611-file root (the root that crashed tonight) |
| AC-3 | P95 answer latency ≤ 30 s (smart model, any corpus); ≤ 10 s for ≤ 50-file roots |
| AC-4 | Answer includes relative paths of files actually read as sources |
| AC-5 | Sources list contains only files the agent called `readDocFile` on |
| AC-6 | ai-service down → "AI service unavailable" in chat panel within 2 s |
| AC-7 | Root switch discards in-flight answer (generation counter, unchanged) |
| AC-8 | Empty root returns "No markdown files found" without an LLM call |
| AC-9 | After ≥ 8 `readDocFile` calls, agent receives budget-exceeded content |
| AC-10 | `uncaughtException` is logged to stderr before process exits |
| AC-11 | Root switch does NOT show an "Indexing…" spinner (tree build is synchronous) |
| AC-12 | `POST /api/ask` response shape `{ answer, sources }` is unchanged |
| AC-13 | Phase 12 activity log gate still fires on HTTP 200 with correct shape |
| AC-14 | Core app `npm run lint`, `npm run type-check`, `npm run build` all clean |
| AC-15 | `LITELLM_API_KEY` is not present in any HTTP response the browser can read |
| AC-16 | No embedding calls to LiteLLM during either index time or query time |

---

## 7. Edge Cases

| Scenario | Expected Behavior |
|---|---|
| Root with 1,611 files (tonight's crash case) | Tree built synchronously in ~300 ms; agent navigates via tool calls; answer returned |
| Root with 0 `.md` files | Immediate "No markdown files found"; zero LLM calls |
| Root with 1 enormous `.md` file (>500 KB) | `readDocFile` returns full content; agent processes it; no crash |
| Agent calls `readDocFile` 9+ times | 9th+ call returns budget-exceeded message; agent synthesizes partial answer |
| Malformed markdown (no headings) | `parseHeadings()` returns empty array; file still appears in tree with path only |
| File deleted between tree build and `readDocFile` call | `readDocFile` returns `{ content: '' }` (existing `try/catch` behavior); not a source |
| Root switch while LLM generation is in flight | Generation counter on frontend discards stale response; new tree built for new root |
| Question submitted after root switch but before first `handleAsk` call | `ensureTree()` runs synchronously at start of `handleAsk`; no race possible |
| LiteLLM unreachable during `agent.generate()` | `catch` block logs error, returns HTTP 502 `{ error: 'llm_unavailable' }` |
| `uncaughtException` thrown outside any request handler | Logged to stderr; process exits with code 1; server.js proxy returns 503 on next request |
| `unhandledRejection` event fires | Logged to stderr; server continues; next request handled normally |
| Tree text exceeds ~50 KB (very large corpus with many headings) | `renderTreeAsText` caps at h1+h2 headings; output stays bounded; no truncation error |
| Broad/summary question (e.g. "what is this project about?") on the `cheap` model tier | **Known limitation, not a bug** — see note below |

**Known limitation — `cheap` tier tool-calling reliability on broad questions.** Live-tested
tonight: `claude-3-haiku` reliably calls `readDocFile` for pointed, fact-specific questions
(e.g. "what is the value of X and which file defines it") after `agent.ts`'s `INSTRUCTIONS`
were strengthened with an explicit "you MUST call readDocFile" framing plus a concrete
example. For broad/summary questions, haiku sometimes still answers from the heading
outline alone, or — after further prompt strengthening — correctly *articulates* that it
should call the tool but does not actually execute the call, then declines to answer. This
was diagnosed as a `claude-3-haiku` tool-calling reliability limit via this LiteLLM/Mastra
pipeline, not an ambiguous-instructions problem (confirmed by testing `smart` — `claude-4.5-sonnet`
— on the identical question, which reliably calls the tool and cites real sources). A
server-side "always force-read one designated overview file before the agent's own
tool-calling loop" architecture was considered as a more robust fix but deferred — it
changes the request flow and deserves its own scoped design pass rather than a same-night
patch. **Mitigation:** users needing grounded, cited answers to broad questions should use
the "Smart model" toggle; the `cheap` tier remains reliable for pointed, specific questions.

---

## 8. Out of Scope (Phase 13 Boundary)

- Incremental tree updates on file change — static per root-switch (same as Phase 9)
- Streaming LLM responses — single `generate()` call, full answer at once (same as Phase 9)
- Conversation history / multi-turn memory — single-turn Q&A (same as Phase 9)
- A `readSection(path, heading)` sub-file tool — deferred to a future phase
- Per-node LLM summaries at index time — explicitly decided against (§4, Q2)
- Source code indexing (`.ts`, `.js`, etc.) — markdown only (same as Phase 9)
- Updating the `specs/phase-9/` files themselves — pointer notes only; those files are
  not modified beyond the supersession note prepended to each

---

## 9. Success Metrics

- ai-service survives a question against the 1,611-file root without crashing
- P95 answer latency ≤ 10 s for roots ≤ 50 files; ≤ 30 s for any corpus
- Zero embedding calls to LiteLLM (confirmed by LiteLLM request log)
- Tree build time ≤ 500 ms for 2,000-file corpus (measured via `console.time` during dev)
- `process.on('uncaughtException', ...)` handler fires and logs on a synthetic test throw
- Core app bundle size unchanged (ai-service is isolated; no changes to `src/`)
- Phase 12 activity log entries still appear after an `ask` question is answered
