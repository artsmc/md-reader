# Technical Context

## Technology Stack
- **Server:** Express 4.19 (`server.js`, CommonJS, single file)
- **Frontend build:** Vite 8.1 in Express middleware mode (no separate Vite
  dev server/port — Express owns port 4400, Vite handles `/src/*` transform
  + HMR)
- **Language:** TypeScript 6.0, strict mode (`noUnusedLocals`,
  `noUnusedParameters`), compiled/bundled by Vite for production
  (`dist/app.bundle.js`)
- **Markdown rendering:** `marked` 12.x
- **HTML→Markdown (copy feature, WYSIWYG save, AI-suggestion accept):**
  `turndown` 7.x — one shared singleton reused across all three features
- **Diagrams:** `mermaid` 10.x, `@viz-js/viz` (Graphviz), `@terrastruct/d2`,
  `svg-pan-zoom` 3.x for the shared pan/zoom lightbox — all three engines
  lazy-loaded only when their fence type is actually present
- **Raw-mode source editing:** `@codemirror/*` 6.x (`state`/`view`/
  `lang-markdown`/`language`/`commands`), lazy-loaded only on first entry
  to raw edit mode — a separate Vite-split chunk, never in `app.bundle.js`
- **UI animation:** `motion` 12.x (normal top-level import, unlike the
  content-type engines above — used on every page load, not per-content-type)
- **Linting/formatting:** `oxlint` + `oxfmt` (Rust-based, not ESLint/Prettier
  — chosen for near-instant feedback)
- **No frontend framework** — vanilla TS + DOM APIs throughout `src/`

## Development Setup
```bash
npm install
npm start          # node server.js — Express + Vite middleware, port 4400
npm run lint        # oxlint src
npm run type-check  # tsc --noEmit --strict
npm run build       # vite build -> dist/
```
Root directory defaults to `/home/artsmc/applications`, overridable via
`MD_READER_ROOT` env var at startup, or changed at runtime via the root
switcher modal (persisted to `localStorage`, applied via `POST /api/root`).

## Key Dependencies
- `express` — HTTP server, all `/api/*` routes, static asset serving
- `marked` / `turndown` — markdown ⇄ HTML conversion
- `mermaid` / `svg-pan-zoom` — diagram rendering and interaction
- `vite` — dev-time module transform + HMR, production bundling
- `better-sqlite3` — local SQLite persistence (`data/activity.sqlite3` for
  activity logging, `data/adhoc.sqlite3` for ad-hoc file content)

## Constraints
- Single-user, localhost-only — no auth, no multi-tenancy, endpoints like
  `GET /api/nearby-dirs` are intentionally filesystem-wide (not confined to
  `ROOT_DIR`) since this is a trusted local tool
- `resolveSafe()` in `server.js` guards every file-serving AND file-writing
  route (`GET`/`PUT /api/file`, `/assets/*`, `/raw-html`, `/api/backlinks`)
  against path traversal outside `ROOT_DIR` — that boundary is real even
  though the tool is single-user. `PUT /api/file` (Phase 18) is the first
  mutation endpoint this tool has ever had and gets the same guard as every
  read endpoint, with an added mtime-based conflict check (see
  systemPatterns.md) since a write is irreversible in a way a read isn't.
- `ai-service/` is a separate, isolated subprocess (own `package.json`,
  loopback-only on `127.0.0.1:4401`) running Mastra agents over a LiteLLM
  sandbox — the core app has zero new dependencies from it and degrades
  gracefully (`503 service_unavailable`) if it isn't running. Powers both
  the ask-your-docs chat panel and the AI action menu's suggestions.
- Service worker (`public/sw.js`) caches only the app shell
  (`SHELL_URLS` allowlist), network-first — `/api/*` always goes to network
  so live edits during development are never masked by stale cache
- `specs/` is tracked in git (only `dist/` is gitignored) — spec docs for
  each phase live alongside the code, not in a separate untracked location
