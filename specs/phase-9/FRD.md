> **Superseded by Phase 13:** The embedding-based retrieval architecture this document
> assumes (detailed in the former `TR.md` §5, "Embedding and In-Memory Vector Store")
> is replaced by tree-search retrieval — see `specs/phase-13/`. The user stories,
> acceptance criteria for the chat panel UI, and model routing (cheap/smart) described
> here remain current.

# FRD — Ask-Your-Docs AI Panel (md-reader Phase 9)

## Feature ID: ask-your-docs | Date: 2026-07-08

---

## 1. Overview

md-reader browses markdown documentation trees (specs, FRDs, TRs, task lists) across
multiple project roots. Navigating them requires the user to manually open and read
files to answer questions like "what's Phase 3's status?" or "which spec defines the
pin cap?". The Ask-Your-Docs panel adds a chat interface that answers questions
synthesized directly from the currently-open root's markdown files, using real vector
retrieval (not keyword stuffing) and an LLM.

The feature runs as an isolated `ai-service/` subprocess. The core md-reader app gains
zero new npm dependencies and degrades gracefully when ai-service is not running.

---

## 2. User Stories

**US-1 — Question answered from current root**
As a user browsing docs in a root, I want to type a question and receive a synthesized
answer drawn from the actual files in that root, so I avoid manually searching across
many files.

Acceptance: Within 10 s (cheap model), the panel displays an answer and the file paths
that informed it. The answer references content that exists in the files.

**US-2 — AI service unavailable state**
As a user with ai-service not running (never started, or crashed), I want to see a clear
"AI service unavailable" message in the chat panel, not a broken spinner or an opaque
HTTP 500, so I know what is wrong and can continue using the rest of md-reader normally.

Acceptance: Panel shows the unavailable message within 2 s of submitting a question.
The sidebar, tabs, and search are unaffected.

**US-3 — Root-switch isolation**
As a user who switches roots mid-session, I want questions asked after the switch to
reflect the new root's docs, not the previous root's, so I never receive stale answers
tied to the wrong corpus.

Acceptance: Any in-flight request for the old root is discarded (generation counter
prevents stale render). The first question after a switch triggers re-indexing of the
new root; the user sees a transient "Indexing…" state during that wait.

**US-4 — Escalation to a smarter model**
As a user with a complex multi-file synthesis question, I want to opt into a smarter
(slower, costlier) model for that specific question without reconfiguring anything
globally, so I can get higher-quality answers when it matters.

Acceptance: A model toggle in the chat panel (cheap / smart) is persistent for the
session but does not persist across reloads (no localStorage). The default is cheap.
The ai-service routes to the selected model tier.

**US-5 — Empty root**
As a user whose current root contains no markdown files, I want a helpful explanation
rather than a confusing empty or failed response, so I understand the limitation.

Acceptance: The panel shows "No markdown files found in this root" without calling
LiteLLM (no wasted embedding call).

---

## 3. Acceptance Criteria

| # | Criterion |
|---|---|
| AC-1 | Answer latency P95 ≤ 10 s for cheap model on a ≤ 200-file root |
| AC-2 | Answer includes the relative paths of the top retrieved files as sources |
| AC-3 | ai-service down → 503 from proxy → "AI service unavailable" in ≤ 2 s |
| AC-4 | Root switch discards in-flight answer; generation counter prevents stale render |
| AC-5 | Empty root returns "No markdown files found" without an LLM call |
| AC-6 | No relevant chunks found → LLM response "I couldn't find relevant information" |
| AC-7 | LiteLLM unreachable → ai-service returns error → panel shows "AI backend unreachable" |
| AC-8 | Core app `npm run lint`, `npm run type-check`, `npm run build` all clean |
| AC-9 | LITELLM_API_KEY is never present in any HTTP response the browser can read |
| AC-10 | Smart model toggle works; default is cheap |

---

## 4. Edge Cases

| Scenario | Expected Behavior |
|---|---|
| Empty root (zero .md files) | Immediate "No markdown files found" message; no LLM call |
| Question submitted immediately after root switch (re-indexing in progress) | Panel shows "Indexing…"; question queued or re-submitted after indexing completes |
| ai-service process not running | ECONNREFUSED in proxy → HTTP 503 → "AI service unavailable" in chat panel |
| LiteLLM sandbox unreachable (network/auth) | ai-service catches fetch error → HTTP 502 → "AI backend unreachable" in chat panel |
| No relevant chunks found (cosine sim all below threshold) | Agent still invoked with empty context; expected to respond "I couldn't find relevant information" |
| User submits question B before question A's response arrives | Generation counter: B increments counter; A's response is discarded on arrival |
| Root switch while LLM call is in flight | Generation counter: new root increments counter on frontend; old response discarded |
| Root with one very large file (>100 KB) | Chunker splits into ≤ 500-token chunks; file is indexed without error |
| Concurrent questions in rapid succession | Each increments generation; only the last one renders |

---

## 5. Out of Scope (MVP Boundary)

- Source code indexing (`.ts`, `.js`, etc.) — markdown only
- Live spec generation from code — explicitly deferred
- Multi-agent Mastra workflows — single agent + single tool
- Persistent vector database — in-memory only
- Incremental re-indexing on file change — static per root-switch
- Conversation history / multi-turn memory — single-turn Q&A
- Streaming LLM responses — single generate() call, full answer rendered at once

---

## 6. Success Metrics

- P95 answer latency ≤ 10 s (cheap model, 100-file root, cold index)
- Zero stale-root answers in manual verification (generation guard)
- Core app bundle size unchanged (ai-service isolated in its own package.json)
- ai-service unavailability does not break sidebar, search, or navigation
