# System Patterns

## Architecture Overview
`server.js` is a single-file Express app that (1) exposes `/api/*` JSON
endpoints backed by synchronous `fs` calls, and (2) hosts Vite in
middleware mode to transform and serve the frontend (`index.html` +
`/src/app.ts`) with full HMR. The frontend was migrated from a monolithic
`public/app.js` into 8 focused TypeScript modules under `src/`, each with a
single responsibility, wired together by `app.ts` as the composition root.

Current as of Phase 21 (committed). This list is easy to let drift — verify
against `grep -oE "app\.(get|post|put|delete)\('[^']+'" server.js` and
`ls src/*.ts` before trusting it fully; both this file and `CLAUDE.md` have
previously fallen behind the code for multiple phases at a stretch.

```
server.js (Express + Vite middleware)
  ├─ GET/POST /api/root            — read/switch ROOT_DIR at runtime
  ├─ GET /api/tree                 — recursive dir listing (buildTree)
  ├─ GET /api/all-files            — flat .md list (quick-open palette)
  ├─ GET /api/backlinks            — files linking TO a given path
  ├─ GET/PUT /api/file             — read/write a single .md (path-traversal
  │                                   guarded; PUT is mtime-conflict-checked)
  ├─ GET /api/nearby-dirs          — sibling-directory lookup for autocomplete
  ├─ GET /api/search               — content search across ROOT_DIR
  ├─ GET /api/search-multi         — content search fanned across pinned/recent roots
  ├─ GET /assets/*                 — serves non-md assets referenced by markdown
  ├─ GET /raw-html                 — sandboxed HTML file viewer source
  ├─ POST /api/ask                 — ask-your-docs proxy -> ai-service /ask
  ├─ POST /api/suggest-edit        — AI action-menu proxy -> ai-service /suggest-edit
  ├─ GET/DELETE /api/ask-history   — chat Q&A history (SQLite)
  ├─ POST /api/activity            — activity-log write (SQLite)
  └─ POST/GET/GET(:id)/DELETE(:id) /api/adhoc — ad-hoc (dropped) file CRUD (SQLite)

src/ (frontend, composed in app.ts)
  ├─ state.ts          — StateManager: AppState + localStorage persistence
  ├─ fileManager.ts    — tab lifecycle, per-tab content/scroll/mtime cache
  ├─ rendering.ts      — RenderingEngine: marked + mermaid/graphviz/d2 + asset URLs
  ├─ viewModes.ts      — ViewModeManager: Visual/Raw toggle
  ├─ searchManager.ts  — sidebar filter + cross-file/cross-root content search
  ├─ copyPopover.ts    — CopyPopoverManager: selection -> copy-as-markdown + AI-menu trigger
  ├─ dirPicker.ts      — DirPickerManager: root-switcher autocomplete dropdown
  ├─ domHelpers.ts     — shared DOM/href utilities + turndownService singleton
  ├─ paletteManager.ts — quick-open palette (Ctrl/Cmd+P)
  ├─ outlineManager.ts — heading outline/TOC panel
  ├─ backlinksManager.ts — "what links here" panel
  ├─ chatManager.ts / chatHistory.ts / chatMarkdown.ts — ask-your-docs chat panel
  ├─ adhocManager.ts   — drag-and-drop / file-picker ingestion for ad-hoc tabs
  ├─ htmlViewer.ts      — sandboxed iframe HTML rendering + trust toggle
  ├─ editManager.ts / editWysiwyg.ts / editorRaw.ts — in-place editing (WYSIWYG + CodeMirror)
  ├─ suggestEdit.ts / suggestMenu.ts — AI action menu + result/Accept-Reject panel
  └─ types.d.ts        — ambient declarations for the `marked`/`mermaid`/`turndown` UMD globals
```

## Key Technical Decisions
- **No frontend framework**: the app is small enough that vanilla
  TS + DOM is simpler than adopting React/Vue state management overhead.
