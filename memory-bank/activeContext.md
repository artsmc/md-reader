# Active Context

## Current Focus
**Overnight autonomous build in progress (Phases 4-9), self-approved.** User
granted full autonomy — plan, self-approve, execute, test, validate, gate,
commit — for six new features, then went offline for the night. Full plan:
`specs/overnight-plan.md`. Do not wait for user confirmation on scope or
architecture decisions already made in that plan; they are final unless the
user revisits them. Task tracker: tasks #12-17 (one per phase, 4 through 9).

**Phases 4-6 done** (cross-root search, fuzzy quick-open, heading outline).
**Phase 7 next** (HTML mini-browser + presentation mode) — this is the
highest-risk remaining phase before Phase 9, since it changes
`FileManager.openFile()`, which every tab interaction in the app flows
through. This project also now has its own root `CLAUDE.md` (created
during Phase 4, unprompted but accurate — see git history, kept up to date
each phase since) with an endpoints table, module graph, localStorage key
ownership table, and CSS conventions; it loads automatically for every
subsequent phase's agents and is the fastest way to get oriented, faster
than re-reading this file.

**Quick-open is markdown-only by design** (`GET /api/all-files` reuses
`collectMdFiles`, same as content search) — do not expect `.ts`/other
source files to appear in it; that's the documented scope, not a bug.

Phases run strictly sequentially (4→5→6→7→8→9), never concurrently, because
4/5/6/7 all touch `server.js` and/or `src/app.ts` — concurrent-agent edits
to the same file is the one proven failure mode from Phase 2/3. Each phase
gates on: lint/tsc/build clean, `agent-browser` interactive validation,
memory bank updated, committed — before the next phase starts.

If a phase hits a genuine blocker: document it here under Blockers, move to
the next phase rather than stalling. Do not burn the whole night on one
item.

## Feature summary (see specs/overnight-plan.md for full detail)
- **Phase 4:** Cross-root search — new `/api/search-multi`, searches
  pinned+recent roots, groups results by root.
- **Phase 5:** Fuzzy quick-open (Ctrl+P) — new `/api/all-files`, client-side
  fzf-style scoring, new `paletteManager.ts`.
- **Phase 6:** Heading outline/TOC — frontend-only, extracts h1-h6 from
  rendered DOM, new `outlineManager.ts`, click-to-scroll.
- **Phase 7:** HTML mini-browser + presentation mode — tree shows `.html`
  files too, sandboxed iframe (scripts off by default, explicit trust
  toggle), `---`-delimited markdown slides + raw HTML deck presentation,
  reuses existing lightbox chrome.
- **Phase 8:** Diagram-as-code — D2 + Graphviz via WASM (both fully
  client-side, no network/JVM dependency). **PlantUML explicitly excluded**
  — its standard renderers need a JVM or a public server round-trip, wrong
  for a local tool reading potentially sensitive docs.
- **Phase 9:** Ask-your-docs AI panel — isolated `ai-service/` subdir (own
  `package.json`, does not bloat the core app's dependencies), Mastra agent
  + `titan-embed-text-v2` real vector retrieval (not keyword stuffing) via
  LiteLLM sandbox, model routing cheap-by-default
  (haiku/gemini-flash-lite) with escalation to sonnet-4.5. One new
  `POST /api/ask` proxy route in `server.js`; core app has zero new deps
  and degrades gracefully if `ai-service` isn't running. Explicitly scoped
  as an MVP foundation for the user's stated future vision ("render live
  specs from living code") — that broader vision is NOT built tonight.

**Credentials:** `LITELLM_API_KEY`/`LITELLM_BASE_URL` copied from
`/home/artsmc/applications/piee/deepaccess2/agent-layer/.env` into this
project's own gitignored `.env`, verified reachable (model roster confirmed
via `GET /v1/models`). Deliberately did NOT copy that file's AWS GovCloud
SSO credentials, RDS/database passwords, or S3/Bedrock config — user asked
specifically for "inference keys," and that file's other secrets belong to
an unrelated, more sensitive system (a GovCloud compliance-adjacent app).
The LiteLLM key must stay server-side in `ai-service`'s process env — never
serialize it into a response the frontend can read.

---

*(Prior state, before the overnight directive, preserved below for
continuity once Phases 4-9 land.)*

Three-phase runtime root-switcher feature (dynamic root switching →
autocomplete picker → pin/remove/error-state polish) is complete, committed,
and interactively verified as of the end of Phase 3.

## Recent Changes
- **Phase 1 (done):** Runtime root-directory switching — `POST /api/root`,
  root-switcher modal, `resetStateForRootChange()`, persisted `rootDir` in
  `localStorage`.
