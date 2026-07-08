# System Patterns

## Architecture Overview
`server.js` is a single-file Express app that (1) exposes `/api/*` JSON
endpoints backed by synchronous `fs` calls, and (2) hosts Vite in
middleware mode to transform and serve the frontend (`index.html` +
`/src/app.ts`) with full HMR. The frontend was migrated from a monolithic
`public/app.js` into 8 focused TypeScript modules under `src/`, each with a
single responsibility, wired together by `app.ts` as the composition root.

```
server.js (Express + Vite middleware)
  ├─ GET/POST /api/root        — read/switch ROOT_DIR at runtime
  ├─ GET /api/tree             — recursive dir listing (buildTree)
  ├─ GET /api/file             — read a single .md file (path-traversal guarded)
  ├─ GET /api/search           — content search across ROOT_DIR
  ├─ GET /api/nearby-dirs      — sibling-directory lookup for autocomplete
  └─ GET /assets/*             — serves non-md assets referenced by markdown

src/ (frontend, composed in app.ts)
  ├─ state.ts          — StateManager: AppState + localStorage persistence
  ├─ fileManager.ts    — tab lifecycle, per-tab content/scroll cache
  ├─ rendering.ts      — RenderingEngine: marked + mermaid + asset URL rewriting
  ├─ viewModes.ts       — ViewModeManager: Visual/Raw toggle
  ├─ searchManager.ts  — sidebar filter + cross-file content search
  ├─ copyPopover.ts    — CopyPopoverManager: selection -> copy-as-markdown popover
  ├─ dirPicker.ts      — DirPickerManager: root-switcher autocomplete dropdown
  └─ domHelpers.ts     — shared DOM/href utilities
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

## Component Relationships
`app.ts` is the composition root: it constructs `StateManager` first (state
has no dependencies), then `FileManager`/`RenderingEngine`/`ViewModeManager`
(depend on `state`), then `CopyPopoverManager`/`DirPickerManager` (depend on
DOM element references + `state` where relevant). No manager imports
`app.ts` back — the dependency graph is acyclic and one-directional from
`app.ts` outward. Cross-manager coordination (e.g. "Escape closes dropdown
before modal before lightbox") lives in `app.ts`'s event handlers, not
inside any individual manager.
