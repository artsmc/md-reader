# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this app is

A local markdown browser that serves `.md` files from a configurable root directory over HTTP. It renders markdown (via `marked`), runs Mermaid diagrams, supports a file-tree sidebar, tabbed navigation, content search, and a directory-switcher modal. It is a single-user local tool — no auth, no database.

## Commands

```bash
# Run the development server (Express + Vite middleware, HMR enabled)
npm run dev   # alias: npm start

# Type-check TypeScript (no emit)
npm run type-check

# Lint TypeScript sources
npm run lint

# Build frontend bundle (Vite, output to dist/)
npm run build

# Format source files
npm run format
```

There is no test suite. The quality gate is: `npm run lint` + `npm run type-check` + `npm run build` all clean, then manual browser validation.

Environment variables: `MD_READER_ROOT` (default `/home/artsmc/applications`), `MD_READER_PORT` (default `4400`), `MD_READER_HOST` (default `127.0.0.1`).

## Architecture

**Two separate runtimes share the same repo:**

1. **`server.js`** — Node/Express backend. CommonJS, no build step, runs directly. Owns all filesystem access. Exposes REST endpoints; the frontend never touches the filesystem directly.

2. **`src/`** — TypeScript frontend, bundled by Vite. Loaded in the browser. Zero npm imports at runtime for `marked`/`mermaid` — those are UMD globals served from `node_modules/` via Express static routes and loaded via `<script>` in `index.html`, making them invisible to Vite's module graph (see `src/types.d.ts` for the ambient declarations).

### Server endpoints

| Endpoint | Purpose |
|---|---|
| `GET /api/root` | Current root directory |
| `POST /api/root` | Change root directory (persists for process lifetime only) |
| `GET /api/tree` | Full directory tree of `.md` files |
| `GET /api/file?path=` | Read a single `.md` file (path-traversal guarded by `resolveSafe`) |
| `GET /api/search?q=` | Full-text substring search across current root, max 50 results |
| `GET /api/search-multi?q=&roots=` | Same search fanned out to multiple roots (comma-separated absolute paths), results tagged with `root` field |
| `GET /api/nearby-dirs?path=` | Filesystem directory autocomplete for the root picker |
| `GET /api/all-files` | Flat list of all `.md` files (used by the quick-open palette) |
| `GET /assets/*` | Serve images/assets referenced from markdown (narrow extension whitelist) |

### Frontend module graph

`app.ts` is the entry point and the only consumer of all other modules. No module imports from `app.ts` — it is the leaf in the dependency direction. The graph is strictly acyclic; `npm run type-check` enforces this.

```
domHelpers.ts     (no src imports — pure utilities)
state.ts          (no src imports — leaf)
beautifulMermaid.ts (no src imports — lazy-imports the beautiful-mermaid npm package)
fileManager.ts    → state
rendering.ts      → state, domHelpers, beautifulMermaid
viewModes.ts      → state, rendering
searchManager.ts  → state, domHelpers
copyPopover.ts    → state, domHelpers
dirPicker.ts      (standalone — no src imports)
paletteManager.ts (standalone — no src imports)
outlineManager.ts (standalone — no src imports)
themeManager.ts   (standalone — no src imports)
app.ts            → all of the above
```

**Module responsibilities:**

