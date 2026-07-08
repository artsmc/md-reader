# Task List: Backlinks Panel

**Feature ID:** backlinks-panel | **Phase:** md-reader Phase 17

Full design in `specs/phase-17/FRD.md` and `specs/phase-17/TR.md`.

> **Note:** `/job-queue` is not present in this repo's `.gitignore` (current entries: `dist/`,
> `.env`, `ai-service/node_modules/`, `data/`). If you use a job-queue working directory,
> consider adding `/job-queue` to `.gitignore` so temporary job folders are never committed.

---

## Phase 1 — Backend (server.js)

- [ ] **Task 1** — Add `normalizeRelativePath` helper to `server.js`
  - Read `server.js` in full first (CommonJS, no build step).
  - Add the pure-string `normalizeRelativePath(href, filePath)` function (TR.md §3.1) after
    the existing `resolveSafe` definition. Logic must be a character-for-character mirror of
    `domHelpers.ts` lines 88–103 — divergence causes silent link-resolution mismatches.
  - No imports needed; pure string manipulation only.
  - Verify: manual unit check — `normalizeRelativePath('../foo.md', 'bar/baz.md')` → `'foo.md'`
  - References: TR.md §3.1 | Size: small | No dependencies

- [ ] **Task 2** — Add `extractLinks` helper to `server.js`
  - Add `extractLinks(content)` (TR.md §3.2) immediately after `normalizeRelativePath`.
  - Must exclude fragment-only, external, mailto, data hrefs (mirrors `isExternalOrSpecialHref`
    in `domHelpers.ts`). Must strip `#fragment` before the `.md` extension check.
  - Verify: manual check — `extractLinks('[a](foo.md) [b](http://x.com) [c](#sec)')` → `['foo.md']`
  - References: TR.md §3.2 | Size: small | Depends on: Task 1

- [ ] **Task 3** — Add `GET /api/backlinks` endpoint to `server.js`
  - Add the endpoint (TR.md §3.3) after the existing `/api/all-files` handler.
  - Must validate `path` param (string, ends with `.md`), call `resolveSafe`, use
    `collectMdFiles` (unchanged), and call `normalizeRelativePath` + `extractLinks` per file.
  - Exclude self-references. Sort results by `path` (localeCompare). Return `{ path, backlinks }`.
  - Verify: `curl 'http://localhost:4400/api/backlinks?path=memory-bank/progress.md'` returns
    a JSON object with a `backlinks` array; `curl '...?path=../../etc/passwd'` returns 400.
  - References: TR.md §3.3, FRD.md AC-9 | Size: medium | Depends on: Tasks 1, 2

---

## Phase 2 — Frontend Module (backend-independent, can start after Task 3)