- **Phase 2 (done):** Autocomplete directory picker — `GET /api/nearby-dirs`,
  new `src/dirPicker.ts` module (`DirPickerManager`), Recent (localStorage
  history) + Nearby (filesystem siblings) suggestion dropdown, keyboard nav.
  Executed via a 5-wave team workflow (8 tasks, ~6 min wall-clock).
- **Phase 2 post-ship bugfixes (3 rounds, all found via manual browser
  testing — automated lint/build/tsc all passed but didn't catch these):**
  1. Dropdown was appended to `#root-modal-inner` instead of
     `#root-input-wrap`, breaking the CSS `position: absolute` anchor.
  2. Click-outside handler referenced the wrong container after fix #1,
     needed a dedicated `_modalEl` (found via `.closest('#root-modal')`)
     separate from the dropdown's injection container.
  3. **The real root cause of "autocomplete never shows anything":**
     `fetchNearby()`'s stale-response guard checked
     `!this.isDropdownOpen()` instead of the modal's own hidden state. Since
     the dropdown starts hidden (no history yet) before its first-ever
     render, this check always evaluated true and discarded every fetch
     result — meaning the dropdown could never open the first time it
     needed to. Fixed by checking `this._modalEl.classList.contains('hidden')`
     instead.
- **Phase 3 (done):** Dir-picker polish pass — pin/unpin directories
  (`md-reader-dir-pins` localStorage key), per-entry Recent removal, inline
  error state after 2 consecutive `/api/nearby-dirs` failures, category
  left-border accents. Executed via a 3-wave team workflow (T1-T5 sequential
  → T6-T9/T10-T15 parallel → T16-T17 verification). The verification wave
  was explicitly briefed on the exact Phase 2 bug classes (DOM append
  target, click-outside container, stale-guard-checks-wrong-element) and
  found zero new bugs via manual code trace — later confirmed by full
  interactive browser testing via `agent-browser`, which also found no
  bugs. This is the first phase of this feature verified in-browser
  *before* being reported done, rather than after a user caught a bug.

- **Phase 4 (done):** Cross-root search — `GET /api/search-multi` fans the
  existing `/api/search` logic out across pinned+recent roots, results
  tagged with `root` and grouped in the UI. Executed via a 3-wave workflow
  (backend + frontend in parallel, then CSS, then a code-trace verification
  pass) — but the workflow's CSS-styling agent went off-task and wrote an
  unrequested (if accurate and useful) root `CLAUDE.md` instead of
  attention-checking its actual assignment; the real CSS work was also
  present in its diff, just undersold in its own summary. Caught by reading
  the full diff rather than trusting the summary text.
- **Phase 4 bug (found via `agent-browser`, not by the workflow's own
  verification wave):** clicking a search result from a non-active root
  showed "Could not load file." every time. `buildResultItem`'s click
  handler passed only `r.path` to the navigation callback, never `r.root` —
  so opening a cross-root result tried to fetch that path relative to the
  *currently active* root instead of the root it actually came from. The
  code-trace verification wave checked endpoint independence, scope
  defaulting, localStorage key correctness, and server-side error handling
  — all correct — but never exercised the actual "click a result" journey,
  which is the one behavior a code trace can't fully substitute for. Fixed
  by extracting `handleRootConfirm`'s root-switch side effects into a
  shared `performRootSwitch()`, reused by `navigateToFile()` when a
  result's `root` differs from the active one.

- **Phase 5 (done):** Fuzzy quick-open palette — `GET /api/all-files`
  (markdown-only, reuses `collectMdFiles`), new `src/paletteManager.ts`
  (fzf-style subsequence scoring, ~45 lines, structurally mirrors
  `dirPicker.ts`'s activeIndex/wrap-around/click-outside patterns),
  `Ctrl`/`Cmd+P` shortcut. Executed via a 4-wave workflow. Verification
  wave found and fixed a real bug: `paletteManager.ts` handled Escape
  locally (`preventDefault()` without `stopPropagation()`), which let a
  single Escape press bubble past the palette to app.ts's centralized
  handler and *also* close the root modal if both happened to be open —
  violating the established convention (`dirPicker.ts` never handles
  Escape locally, always defers to app.ts's single coordinated chain).
  Fixed by removing the local handler and adding `palette.isOpen()` as the
  new top-priority check in that chain. Confirmed via `agent-browser`:
  Ctrl+P doesn't trigger the browser print dialog, fuzzy matching ranks
  scattered-letter queries correctly, Enter/click opens the right file,
  arrow-key nav and single-press Escape all behave correctly.

- **Phase 6 (done):** Heading outline/TOC — new `src/outlineManager.ts`
  (stack-based nested-outline algorithm from flat `h1`-`h6` DOM order),
  toolbar toggle mirroring the existing "Show/hide folders" pattern,
  explicit Raw-mode "Not available" state. Executed via a 4-wave workflow.
  Verification wave found and fixed a real bug: `renderActiveFile()`'s
  "Could not load file" branch never called `outlineManager.clear()`,
  leaving stale outline entries pointing at just-detached heading elements
  (clicking one would silently no-op instead of scrolling).
  **Then I introduced and had to fix two of my own bugs during gating,
  worth recording precisely because I caused them:** (1) the CSS-writing
  agent invented `.outline-header`/`.outline-title` selectors without
  reading `outlineManager.ts`'s real class names, so I restructured
  `app.ts` to give the panel a real static header — but (2) that
  restructuring broke the Raw-mode notice, which I'd left appended to the
  *outer* panel wrapper instead of the *inner* content div `clear()`
  actually empties, causing it to duplicate on every Visual↔Raw toggle
  (caught by literally toggling 4 times and counting `.outline-empty`
  elements — a code trace alone would not have surfaced this, since the
  bug only manifests after a *second* toggle). Both fixed and verified via
  `agent-browser` before commit.

## Next Steps
Phase 7 (HTML mini-browser + presentation mode) execution next. Then 8, 9.

## Blockers
None currently.

## Learnings
- **Lint/build/type-check passing is necessary but not sufficient** for
  frontend interaction features — all three Phase 2 bugs were DOM-wiring
  and control-flow logic errors invisible to static analysis. Manual
  browser verification is required before declaring an interactive feature
  done.
- **Guard conditions meant to prevent "stale async response after
  close/unmount" must check the container being closed (the modal), not a
  child element whose "open" state is the very thing the guard is trying to
  set for the first time.** This class of bug (checking the effect instead
  of the cause) is worth watching for in any future debounced-fetch code.
  Explicitly re-checking for this exact pattern in Phase 3's verification
  wave (rather than a generic "look for bugs" pass) is what let it catch a
  real regression risk (the pinned-only-dropdown-must-still-open guard)
  before it shipped — targeted checklists derived from prior incidents beat
  generic review passes.
- **`agent-browser` is the working browser-automation path in this
  environment**, not the `mcp__puppeteer__*` tools. Puppeteer's MCP server
  got stuck with a permanently detached frame (dead browser process, no
  Chrome debug port) across multiple attempts and multiple sessions,
  and killing the orphaned process to force a respawn caused the MCP
  server to disconnect entirely for the rest of the session instead of
  reconnecting — don't retry-kill it again, go straight to `agent-browser`
  (discovered via `mcp__next-devtools__browser_eval`, which points at the
  `agent-browser` CLI rather than driving a browser itself). Workflow:
  `agent-browser open <url>` → `snapshot -i -c` → `click`/`fill`/`press`
  refs → re-snapshot after any page change (refs go stale). Use
  `eval --stdin` with an IIFE (`(() => { ... })()`) for repeated JS checks
  in the same session — top-level `const` redeclaration errors on a second
  `eval` call otherwise, since the JS context persists across invocations.
- Setting `localStorage` via `eval` does not retroactively re-render an
  already-open dropdown, and calling `.focus()` on an already-focused
  element does not re-fire the `focus` event — both are test-methodology
  traps, not app bugs. Close and reopen the modal after seeding storage to
  get a fresh `focus` event that actually reads the new state.
- **When a render/action path is shared across a "base" result type and a
  "richer" variant that extends it (e.g. `SearchResult` vs.
  `MultiSearchResult` adding `root`), the shared code silently drops the
  richer variant's extra field unless something explicit forwards it.**
  This is easy to miss because nothing errors — the base case keeps working
  perfectly, which is exactly what unit-level and code-trace checks
  exercise. The only reliable way to catch it is to actually exercise the
  richer variant's full journey end-to-end (search → find a cross-root
  result → click it → does the right file actually open), not just confirm
  each function individually does what its own code says. Add "does the
  richer/rarer variant's data actually reach where the base variant's data
  reaches" to the verification checklist for any future shared-render-path
  feature.
- **A fix that touches shared state (a container two code paths both write
  into) needs the SAME re-test discipline as the original feature, not a
  lighter one** — restructuring the outline panel's DOM to fix dead CSS
  silently broke the unrelated Raw-mode notice path, because both `clear()`
  and the notice-append code shared one container and the restructuring
  changed what "the container" meant for one of them but not the other.
  The bug only showed up on the *second* toggle (first toggle: notice
  correctly appears; only repeated toggling reveals the duplication), which
  is exactly the kind of thing a single manual click-through misses. When a
  fix changes which DOM element something gets appended to, explicitly
  re-test every OTHER code path that also appends to or clears that
  element, not just the path the fix was aimed at — and test the
  repeated/toggled case, not just the first occurrence.
