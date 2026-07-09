# FRD — Batched File Reads for Ask-Your-Docs Retrieval (md-reader Phase 15)

## Feature ID: batched-file-reads | Date: 2026-07-08

> **Builds on Phase 13:** This document assumes the heading-tree retrieval architecture
> shipped in Phase 13 (`specs/phase-13/FRD.md`, `specs/phase-13/TR.md`) as its baseline.
> The `POST /api/ask` contract, model routing, chat panel, `server.js` proxy, and all
> Phase 12 activity-logging infrastructure are unchanged. This phase modifies only
> `ai-service/src/agent.ts`.

---

## 1. Overview

Phase 13 replaced embedding-based retrieval with heading-tree navigation and agentic
tool calling. The tree-building step is fast and not a bottleneck (~1.5 s even for
3,319 files — pure filesystem walk + regex, no LLM calls). The measured latency driver
is the agent's `readDocFile` tool-calling loop: the tool currently accepts exactly one
path per call, so when the agent needs multiple files to answer a question, each read
is a fully sequential LLM round-trip (request read → receive content → reason → request
next read → ...).

Measured tonight during Phase 13 verification: a detailed question against a 1,611-file
root that required reading 2–3 files with the `smart` tier (claude-4.5-sonnet) took
~26–29 seconds end to end. By comparison, single-file or zero-file-read questions on
the same root completed in ~2–10 seconds. The sequential round-trip cost — not file
I/O, not tree-building, not final answer generation — is the bottleneck.

Phase 15 addresses this directly: the tool is changed so the agent can request multiple
files in a single call when the outline already reveals multiple relevant candidates.
This eliminates (N−1) LLM round-trips for N-file answers, targeting a reduction from
~26–29 s to ~10–15 s for typical 2–3 file questions on the smart tier.

The 90-second proxy timeout installed in Phase 13 (`server.js`) remains as a safety
margin. This phase reduces typical latency but does not eliminate worst-case scenarios.
The timeout is NOT reduced — see §4 Q7.

---

## 2. Background: Why Batching, Not Other Approaches

Three alternatives were evaluated before committing to batched tool calls.

### 2a. Parallel async reads within a single agent turn

Even if the existing single-file tool were called multiple times in one agent turn,
the sequential cost is in the LLM reasoning turns, not in filesystem I/O. The
installed version of Mastra's `Agent.generate()` processes tool calls in turns.
Parallelizing the filesystem reads (which are already ~1 ms per file) would save
microseconds while leaving the multi-turn round-trip cost entirely intact. This is
not the bottleneck.

### 2b. Force-read a designated overview file before the agent's turn

A "pre-read" architecture (always read one hardcoded file before handing off to the
agent) was noted in Phase 13 FRD §7 as a potential mitigation for cheap-tier tool-call
reliability. It reduces LLM round-trips for overview-answerable questions, but with a
fixed latency cost even for questions where the overview file is irrelevant, and no
benefit for multi-file synthesis questions. The batching approach is strictly more
general — it saves round-trips for any question where multiple files are visible
upfront, not just overview questions.

### 2c. `readSection(path, heading)` sub-file tool

Proposed in Phase 13 FRD §8 as a future option. This reduces the size of each file
read but does not reduce the number of round-trips. It would compound well with
batching but is outside Phase 15's scope.

---

## 3. Chosen Direction: Array-Input Tool (`readDocFiles`)

Change `readDocFile` to accept an array of paths — renaming it `readDocFiles` to match
its plural semantics — and return a keyed results array. A single call can now request
up to `MAX_BATCH_SIZE` files at once.

This approach was chosen over the two-tool alternative (keeping singular `readDocFile`
and adding a separate `readDocFiles` for batch use):

**One tool is simpler for both model tiers.** The agent always calls the same tool,
whether reading one file or five. A two-tool setup requires the agent to first decide
which tool is appropriate, adding a reasoning step that is especially risky for
cheap-tier models whose tool-calling reliability is already known to be marginal on
some question types (Phase 13 FRD §7). Removing the choice ("singular or plural tool?")
keeps the tool surface as small as possible and eliminates an entire category of
potential misstep for haiku.

**The array wrapper for single-file calls is a minor ergonomics cost, not a blocker.**
The INSTRUCTIONS update explicitly illustrates both single-element and multi-element
array calls so the agent does not need to infer the pattern from the schema alone.