- **`state.ts` / `StateManager`** — Single source of truth. Persists to `localStorage` under key `md-reader-state`. `expandedPaths` and `hiddenFolders` are `Set<string>` in memory, serialized as arrays. `rootDir` persists the active root.
- **`fileManager.ts` / `FileManager`** — Fetches and caches file content (`Map<path, string>`), tracks per-tab scroll positions, owns tab open/close logic.
- **`rendering.ts` / `RenderingEngine`** — Configures `marked` once (custom renderer overrides add `data-md-href`/`data-md-src` for copy-as-markdown). Wraps Mermaid fences; rendering is hybrid — `beautifulMermaid.ts` first (theme-following SVG, `.bm-rendered` wrap class), stock `mermaid.run()` fallback for unsupported types (gantt, pie, …) on the always-dark `--surface-diagram` island. Returns a detached `HTMLElement`.
- **`beautifulMermaid.ts`** — `tryRenderBeautiful(source)`: renders supported Mermaid types via the `beautiful-mermaid` npm package (lazy `import()`, same pattern as D2/Graphviz), passing app tokens as the SVG's color variables so diagrams re-theme live with the theme toggle. Returns `null` for unsupported types or failures (allowlist: flowchart/graph, sequence, state, class, ER, xychart).
- **`viewModes.ts` / `ViewModeManager`** — Owns the raw/rendered toggle.
- **`searchManager.ts` / `SearchManager`** — Tree name filter + debounced `/api/search` content search. Handles both single-root and multi-root ("Pinned + Recent") scopes. Scope resets to "This project" on each page load.
- **`copyPopover.ts` / `CopyPopoverManager`** — Selection tracking only (the old two-button `#copy-popover` is gone). Watches selections inside `#content`, captures markdown + cloned Range + path, and hands them to app.ts, which opens `suggestMenu.ts`'s merged action menu — Copy Markdown as the first row, AI rows hidden in raw view.
- **`dirPicker.ts` / `DirPickerManager`** — Root directory modal with autocomplete dropdown backed by `/api/nearby-dirs`. Reads/writes `md-reader-dir-history` and `md-reader-dir-pins` in `localStorage`.
- **`domHelpers.ts`** — Pure utility functions (tree filter recursion, ancestor expansion, clipboard, attribute escaping). Shared by multiple managers; never instantiated.
- **`paletteManager.ts` / `PaletteManager`** — Quick-open palette (Ctrl/Cmd+P). Fetches `/api/all-files` once per open, then fuzzy-filters client-side. Accepts a `navigateTo` callback injected by `app.ts`. Escape is NOT handled locally — it defers to app.ts's centralized Escape priority chain via `isOpen()`, mirroring `dirPicker.ts`'s convention.
- **`outlineManager.ts` / `OutlineManager`** — Heading outline/TOC panel (Phase 6). `buildOutline(contentRoot)` walks `h1–h6` in the live DOM and returns a nested `OutlineEntry[]` tree. `render(entries)` produces nested `<ul class="outline-list">` / `<li class="outline-item">` / `<button class="outline-entry outline-level-{1-6}">` DOM; empty state uses `<div class="outline-empty">`. `clear()` must be called on every tab switch and view-mode change. Always called after the rendered element is inserted into the live DOM — heading elements must be real scroll targets.
- **`themeManager.ts` / `ThemeManager`** — Manual theme switching. Owns `md-reader-theme` in `localStorage` and the sidebar `#theme-toggle` button (cycles System → Light → Dark). Resolves the preference to `data-theme="light|dark"` on `<html>`; the stylesheet's light token block is keyed on `:root[data-theme="light"]`, NOT a `prefers-color-scheme` media query. An inline `<head>` script in `index.html` applies the same resolution pre-stylesheet (flash prevention) — keep the two in sync. `--surface-diagram` stays dark in both themes because Mermaid/D2/Graphviz render dark-themed SVGs.
- **`app.ts`** — Wires all managers together, owns the sidebar tree DOM, folder-visibility panel, tab bar, and Mermaid lightbox. Registers the service worker. The outline panel (`#outline-panel`) is dynamically appended to `#sidebar` by `app.ts`; it is not in `index.html`.

### Static assets

`public/style.css` is the single stylesheet — no CSS preprocessor. CSS custom properties (`--bg`, `--accent`, `--text-dim`, `--border`, etc.) drive the dark theme. Class naming conventions already established:
- `.dir-suggestion-group` — small uppercase label above a list (10px, `var(--text-dim)`, uppercase, 0.06em letter-spacing, 600 weight). Mirror this for any new "label above list" pattern.
- `.view-toggle` / `.view-toggle button` / `.view-toggle button.active` — segmented button group pattern. Mirror this for new two-state toggles (the search scope toggle uses `.search-scope-toggle` / `.search-scope-btn` / `.search-scope-btn.is-active` which follows this same shape).

`public/sw.js` is served directly by Express (bypasses Vite) so cache-version bumps take immediate effect.

### localStorage keys

| Key | Owner | Content |
|---|---|---|
| `md-reader-state` | `StateManager` | Persisted `AppState` (expanded/hidden paths, tabs, view mode, rootDir) |
| `md-reader-dir-history` | `DirPickerManager` | `string[]` of recently visited root paths (max 10) |
| `md-reader-dir-pins` | `DirPickerManager` | `string[]` of pinned root paths |
| `md-reader-theme` | `ThemeManager` | `'system' \| 'light' \| 'dark'` theme preference (also read by the inline head script in `index.html`) |

`searchManager.ts` reads `md-reader-dir-pins` and `md-reader-dir-history` read-only for the multi-root search scope.

## Specs

Feature specs live in `specs/`. Each phase has its own subdirectory (`specs/phase-{n}/`) with a `task-list.md`. The master overnight plan is `specs/overnight-plan.md`. Task-update reports go in `specs/phase-{n}/planning/task-updates/` (or the equivalent subdirectory noted in the task list). Planned phases 7–9 add: HTML mini-browser, diagram-as-code, and ask-your-docs (Mastra + LiteLLM).

## Key constraints

- No new npm dependencies unless the task spec explicitly authorizes them.
- `server.js` is CommonJS (`require`/`module.exports`); never use ESM syntax there.
- `src/` modules must stay below ~150 lines each (SRP; split when exceeded).
- `marked` and `mermaid` are UMD globals — do not `import` them in `src/`; use the ambient types in `src/types.d.ts`.
- `resolveSafe()` in `server.js` is the path-traversal guard for all file-serving routes — always route file access through it.
- Silent-catch + empty-array fallback is the established pattern for `localStorage` reads throughout the codebase.
