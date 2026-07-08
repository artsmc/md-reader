# Active Context

## Current Focus
Phase 3 of the runtime root-switcher feature: a polish pass on the Phase 2
autocomplete directory picker. A `spec-writer` agent is generating
`specs/phase-3/{FRD,TR,task-list}.md` for four refinements:
1. Pin/favorite directories (persist above Recent)
2. Per-entry removal from Recent history
3. Inline error state when `/api/nearby-dirs` fails repeatedly
4. Stronger visual distinction between Pinned/Recent/Nearby categories

Once specs land, they go through `/spec-review` before execution.

## Recent Changes
- **Phase 1 (done):** Runtime root-directory switching — `POST /api/root`,
  root-switcher modal, `resetStateForRootChange()`, persisted `rootDir` in
  `localStorage`.
- **Phase 2 (done):** Autocomplete directory picker — `GET /api/nearby-dirs`,
  new `src/dirPicker.ts` module (`DirPickerManager`), Recent (localStorage
  history) + Nearby (filesystem siblings) suggestion dropdown, keyboard nav.
  Executed via a 5-wave team workflow (8 tasks, ~6 min wall-clock).
- **Post-ship bugfixes (3 rounds, all found via manual browser testing —
  automated lint/build/tsc all passed but didn't catch these):**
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

## Next Steps
- Await Phase 3 `spec-writer` completion → `/spec-review` → `/start-phase-plan`
  → `/start-phase-execute-team`
- Both `memory-bank/` and `cline-docs/` were just initialized (this pass) —
  no prior baseline existed before this

## Blockers
None currently.

## Learnings
- **Lint/build/type-check passing is necessary but not sufficient** for
  frontend interaction features — all three Phase 2 bugs were DOM-wiring
  and control-flow logic errors invisible to static analysis. Manual
  browser verification (or better, an automated Puppeteer smoke test) is
  required before declaring an interactive feature done.
- **Guard conditions meant to prevent "stale async response after
  close/unmount" must check the container being closed (the modal), not a
  child element whose "open" state is the very thing the guard is trying to
  set for the first time.** This class of bug (checking the effect instead
  of the cause) is worth watching for in any future debounced-fetch code.
- Puppeteer MCP tooling was unavailable this session (stale detached frame,
  no Chrome debug port reachable) — manual user-driven browser testing with
  screenshots was the fallback verification loop for Phase 2's UI bugs.
