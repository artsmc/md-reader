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
- **HTML→Markdown (copy feature):** `turndown` 7.x
- **Diagrams:** `mermaid` 10.x + `svg-pan-zoom` 3.x for pan/zoom lightbox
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
- `resolveSafe()` in `server.js` still guards `/api/file` and `/assets/*`
  against path traversal outside `ROOT_DIR` — that boundary is real even
  though the tool is single-user
- Service worker (`public/sw.js`) caches only the app shell
  (`SHELL_URLS` allowlist), network-first — `/api/*` always goes to network
  so live edits during development are never masked by stale cache
- `specs/` is tracked in git (only `dist/` is gitignored) — spec docs for
  each phase live alongside the code, not in a separate untracked location
