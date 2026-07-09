# Phase Summary — Phase 14 (adhoc-file-open)

## Result: COMPLETE — all 10 tasks done, all quality gates green, zero bugs outstanding.

## Tasks completed (5 waves)
1. `adhocDb.js` — new SQLite persistence module, mirrors `activityDb.js`
2. `server.js` — 4 new `/api/adhoc*` routes
3. `src/fileManager.ts` — `isAdhocPath`, `openAdhocFile`, ad-hoc-preserving `clearAll()`
4. `src/htmlViewer.ts` — `renderFromContent()` (srcdoc-based sandboxed iframe)
5. `src/adhocManager.ts` — new drag-drop/file-picker leaf module
6. `index.html` — hamburger button, drop-error element
7. `public/style.css` — hamburger menu, drop-zone, error, trash-button styles
8. `src/app.ts` — full wiring (highest-risk task)
9. Static quality gate (lint/type-check/build)
10. Live interactive browser verification

## Bugs found and fixed during execution (before shipping, not after)
Three real bugs were caught by code review during Task 8 delegation and by the Task 8
agent itself, all fixed before the live verification pass, none found during verification
(meaning the fixes were correct on the first attempt):

1. **`resetStateForRootChange()` would have wiped ad-hoc tabs on every root switch** —
   found via direct code reading before delegating Task 8, not present in the generated
   task-list/FRS. Fixed to preserve ad-hoc `openTabs`/`currentPath` while still clearing
   tree-based state.
2. **The FRS's proposed rehydration snippet would clobber `currentPath`** when more than
   one ad-hoc tab was open at reload (looping `openAdhocFile()` leaves `currentPath` on
   whichever tab was last processed). Fixed to capture and explicitly restore the true
   original `currentPath`/`currentRaw` after the rehydration loop.
3. **Stale `currentRaw` on re-selecting an already-open ad-hoc tab** whose filename
   doesn't end in exactly `.md` (e.g. `.markdown`/`.html`/`.htm`) — found and fixed by the
   Task 8 agent itself, since the generic `fileManager.openFile()` (used by the tab-bar's
   own click handler) only populates `currentRaw` for `.md`-suffixed paths. Fixed by
   falling back to `fileManager.getContent(currentPath)` in the ad-hoc render-dispatch
   branch.

## Live incident during execution (unrelated to code correctness)
Mid-session, the user reported "it can't open html or markdown, it keeps failing" against
the pre-existing, already-running dev server on port 4400. Root cause: that server process
had been running since before this phase's edits started; Vite HMR live-pushed the new
frontend code into the user's browser tab, but Express (`server.js`) doesn't hot-reload —
the new `/api/adhoc` backend routes only existed on disk, not in that already-running
process. Fixed by restarting the dev server; user confirmed working immediately after.

## Quality gates
- `npm run lint` — clean
- `npm run type-check` — clean
- `npm run build` — clean (pre-existing chunk-size/UMD-script warnings only, unrelated)
- Live interactive verification — full checklist (drag-drop single/multi file, HTML
  sandboxing + trust-banner opt-in, unsupported-extension rejection, hamburger menu,
  file-picker path, persistence across reload, tab-close-vs-trash-delete semantics,
  root-switch coexistence, full regression sweep of pre-existing features) — all PASS,
  zero bugs found, zero code changes needed during this pass.

## Files changed
6 modified (`index.html`, `public/style.css`, `server.js`, `src/app.ts`,
`src/fileManager.ts`, `src/htmlViewer.ts` — 487 insertions / 14 deletions), 2 new source
files (`adhocDb.js`, `src/adhocManager.ts`), plus `specs/phase-14/` (this spec).

## Commits
None yet — held per this environment's policy of never committing without explicit user
request. All changes are in the working tree, verified and ready.