---

## 4. Open Design Questions — Decisions and Rationale

### Q1: Tool shape — modify existing or add second tool?

**Decision: Modify the existing tool and rename it `readDocFiles`.**

See §3. `inputSchema` changes from `{ path: z.string() }` to
`{ paths: z.array(z.string()).min(1).max(MAX_BATCH_SIZE) }`. Return shape changes from
`{ content: string }` to `{ results: Array<{ path: string; content: string }> }`. The
rename from `readDocFile` (singular) to `readDocFiles` (plural) matches the new
semantics and is applied everywhere: tool `id`, tool registration key, and `INSTRUCTIONS`
text. The rename is safe — the agent constructs a fresh session per question with no
persistent tool state.

### Q2: Budget accounting — per-file or per-call?

**Decision: Per-file. Each path in a batch request consumes one budget slot.**

`MAX_READ_CALLS` is renamed to `MAX_READ_FILES` to document the semantic shift. The
budget's original purpose is to cap total file-read volume per question, not the
number of tool invocations. Per-file counting preserves that intent under batching:
requesting three files in one call costs three budget slots, identically to three
sequential single-file calls.

Belt-and-suspenders: a per-call cap (`MAX_BATCH_SIZE = 5`) limits the maximum files
requestable in a single call regardless of how many budget slots remain. This prevents
a single call from reading an unbounded number of files even if the budget is large.
With `MAX_READ_FILES = 8` and `MAX_BATCH_SIZE = 5`, the worst case is two calls reading
5 + 3 = 8 files total — exactly the existing ceiling.

If the budget is nearly exhausted mid-batch, the call reads as many paths as the
remaining budget allows and returns the budget-exceeded message for the rest, in
iteration order.

### Q3: Path validation for every element

**Decision: Apply `resolveSafe()` independently to every path in the batch. A failing
path returns `{ path, content: '' }` without affecting the other paths in the same call.**

A batch such as `["../../etc/passwd", "README.md"]` must apply `resolveSafe` to each
element independently. The traversal-attempt path returns empty content; the valid
path is still served. This mirrors the existing single-file convention (null from
`resolveSafe` → `{ content: '' }`) and never throws. The whole batch is NOT rejected
on account of one bad path — partial service is strictly better than total failure.

### Q4: Partial failures within a batch

**Decision: Per-file error shape. Failed or missing files return `{ path, content: '' }`;
successful files return `{ path, content: '...' }`. No throw; no batch-level rejection.**

This extends the existing single-file convention directly: `readDocFile` already returns
`{ content: '' }` for unreadable files and never throws. Under batching, each result
element independently follows the same rule. The agent receives every result in the
array regardless of individual file failures, enabling it to synthesize a partial answer
from the elements that did succeed.

### Q5: `onFileRead` callback semantics

**Decision: Fire once per successfully-read file within budget, inside the batch loop —
not once per tool call.**

For a batch of three paths where all three succeed and are within budget, `onFileRead`
fires three times — once per path, in iteration order. `onFileRead` does NOT fire for
budget-exceeded paths, traversal-rejected paths, or file-read failures. The `sources`
array assembled in `index.ts` therefore continues to list individual file paths, not
batch-call identifiers. No change to `index.ts` is required.

### Q6: INSTRUCTIONS update

**Decision: Update Step 1 of the agent instructions to add explicit batching guidance
with a concrete example, while preserving all existing obligation framing.**