- [ ] **Task 4** — Create `src/backlinksManager.ts`
  - New file: `src/backlinksManager.ts`
  - Structural template: `src/outlineManager.ts` (121 lines — read it first).
  - Export `BacklinkEntry` interface and `BacklinksManager` class (TR.md §4).
  - Public API: `constructor(panelEl, onNavigate)`, `update(path): Promise<void>`,
    `clear()`, `show()`, `hide()`.
  - `update()`: **must use the generation-counter guard from TR.md §4** (increment
    `_generation` before the fetch, capture it locally, re-check after `fetch()` resolves
    AND after `.json()` resolves AND in the catch branch — mirror `chatManager.ts`'s
    `submit()` and `dirPicker.ts`'s `fetchNearby()` exactly). Without this guard, rapid
    tab/root switching can let a slow, stale fetch overwrite a newer file's backlinks —
    this exact bug shape has shipped and been fixed twice before in this codebase.
  - `clear()` must also increment `_generation`, so an in-flight fetch from a closed tab
    can never render into a panel that's since been cleared.
  - `render()`: empty-state `<div class="backlinks-empty">` or
    `<ul class="backlinks-list">` of `<li class="backlinks-item">` / `<button class="backlinks-entry">`.
    Button `title` = `entry.path`; click calls `onNavigate(entry.path)`.
  - Zero `src/` imports — standalone leaf module.
  - Verify: `npm run type-check` clean; `wc -l src/backlinksManager.ts` ≤ 150
  - Verify (race condition): open a large file, immediately switch to a different tab
    before backlinks load, then switch back — confirm the panel never briefly shows the
    wrong file's backlinks or a duplicate stale render.
  - References: TR.md §4, FRD.md AC-3 AC-4 AC-5 | Size: medium | No src dependencies

---

## Phase 3 — CSS

- [ ] **Task 5** — Add `#backlinks-panel` styles to `public/style.css`
  - Read `public/style.css` first. Locate the `/* ── Heading Outline ── */` section (≈line 1495).
  - Append a new `/* ── Backlinks Panel ── */` section immediately after the outline block.
  - Rules: `#backlinks-panel`, `#backlinks-panel.hidden { display: none }` (own ID-scoped rule —
    never rely on a generic `.hidden` utility), `.backlinks-header`, `.backlinks-title`,
    `.backlinks-list`, `.backlinks-item`, `.backlinks-entry`, `.backlinks-empty`.
  - All values mirror the corresponding outline rules exactly (TR.md §5). Use only existing
    CSS custom properties (`--bg-panel`, `--border`, `--text-dim`, `--accent`, etc.).
  - Verify: `npm run build` clean (CSS parse error would fail Vite build)
  - References: TR.md §5 | Size: small | No dependencies

---

## Phase 4 — Wiring (app.ts)

- [ ] **Task 6** — Wire `BacklinksManager` into `src/app.ts`
  - Read `src/app.ts` in full first (currently ~550+ lines).
  - Add import: `import { BacklinksManager } from './backlinksManager';`
  - Construct `#backlinks-panel` DOM (panel div + header + content child) and append to
    `sidebarEl` after `outlinePanelEl` — mirror the outline block at lines ~179–196.
  - Instantiate `new BacklinksManager(backlinksContentEl, navigateTo)`.
  - Add toggle button (`id="backlinks-toggle"`, SVG icon) to `toolbarViewClusterEl` after
    `outlineToggleBtn` — mirror lines ~501–513. Use `animateHeightToggle` (already imported).
  - Call `backlinksManager.update(activePath)` wherever `outlineManager.render()` is called
    after a file loads. Fire-and-forget; catch and ignore rejections.
  - Call `backlinksManager.clear()` wherever `outlineManager.clear()` is called.
  - Verify: panel appears in sidebar; toggle button shows/hides it; opening a file triggers fetch.
  - References: TR.md §6, FRD.md AC-1 AC-2 AC-10 AC-11 | Size: medium | Depends on: Tasks 4, 5

---

## Phase 5 — Quality Gate

- [ ] **Task 7** — Lint + type-check + build
  - `cd /home/artsmc/tools/md-reader && npm run lint` — must be clean
  - `cd /home/artsmc/tools/md-reader && npm run type-check` — must be clean
  - `cd /home/artsmc/tools/md-reader && npm run build` — must be clean
  - Confirm: `grep 'import.*from.*src/' src/backlinksManager.ts` → zero results
  - Confirm: `wc -l src/backlinksManager.ts` → ≤ 150
  - References: FRD.md AC-12 | Size: small | Depends on: Task 6

- [ ] **Task 8** — Manual browser verification
  - Ensure dev server is running: `npm run dev`
  - **Test A (backlinks found):** Open a file known to be cross-referenced (e.g.
    `memory-bank/progress.md`). Confirm the backlinks panel lists the expected referencing files.
    Click one entry — confirm it navigates to that file. FRD.md AC-2, AC-3 pass.
  - **Test B (empty state):** Open a file with no inbound links. Confirm panel shows
    "No backlinks found." FRD.md AC-4 passes.
  - **Test C (loading state):** On a large root, observe the "Loading…" placeholder briefly
    before results appear. FRD.md AC-5 passes.
  - **Test D (path traversal):** `curl 'http://localhost:4400/api/backlinks?path=../../etc/passwd'`
    → must return 400. FRD.md AC-9 passes.
  - **Test E (root switch):** Switch to a different root via the dir-picker modal. Open a file.
    Confirm backlinks reflect the new root, not the previous one. FRD.md AC-10 passes.
  - **Test F (regression):** Confirm outline panel, search, tab navigation, and raw/rendered
    toggle all behave normally. FRD.md AC-11, AC-12 pass.
  - References: FRD.md §3, §6 | Size: small | Depends on: Task 7
