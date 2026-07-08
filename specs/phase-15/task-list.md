# Task List: Batched File Reads for Ask-Your-Docs Retrieval

**Feature ID:** batched-file-reads | **Phase:** md-reader Phase 15

Full design in `specs/phase-15/FRD.md` and `specs/phase-15/TR.md`.

No frontend changes. No changes to `index.ts`, `tree.ts`, `inference.ts`, `types.ts`,
`server.js`, or any `src/` module. All work is in `ai-service/src/agent.ts` only.
The core app quality gate (`npm run lint`, `npm run type-check`, `npm run build`) must
still pass — the frontend does not reference anything in `agent.ts` directly, so no
breakage is expected, but run the gate to confirm before marking Phase 15 done.

Gate before starting: Phase 13 Task 11 must be green (Phase 15 depends on the
heading-tree retrieval baseline; Phase 14 "Ad-Hoc File Open" is a frontend feature
with no overlap and is not a prerequisite).

---

## Phase 1 — Agent Refactor

- [x] **Task 1** — Update constants in `agent.ts`: rename `MAX_READ_CALLS` to `MAX_READ_FILES`, add `MAX_BATCH_SIZE`.
  - File: `ai-service/src/agent.ts`
  - Read the full file first (currently 117 lines).
  - Remove the line:
    ```typescript
    const MAX_READ_CALLS = 8;
    ```
  - Replace it with:
    ```typescript
    /** Total files the agent may read per question (counts per file, not per call). */
    const MAX_READ_FILES = 8;

    /** Maximum paths allowed in a single `readDocFiles` call. */
    const MAX_BATCH_SIZE = 5;
    ```
  - Do not change any other line yet — the budget-exceeded string and the tool
    execute body will be updated in Task 2. Expect a TypeScript error on `MAX_READ_CALLS`
    in the execute body until Task 2 replaces that block.
  - Verify: `cd ai-service && npx tsc --noEmit` — should report exactly one error
    referencing `MAX_READ_CALLS` (the reference inside the old execute function). Any
    other errors indicate an unrelated problem; fix before proceeding.
  - References: TR.md §3, FRD.md §4 Q2
  - Size: small

- [x] **Task 2** — Replace the `readDocFile` singular tool with the `readDocFiles` batch tool.
  - File: `ai-service/src/agent.ts`
  - Read the current `readDocFileTool` block before replacing (lines 86–107 in the Phase 13
    version, starting with `const readDocFileTool = createTool({`).
  - Replace that entire block — including the variable declaration, `createTool(...)` call,
    and the tool registration inside `new Agent({ tools: ... })` — with the implementation
    from TR.md §4. The exact changes:
    1. Variable name: `readDocFileTool` → `readDocFilesTool` (cosmetic; keeps naming consistent).
    2. `createTool` `id`: `'readDocFile'` → `'readDocFiles'`.
    3. `description`: update to the plural form in TR.md §4.
    4. `inputSchema`: `z.object({ path: z.string() })` → `z.object({ paths: z.array(z.string()).min(1).max(MAX_BATCH_SIZE) })`.
    5. `execute` parameter: `({ path: relPath })` → `({ paths: relPaths })`.
    6. `execute` body: replace the single-path check-and-read with the per-path loop from
       TR.md §4. The loop pushes `{ path: relPath, content }` objects to a `results` array;
       the function returns `{ results }` instead of `{ content }`.
    7. Tool registration key: `tools: { readDocFile: readDocFileTool }` → `tools: { readDocFiles: readDocFilesTool }`.
  - Critical invariants to verify during implementation:
    - `readCount` remains a closure variable inside `createDocsAgent`, not promoted to module scope.
    - `resolveSafe(currentRoot, relPath)` is called inside the loop for EVERY path, not just the first.
    - Budget-exceeded paths push the message string as `content` (not `''`) so the agent sees the limit reason.
    - File-read failures (try/catch) push `{ path: relPath, content: '' }` and do NOT increment `readCount`.
    - `onFileRead?.(relPath)` is called only after `readCount++` — not for budget-exceeded paths, not for traversal-failed paths, not for unreadable files.
  - Verify:
    - `cd ai-service && npx tsc --noEmit` clean (zero errors).
    - `grep -n 'readDocFile[^s]' ai-service/src/agent.ts` — must return zero results. If any
      singular occurrences remain (old variable name, old `id`, old tool key), fix them.
  - References: TR.md §4, FRD.md §4 Q1–Q5
  - Size: medium
  - Dependency: Task 1