- **Vite in Express middleware mode, not a separate dev server**: keeps a
  single port (4400) and a single process for `/api/*` + frontend, avoiding
  CORS/proxy setup between two dev servers.
- **`let ROOT_DIR` mutated at runtime** (not re-spawning the process) so
  root switching is instant and stateless from the client's perspective —
  the server is the single source of truth for the current root.
- **`resolveSafe()` path-traversal guard** only applies to endpoints that
  serve file *contents* (`/api/file`, `/assets/*`). `/api/nearby-dirs` is
  deliberately unguarded/filesystem-wide because it's a navigation aid, not
  a content-serving endpoint — see techContext.md constraints.
- **Every manager class owns one concern** and is instantiated once in
  `app.ts`: `StateManager` never touches DOM, `RenderingEngine` never
  touches localStorage, etc. `app.ts` is the only module allowed to wire
  cross-manager calls (e.g. calling `dirPicker.recordSelection()` from the
  root-confirm handler).

## Design Patterns
- **Silent-catch localStorage helpers**: every manager that persists to
  `localStorage` (StateManager, DirPickerManager) follows the same
  `try { ... } catch { /* ignore */ }` shape for both read and write, so a
  full/blocked localStorage degrades a feature instead of crashing the app.
- **Generation counters for stale-async guarding**: `DirPickerManager`
  increments a counter before each debounced fetch and discards the
  response if the counter has moved on by the time it resolves — the
  established pattern for any future debounced-fetch-then-render code path.
- **Render-by-rebuilding-innerHTML**: dropdown/list UI (e.g.
  `renderDropdown()`) clears and rebuilds `innerHTML` rather than diffing —
  acceptable at this app's scale (≤30 items), avoids a virtual-DOM
  dependency.
- **No generic `.hidden` utility class**: every hideable element gets its
  own `#id.hidden { display: none; }` rule in `public/style.css`. This has
  bitten two different phases from opposite directions (CSS written for a
  class the JS never toggles; JS toggling `.hidden` with no matching CSS
  rule, so the element silently stays visible) — always grep for an
  existing `#similar-element.hidden` rule to copy before adding a new
  hideable element, and visually confirm the hidden state, don't just trust
  the `classList.add('hidden')` call.
- **Lazy-import heavy per-content-type engines, never at module load**:
  Graphviz/D2 (Phase 8) and CodeMirror 6 (Phase 18) are all pulled in via
  `await import(...)` only when their content type is actually encountered
  (a `.dot`/`.d2` fence, or entering raw edit mode) — confirmed via
  network-request inspection, not just code reading. Keeps `app.bundle.js`
  small; the heavy engines live in their own Vite-split chunks.
- **Reuse the existing `marked`/`turndownService` round-trip instead of a
  new dependency**: Phase 18's WYSIWYG editing and Phase 19/20's AI-suggestion
  Accept flow both convert HTML back to markdown via the same
  `turndownService` singleton already built for copy-as-markdown, and
  convert markdown to HTML via the `marked` UMD global already used for
  rendering — check whether an existing pipeline already does what a new
  feature needs before reaching for a new library.
- **mtime-based optimistic-concurrency check on writes**: `PUT /api/file`
  (the tool's first-ever mutation endpoint) compares an `expectedMtimeMs`
  sent by the client against the file's current on-disk mtime and returns
  `409` with the current content on a mismatch, rather than silently
  last-write-wins — a direct response to this repo's own documented history
  of concurrent-session lost-write collisions. Any future write endpoint
  should follow the same pattern.

## Component Relationships
`app.ts` is the composition root: it constructs `StateManager` first (state
has no dependencies), then `FileManager`/`RenderingEngine`/`ViewModeManager`
(depend on `state`), then `CopyPopoverManager`/`DirPickerManager` (depend on
DOM element references + `state` where relevant). No manager imports
`app.ts` back — the dependency graph is acyclic and one-directional from
`app.ts` outward. Cross-manager coordination (e.g. "Escape closes dropdown
before modal before lightbox") lives in `app.ts`'s event handlers, not
inside any individual manager.
