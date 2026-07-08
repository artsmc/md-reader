# Active Context

## Current Focus
No feature currently in flight. The three-phase runtime root-switcher
feature (dynamic root switching → autocomplete picker → pin/remove/error-
state polish) is complete, committed, and interactively verified. Next
feature work is unscoped — pick up whatever the user asks for next.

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

## Next Steps
None queued. Awaiting next user request.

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
