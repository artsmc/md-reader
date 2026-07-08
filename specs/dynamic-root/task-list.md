# Task List: Dynamic Root Directory Switcher

**Feature ID:** dynamic-root | **Date:** 2026-07-07

---

## Phase 1 — Backend (server.js)

- [ ] **Task 1** — Add `express.json()` middleware and convert `ROOT_DIR` to `let`.
  - File: `server.js`
  - Change `const ROOT_DIR` to `let ROOT_DIR` (line 5).
  - Add `app.use(express.json())` after `const app = express()`.
  - Size: small | Ref: TR.md §2.1

- [ ] **Task 2** — Implement `GET /api/root` endpoint.
  - File: `server.js`
  - Returns `{ root: ROOT_DIR }`. No auth or validation needed.
  - Add before existing `/api/tree` route.
  - Size: small | Ref: TR.md §2.2

- [ ] **Task 3** — Implement `POST /api/root` endpoint with validation.
  - File: `server.js`
  - Validate body `path` (non-empty string → `path.resolve()` → `fs.statSync` →
    `isDirectory()`). Set `ROOT_DIR` on success.
  - Return 200 `{ root }` or 400 `{ error }` with codes `invalid_path`,
    `not_found`, `not_a_directory`.
  - Dependency: Task 1 (express.json middleware must be in place).
  - Size: small | Ref: TR.md §2.3, §2.4

---

## Phase 2 — State Layer (state.ts)

- [ ] **Task 4** — Add `rootDir` to `AppState` and `PersistedState`; update
  `createDefaultState()`, `loadPersisted()`, and `persist()`.
  - File: `src/state.ts`
  - `AppState.rootDir: string` (default `''`).
  - `PersistedState.rootDir?: string`.
  - Pattern: follow existing `search` field (scalar string, optional in
    persisted shape).
  - Size: small | Ref: TR.md §3.1

---

## Phase 3 — FileManager extension (fileManager.ts)

- [ ] **Task 5** — Add `clearAll()` method to `FileManager`.
  - File: `src/fileManager.ts`
  - Clears `tabContentCache` and `tabScrollPositions` Maps.
  - Size: small | Ref: TR.md §3.6

---

## Phase 4 — HTML structure (index.html)

- [ ] **Task 6** — Replace static `<h1>` with `#root-switcher-btn` and add
  `#root-modal` markup.
  - File: `index.html`
  - Convert `<h1>applications/</h1>` to `<button id="root-switcher-btn">` containing
    `<span id="root-label">applications/</span>`.
  - Add `#root-modal` (overlay) with `#root-modal-inner`, `#root-input`,
    `#root-error`, `#root-cancel`, `#root-confirm` as siblings of `#lightbox`.
  - Dependency: Task 7 (CSS) should land in the same commit for visual
    correctness, but HTML can be committed alone with `hidden` class on modal.
  - Size: small | Ref: TR.md §3.3, §3.4

---

## Phase 5 — Frontend orchestration (app.ts)

- [ ] **Task 7** — Wire modal open/close/cancel interactions and update
  `#root-label` after `loadTree()`.
  - File: `src/app.ts`
  - `requireEl('root-switcher-btn')` click → populate `#root-input` with
    `lastTreeJson.root`, show modal.
  - `#root-cancel` click + Escape key + click-outside → hide modal, clear error.
  - After `loadTree()` resolves, derive `baseName` from `lastTreeJson.root` and
    set `rootLabel.textContent`.
  - Pattern: mirror the `#folder-filter-panel` open/close and `document` click
    listener patterns already in app.ts.
  - Size: medium | Ref: TR.md §3.3, §3.4, §3.7

- [ ] **Task 8** — Implement `resetStateForRootChange()` and the `POST /api/root`
  confirm flow.
  - File: `src/app.ts`
  - On `#root-confirm` click: trim input, `POST /api/root`, handle 200 (call
    `resetStateForRootChange()`, reload tree, hide modal) and 400/network error
    (show `#root-error`).
  - `resetStateForRootChange(newRoot)`: calls `fileManager.clearAll()`, resets all
    state fields, clears DOM chrome (tabs, toolbar, active labels, search input),
    calls `persistState()`.
  - Dependency: Tasks 4, 5, 6, 7.
  - Size: medium | Ref: TR.md §3.4, §3.5

- [ ] **Task 9** — Apply persisted `rootDir` on startup in `init()`.
  - File: `src/app.ts`
  - After `state.loadPersisted()`, if `state.getState().rootDir` is non-empty,
    `POST /api/root { path: rootDir }`. On failure, clear `rootDir` in state
    and proceed with server default.
  - Insert before the existing `loadTree()` call.
  - Dependency: Tasks 3, 4.
  - Size: small | Ref: TR.md §3.2

---

## Phase 6 — Styling

- [ ] **Task 10** — Add CSS for `#root-switcher-btn`, `#root-modal`, `#root-error`.
  - File: `public/style.css`
  - `#root-switcher-btn`: remove default button chrome, inherit `<h1>` sizing,
    add hover underline or subtle highlight to signal interactivity.
  - `#root-modal`: full-viewport overlay (z-index above sidebar), centred inner
    card. Pattern: follow `#lightbox` overlay styles.
  - `#root-error`: red/warning colour, hidden by default via `.hidden`.
  - Size: small | Ref: TR.md §3.4

---

## Notes

- `/job-queue` is not present in `/home/artsmc/tools/md-reader/.gitignore` (only
  `dist/` is listed). If `job-queue/` or `specs/dynamic-root/` should be kept
  out of version control, consider adding the appropriate entry to `.gitignore`.
- Tasks 1-3 can be developed and tested independently of the frontend (use curl).
- Tasks 4-5 are pure TypeScript with no DOM dependency; safe to develop before
  HTML/CSS tasks.
- Tasks 6-10 should be developed together in a single branch to avoid a broken
  intermediate state in the UI.