The core obligation ("you MUST call the tool before answering") and the exception
(file-structure questions) are unchanged from Phase 13. The haiku-specific guidance
from Phase 13 ("for broad or summary questions, an overview/README-style file is
usually the best first read") is preserved verbatim. Step 1 gains an addition: when
multiple files look relevant upfront, request them together by passing all paths as an
array, with concrete before/after examples. Step 3 gains a matching reminder to batch
on follow-up reads. All occurrences of `readDocFile` in the instructions text are
updated to `readDocFiles`.

Full new INSTRUCTIONS text is in TR.md §4.

### Q7: 90-second proxy timeout

**Decision: The 90-second timeout in `server.js` is NOT changed in this phase.**

Phase 13 increased the proxy timeout from 30 s to 90 s after observing a genuine ~29 s
successful answer under single-file sequential reads. Batching will reduce typical
multi-file latency, but outlier cases — a full `MAX_BATCH_SIZE` call on a slow model,
a very large file in the batch, an edge-case question that hits the full 8-file budget
— can still reach 30–45 s. Reducing the safety margin immediately after shipping would
be premature. The 90 s timeout remains. No changes to `server.js`.

### Q8: Cheap-tier (`claude-3-haiku`) impact

**Decision: Test, do not assume. The task list includes an explicit before/after
comparison using Phase 13's two reference question types.**

Phase 13 FRD §7 documented that haiku reliably calls `readDocFile` for specific-fact
questions but sometimes fails to call it at all for broad/summary questions. The
introduction of array-input schema could affect either direction:
- Positive: one tool, fewer decisions, potentially more reliable.
- Negative: the array wrapper adds schema complexity haiku may misparse.

This is empirical, not theoretical. See Task 6 in task-list.md.

### Q9: Adaptive `MAX_OUTLINE_DEPTH` (secondary optimization)

**Decision: Out of scope — see §8.**

---

## 5. User Stories

**US-1 — Faster multi-file answers (primary)**
As a user asking a question that requires synthesizing two or more markdown files, I
want the answer to arrive substantially faster than under Phase 13's sequential reads,
so the chat panel feels responsive for complex questions.

Acceptance: A 2–3 file answer on the smart tier completes in ≤ 15 s (vs. 26–29 s
measured in Phase 13 verification).

**US-2 — Single-file questions unaffected**
As a user asking a question answered by a single file, I want no regression in latency
or answer quality relative to Phase 13.

Acceptance: Single-file answers still complete in ≤ 10 s on the smart tier. Answer
quality is unchanged — the agent reads the same file via the same path-guarded
mechanism and returns the same content.

**US-3 — Budget enforced across batch calls**
As a user whose question prompts the agent to read many files, I want the per-question
file-read budget to be enforced per-file regardless of whether files are requested
singly or in batches, so no question can read an unbounded number of files.

Acceptance: Total files read per question never exceeds `MAX_READ_FILES` (8). A single
batch call requesting 5 files when 3 slots remain reads 3 and returns the budget message
for the other 2, without throwing and without blocking the rest of the batch.

**US-4 — Path traversal still blocked for every element**
As a user of a local tool that browses potentially private repositories, I want
`resolveSafe()` applied to every path in a batch request so a prompt-injection attempt
embedded in one array element cannot be served by riding alongside a valid path.

Acceptance: A batch containing `"../../etc/passwd"` and `"README.md"` serves
`README.md` normally and returns empty content for the traversal path, with no throw,
no crash, and no error logged (consistent with existing single-file behavior).

---

## 6. Acceptance Criteria

| # | Criterion |
|---|---|
| AC-1 | A 2–3 file answer on the smart tier completes in ≤ 15 s (measured manually; see Task 5) |
| AC-2 | A single-file answer still completes in ≤ 10 s on the smart tier (no Phase 13 regression) |
| AC-3 | Total files read across all tool calls per question never exceeds `MAX_READ_FILES` (8) |
| AC-4 | A batch call that exceeds the remaining budget returns the budget message for overflow paths and serves within-budget paths in the same response |
| AC-5 | `resolveSafe()` is applied to every path in every batch; traversal paths return `{ path, content: '' }` without affecting sibling paths in the same call |
| AC-6 | `onFileRead` fires once per successfully-read file within budget (not once per tool call); `sources` in the response still lists individual file paths |
| AC-7 | `POST /api/ask` response shape `{ answer, sources }` is unchanged; `sources` lists individual file paths, not batches |
| AC-8 | Cheap-tier (`claude-3-haiku`) behavior on Phase 13's two reference question types is explicitly tested and the result documented in task-list.md Task 6 |
| AC-9 | `createDocsAgent` is still called once per `/ask` request; `readCount` is still a per-question closure variable (not a module-level singleton) |
| AC-10 | No changes to `index.ts`, `server.js`, `tree.ts`, `inference.ts`, `types.ts`, or any `src/` module |
| AC-11 | `cd ai-service && npx tsc --noEmit` clean |
| AC-12 | `npm run lint`, `npm run type-check`, `npm run build` all clean |
| AC-13 | Phase 12 activity log gate still fires on HTTP 200 with populated `sources`; confirmed via direct SQLite query |
| AC-14 | The 90 s proxy timeout in `server.js` is not changed |

---

## 7. Edge Cases

| Scenario | Expected Behavior |
|---|---|
| Batch of 1 path (single-element array) | Identical behavior to old single-file call; `readCount` increments by 1; `onFileRead` fires once |
| Batch of `MAX_BATCH_SIZE` (5) paths, all within budget | All 5 served; `readCount` increments by 5; `onFileRead` fires 5 times |
| Batch of 5 paths when 3 budget slots remain | First 3 paths read and returned with content; last 2 return the budget-exceeded message as `content`; `readCount` reaches `MAX_READ_FILES` |
| Batch request with > `MAX_BATCH_SIZE` paths | Zod `.max(MAX_BATCH_SIZE)` rejects before `execute` runs; Mastra returns a schema-validation error to the agent |
| Batch request with empty array | Zod `.min(1)` rejects before `execute` runs; Mastra returns a schema-validation error to the agent |
| Batch contains a path-traversal attempt alongside valid paths | Traversal path → `{ path, content: '' }` (no log, no throw); valid paths in the same call are served normally |
| Batch contains a nonexistent file | `{ path, content: '' }` for that element; `readCount` not incremented; rest of batch unaffected |
| Batch contains a duplicate path | Each occurrence processed independently; `[...new Set(readPaths)]` in `index.ts` deduplicates in the final `sources` response (unchanged) |
| Very large file (~500 KB) in a batch | `readFileSync` returns full content; no crash; other batch members unaffected |
| Empty corpus (0 `.md` files) | Unchanged: `index.ts` returns early before creating the agent; tool is never called |
| `cheap` tier on a broad summary question | Known Phase 13 limitation (FRD §7) may still apply; explicit test required (AC-8, Task 6) |
| Root switch mid-session | Unchanged: `setCurrentRoot` + `ensureTree` run in `index.ts` before agent creation per request |
| Agent reads 5 files in first batch call, then 3 in second | `readCount` reaches 8 after the second call; any third call returns the budget message for all paths |

---

## 8. Out of Scope (Phase 15 Boundary)

- **Adaptive `MAX_OUTLINE_DEPTH`** — No measured evidence that outline transmission is
  a bottleneck; tree-building is ~1.5 s even at 3,319 files. Batching addresses the
  measured bottleneck (sequential LLM round-trips) directly. Revisit if outline-
  transmission cost is separately measured as significant in a future phase.
- **`readSection(path, heading)` sub-file tool** — Reduces per-read payload size but
  does not reduce round-trips; orthogonal to batching. Deferred per Phase 13 FRD §8.
- **Reducing the 90 s proxy timeout** — Explicitly deferred per §4 Q7.
- **Streaming LLM responses** — Single `generate()` call; full answer at once (same as Phase 13).
- **Conversation history / multi-turn memory** — Single-turn Q&A (same as Phase 13).
- **Incremental tree updates on file change** — Static per root-switch (same as Phase 13).
- **Source code indexing** — Markdown only (same as Phase 13).
- **Parallelizing `fs.readFileSync` calls within a batch** — File I/O is not the
  latency driver; LLM round-trips are. Async reads inside the batch loop would add
  complexity with no measurable end-to-end benefit.
- **Removing the "Indexing…" dead-code state from `chatManager.ts`** — Noted in Phase
  13 task-list Notes as a future cleanup; still deferred.

---

## 9. Success Metrics

- Smart-tier 2–3 file answer completes in ≤ 15 s (Phase 13 baseline: ~26–29 s; confirmed in Task 5)
- Smart-tier single-file answer completes in ≤ 10 s; no regression from Phase 13
- Per-file budget enforced: `sources` in any response contains ≤ 8 entries (confirmed by log inspection)
- Cheap-tier behavior on Phase 13 reference questions documented with explicit pass/fail (Task 6)
- Zero occurrences of `MAX_READ_CALLS` or `readDocFile` (singular) remaining in `ai-service/src/` after Phase 15
- `cd ai-service && npx tsc --noEmit` clean
- Core app `npm run lint`, `npm run type-check`, `npm run build` all clean
- Phase 12 activity log entries still appear after a successful ask; `sources` field populated
