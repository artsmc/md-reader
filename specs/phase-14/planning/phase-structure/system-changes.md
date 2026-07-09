# System Changes — Phase 14 (adhoc-file-open)

## New files
- `adhocDb.js` (repo root) — SQLite persistence, mirrors `activityDb.js`. **HIGH** impact (new data layer).
- `src/adhocManager.ts` — drag-drop + file-picker + FileReader + POST orchestration. **HIGH** impact (new core interaction).
- `data/adhoc.sqlite3` — created at runtime by `adhocDb.js`, not committed (already gitignored via `data/`).

## Modified files
- `server.js` — 4 new routes (`POST/GET/GET:id/DELETE:id /api/adhoc`). **HIGH** impact (new API surface).
- `src/app.ts` — hamburger menu DOM/wiring, `openAdhocTab`, `renderAdhocHtmlFile`, `removeAdhocTab`, ad-hoc dispatch branch in `renderActiveFile()`, trash button in `renderTabs()`, rehydration loop in init. **HIGH** impact (touches the shared dispatch/tab-render paths every other tab type also uses).
- `src/fileManager.ts` — `isAdhocPath`, `openAdhocFile`, narrowed `clearAll()`. **HIGH** impact (`clearAll()` runs on every root switch).
- `src/htmlViewer.ts` — additive `renderFromContent()` export only. **LOW** impact (no existing function modified).
- `index.html` — hamburger button + drop-error div. **LOW** impact (additive markup, no ID renames).
- `public/style.css` — new selectors only (hamburger menu, drop-zone, drop-error, tab-remove-btn). **LOW** impact.

## Cross-app impact
None. Single app (`md-reader`) only. No changes to `ai-service/` (Phase 9/13's isolated
AI subdir) or any other repo.

## Explicit non-changes (confirm during Task 8/9 review)
- `resolveSafe()` — untouched, not applicable to the new DB-backed routes.
- `activityDb.js` / `data/activity.sqlite3` — untouched, separate DB file per FRD §4 Q1.
- `#root-switcher-btn` / `#root-label` IDs — not renamed (only referenced elsewhere in `src/app.ts` and `public/style.css`).
- `htmlViewer.ts`'s existing `render()`/`enableScripts()`/`buildTrustBanner()` — unchanged, only a new sibling export added.