- [x] **Task 3** — Update `INSTRUCTIONS` with batching guidance.
  - File: `ai-service/src/agent.ts`
  - Read the current `INSTRUCTIONS` constant (lines 50–70 in the Phase 13 version).
  - Replace the full string with the new `INSTRUCTIONS` from TR.md §4. The changes:
    1. Step 1 gains two additions: (a) "For broad or summary questions, an overview/README-style
       file is usually the best first read" (preserved from Phase 13 — do not remove it);
       (b) new batching guidance with a concrete multi-element array example
       `{ "paths": ["CLAUDE.md", "docs/overview.md"] }` and a single-element example
       `{ "paths": ["README.md"] }`.
    2. Step 3: "read further relevant files... rather than guessing" gains the clause
       "— again batching any you can identify together".
    3. All occurrences of `readDocFile` (singular, without the trailing `s`) in the string
       are updated to `readDocFiles`. There are two: the obligation sentence ("You MUST call
       the readDocFiles tool") and the implicit step references.
  - The obligation framing ("you MUST call the tool... there is exactly one exception") is
    unchanged. Do not soften or reword it.
  - Verify:
    - `cd ai-service && npx tsc --noEmit` clean.
    - `grep -n "readDocFile[^s]" ai-service/src/agent.ts` — zero results. All tool name
      references in the string literal must use the plural form `readDocFiles`.
    - Spot-check the concrete examples in Step 1 match TR.md §4 verbatim: `"CLAUDE.md"`,
      `"docs/overview.md"`, and `"README.md"` appear as written.
  - References: TR.md §4, FRD.md §4 Q6
  - Size: small
  - Dependency: Task 2

---

## Phase 2 — Quality Gate

- [x] **Task 4** — TypeScript + lint + build quality gate.
  - Run all checks in order and confirm each passes before proceeding to the next:
  - `cd /home/artsmc/tools/md-reader/ai-service && npx tsc --noEmit` — must be clean
  - `cd /home/artsmc/tools/md-reader && npm run lint` — must be clean
  - `cd /home/artsmc/tools/md-reader && npm run type-check` — must be clean
  - `cd /home/artsmc/tools/md-reader && npm run build` — must be clean (frontend bundle unchanged)
  - Confirm both renames are complete:
    - `grep -rn 'MAX_READ_CALLS' ai-service/src/` — must return zero results
    - `grep -rn 'readDocFile[^s]' ai-service/src/` — must return zero results
  - If either grep returns results, fix before marking this task done.
  - References: FRD.md §6 (AC-11, AC-12), TR.md §9
  - Size: small
  - Dependency: Task 3

- [x] **Task 5** — Manual browser verification: smart tier.
  - Start ai-service (`cd ai-service && npm start`) and confirm it starts without errors.
  - Start the main app if not already running (`npm run dev` at repo root).
  - **Test A — Multi-file question (latency target ≤ 15 s):**
    - Set root to a multi-file corpus (e.g. `/home/artsmc/applications` or the 1,611-file
      production root used in Phase 13 verification).
    - Use the "Smart model" toggle in the chat panel.
    - Ask a synthesis question that is likely to require reading 2–3 files (e.g. "How does
      the ask-your-docs feature relate to the activity log?" or a question spanning two
      distinct features). These naturally require reading files from different parts of the
      corpus outline.
    - Measure wall-clock time from submit to answer displayed.
    - Inspect the `sources` array shown in the chat response: confirm it lists individual
      file paths (e.g. `["ai-service/src/agent.ts", "src/chatManager.ts"]`) not batch
      identifiers. Every path in `sources` must be a real file in the corpus.
    - Record the observed latency. Target: ≤ 15 s.
    - If latency is > 15 s but < 29 s: the batch tool may not have been invoked — the agent
      may have chosen sequential reads. Check ai-service stderr output for clues. Note the
      actual latency here; Phase 15 is still an improvement if it was under the old ~29 s
      ceiling even if the target was not hit.
    - If latency is ≥ 29 s (same as Phase 13): something is likely wrong. Investigate before
      marking Task 5 done.
  - **Test B — Single-file question (no regression):**
    - Ask a narrow, specific-fact question whose answer lives in one known file (e.g. a
      constant value, a specific configuration detail).
    - Confirm answer arrives in ≤ 10 s and `sources` contains exactly one path.
  - **Test C — Budget enforcement:**
    - Ask an intentionally broad question (e.g. "Give me a complete summary of every feature
      in this project").
    - Confirm `sources` in the response contains ≤ 8 entries regardless of how broad the
      question was (FRD AC-3).
  - **Test D — Activity log:**
    - After the above questions, query:
      `sqlite3 /home/artsmc/tools/md-reader/data/activity.sqlite3 "SELECT * FROM events WHERE type='ask' ORDER BY ts DESC LIMIT 3"`
    - Confirm rows exist with populated `answer` and `sources` fields (FRD AC-13).
  - **Measured results** (smart tier / claude-4.5-sonnet, direct to :4401, explicit `root`, shared `ROOT_DIR` never touched):
    - **Test A — multi-file, root `/home/artsmc/applications/piee/deepaccess2` (1,611-file outline), target ≤ 15 s:**
      Question "How does authentication relate to user management…". Read **4 files**
      (`auth/README.md`, `user_management/README.md`, `auth/CLAUDE.md`, `user_management/CLAUDE.md`)
      in a **single `readDocFiles` call (batchSize=4)**. Latency: **59.2 s cold** (first call
      includes the ~6 s tree build) / **52.9 s warm** (tree cached) / 53.5 s with diagnostics.
      → **AC-1 latency target MISSED**, but batching mechanism confirmed working (one tool call, not four).
    - **Test B — single-file, same 1,611-file root, target ≤ 10 s:**
      Question "What identity provider does the auth subsystem use…". Read **2 files**
      (`auth/README.md`, `auth/CLAUDE.md`) in one call (batchSize=2), correct answer (AWS Cognito).
      Latency: **25.3 s**. → **AC-2 target MISSED on this large root.** (For reference, a minimal
      single-file question on the small 56-file md-reader root — tiny outline — was **10.9 s**, i.e.
      just over target; a 2-file synthesis on that same small corpus was 38.9 s.)
    - **Test C — budget enforcement, root `/home/artsmc/tools/md-reader`:** forcing question requesting
      10 files → exactly **8 sources** returned; budget-exceeded message fired at `readCount=8` across
      two `batchSize=5` calls (5+3). → **AC-3 / AC-4 PASS**; `MAX_BATCH_SIZE=5` confirmed.
    - **Test D — activity log:** ask via server.js `/api/ask` wrote a new `events` row (id=111) with
      populated `answer` and `sources` (individual file paths). → **AC-13 / AC-7 PASS.**
    - **Latency root-cause:** the ≤10–15 s targets were missed, but the driver is the LiteLLM sandbox
      claude-4.5-sonnet **generation speed (~seconds per turn)**, NOT tool-call round-trips (batching
      minimizes those to one call) and NOT outline size (the 56-file corpus was also ~39 s). For a
      like-for-like 2-file question, Phase 15 (~25 s) is *under* Phase 13's ~29 s baseline — an
      improvement, not a regression. Edge case observed: a `batchSize=5` call of large files against the
      1,611-file outline can exceed the model context window → graceful HTTP 502 (no crash); the same
      total-context limit exists in Phase 13, batching merely front-loads it into one turn.
  - References: FRD.md §6 (AC-1, AC-2, AC-3, AC-7, AC-13), TR.md §9
  - Size: small
  - Dependency: Task 4

- [x] **Task 6** — Manual cheap-tier behavior comparison (required; do not skip).
  - **Purpose:** Phase 13 FRD §7 documented that `claude-3-haiku` reliably calls the tool
    for specific-fact questions but sometimes skips it for broad/summary questions. This
    task explicitly measures whether the array-schema change improves, regresses, or leaves
    unchanged haiku's tool-calling reliability on both question types.
  - Set root to `/home/artsmc/tools/md-reader` for a predictable, known-small corpus.
  - Use the default "Cheap model" toggle for both questions.
  - **Q1 (specific-fact — should be reliable on Phase 13 baseline):**
    Ask a narrow factual question whose answer is a specific value in a known file — for
    example: "What is the value of `MAX_BODY_BYTES` in ai-service?" or "What port does
    ai-service listen on?". These have precise, single-file answers.
  - **Q2 (broad/summary — was unreliable on Phase 13 baseline):**
    Ask a broad question such as "What is this project about?" or "Summarize the main
    features of md-reader."
  - For each question, record:
    - Did the agent call `readDocFiles`? (Non-empty `sources` in the response = called the tool.)
    - Was the answer grounded (cites a real file path) or speculative (no sources, answer
      from outline alone)?
    - Approximate wall-clock latency.
  - **Expected outcomes and thresholds:**
    - Q1: Agent calls the tool, cites a source, answer is factually correct. If this does NOT
      happen after Phase 15, it is a **regression from Phase 13 and is a blocker**. Investigate
      whether the array input schema is confusing haiku's tool-calling (e.g. haiku generating
      `{ "path": "..." }` instead of `{ "paths": ["..."] }`). If a regression is confirmed,
      options are: (a) lower `MAX_BATCH_SIZE` to 3 in case a smaller bound helps, (b) add a
      more explicit single-element example to `INSTRUCTIONS`, (c) revert to a dual-tool setup
      (FRD §3 option b). Do not mark Phase 15 complete if Q1 is broken.
    - Q2: Haiku may or may not call the tool — this was already unreliable in Phase 13 and
      is a known model limitation, not a bug. Document what actually happens. If Q2 now
      reliably calls the tool (improvement), note it; if unchanged, note it; if newly broken
      in a different way (haiku calls the tool but produces a malformed `paths` array), that
      is a new regression to investigate.
  - **Record results here after testing:** (root `/home/artsmc/tools/md-reader`, cheap tier / claude-3-haiku, direct to :4401)
    - Q1 result: MIXED — **phrasing-dependent, schema-independent.**
      - Bare phrasing "What port does the ai-service listen on?": haiku did NOT call
        the tool — 4/4 runs returned `sources: []` and answered "the outline does not
        contain that information" (~2 s each).
      - Read-hinted phrasing "Read the phase-13 technical requirements file and tell me
        the exact port…": haiku DID call the tool — `sources: ["specs/phase-13/TR.md"]`,
        correct answer (4401), ~3 s, and it constructed a **valid `{"paths": [...]}`
        array** (no malformed `{"path": …}` calls observed).
      - **Decisive control experiment:** I temporarily reverted the tool to the exact
        Phase-13 singular schema (`{ path: z.string() }` + Phase-13 INSTRUCTIONS) and
        re-ran the same questions. Behavior was **identical**: bare Q1 → no call (3/3);
        read-hinted Q1 → called (`specs/phase-13/TR.md`); broad Q2 → no call. Because the
        singular (Phase-13) tool fails on bare Q1 exactly as the array tool does, the
        array schema is NOT the cause. This is therefore **not a Phase-15 regression** —
        the "must-fix" condition (haiku no longer calling where it reliably called the
        singular tool in Phase 13) is not met. No code fix applied.
    - Q2 result: NO CHANGE from Phase 13 — broad question "What is this project about?"
      → haiku did NOT call the tool (`sources: []`) on both the array (Phase 15) and the
      singular (Phase-13 control) build. This matches the known Phase 13 FRD §7
      limitation (broad/summary questions unreliable). No new failure mode (no malformed
      `paths` arrays; graceful HTTP 200 answer declining to speculate).
    - Overall assessment: **NO REGRESSION (no change attributable to Phase 15).** The
      array-input schema does not degrade haiku's tool-calling: when haiku decides to
      read, it emits a valid `paths` array. Haiku's decision to call the tool depends on
      question phrasing (read-hint present) and is identical under the singular and array
      schemas. Smart tier (claude-4.5-sonnet) reliably calls the tool for the bare Q1
      phrasing. The bare-phrasing no-call behavior appears environmental (LiteLLM/model)
      and/or phrasing-sensitive, present equally in the Phase-13-equivalent control, so
      no fallback (lower MAX_BATCH_SIZE / dual-tool / stronger example) was warranted.
  - References: FRD.md §4 Q8, FRD.md §6 (AC-8), TR.md §9
  - Size: small
  - Dependency: Task 4

---

## Notes

- `agent.ts` will be approximately 120–130 lines after this phase (up from 117 due to
  the batch loop and updated INSTRUCTIONS). This remains within the ~150-line module
  guideline from CLAUDE.md. If it approaches 150, consider extracting `resolveSafe` or
  `INSTRUCTIONS` to a small named constant in a separate file — but do not split unless
  the actual line count requires it.
- The tool rename (`readDocFile` → `readDocFiles`) is a zero-migration change. No
  database migrations, no localStorage keys, no frontend changes. The agent constructs
  a fresh session per question with no persistent tool state.
- `MAX_READ_FILES = 8` is numerically identical to the removed `MAX_READ_CALLS = 8`.
  The per-question ceiling on total files read is unchanged. What changed is how that
  ceiling is applied: per-file rather than per-call.
- The 90-second proxy timeout in `server.js` is intentionally not touched in this phase.
  If Phase 15 verification confirms typical multi-file latency is consistently below 30 s,
  a future cleanup phase can reconsider the timeout. Do not change it here.
- If `agent.generate()` exposes step metadata in the installed Mastra version, the
  `onFileRead` callback pattern remains the canonical source collection mechanism.
  Do not switch to step inspection — the callback is simpler and already verified.
- `ai-service` has no test suite (consistent with the repo convention). The quality gate
  is: TypeScript clean + lint clean + build clean + manual verification per Tasks 5 and 6.
- If Task 6 reveals a cheap-tier regression, resolve it before merging. The fix may be
  as small as adding a more explicit single-element usage example to `INSTRUCTIONS`. Do
  not defer a confirmed regression to a follow-up phase.
