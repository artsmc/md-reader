# Task List — Ad-Hoc File Open + Sidebar Restructure

**Feature ID:** adhoc-file-open | **Phase:** md-reader Phase 14

Full design rationale in `specs/phase-14/FRD.md`. API contracts and schema in
`specs/phase-14/TR.md`. Functional requirements and module specs in `specs/phase-14/FRS.md`.

**Verified current-code facts this task list depends on (confirm before editing):**

- `activityDb.js` (68 lines): `'use strict'`, `require('better-sqlite3')`, opens
  `data/activity.sqlite3`, `pragma journal_mode = WAL`, `CREATE TABLE IF NOT EXISTS`, all
  statements prepared at module load, `try/catch`-and-`console.error` on write failures,
  exports plain functions — this is the exact pattern for `adhocDb.js` to mirror.
- `better-sqlite3` is in `package.json` line 20; `@types/better-sqlite3` in `devDependencies`
  line 29. No installation step needed.
- `fileManager.ts` line 40: `path.toLowerCase().endsWith('.md') ? await this.fetchAndCache(path) : null`
  — the only file-type check in the module. `openAdhocFile` must bypass this path entirely.
- `fileManager.ts` `clearAll()` line 110: unconditionally clears all cache entries — must be
  narrowed to skip ad-hoc paths.
- `app.ts` line 610: `if (currentPath && /\.html?$/i.test(currentPath))` — existing HTML
  dispatch. Ad-hoc detection branch must appear BEFORE this line so ad-hoc HTML is not
  routed to `renderHtmlFile()` (which uses `iframe.src = /raw-html?path=...`, not srcdoc).
- `app.ts` `renderTabs()` line 498: `path.slice(path.lastIndexOf('/') + 1)` for tab label.
  The synthetic path format `adhoc:<id>/<filename>` satisfies this without modification.
- `htmlViewer.ts` line 25: `export function render(path, container)` — existing server-path
  iframe. New `renderFromContent` is additive, does not modify `render()`.
- `index.html` lines 17–34: `.sidebar-header` contains `#root-switcher-btn` first child,
  then `.header-actions`. New `#sidebar-hamburger-btn` is inserted BEFORE `#root-switcher-btn`.
  IDs `root-switcher-btn` and `root-label` must NOT be renamed or removed.
- `app.ts` lines 74–75: `rootSwitcherBtnEl = requireEl('root-switcher-btn')` — the hamburger
  "Switch project/root…" action reuses this reference via `rootSwitcherBtnEl.click()`.

---

## Phase 1 — Backend: `adhocDb.js`

**Agent role: backend**

- [ ] **Task 1** — Create `adhocDb.js`.
  - File: `adhocDb.js` (new, at repo root, sibling of `activityDb.js`)
  - Pattern to mirror: `activityDb.js` in its entirety (68 lines) — same module structure,
    same `'use strict'`, same `new Database(...)`, same `pragma journal_mode = WAL`,
    same `pragma synchronous = NORMAL`, same `CREATE TABLE IF NOT EXISTS` in `db.exec()`,
    same prepared-statement declarations at module top, same try/catch-and-log on writes.
  - New DB file: `data/adhoc.sqlite3` (do NOT modify `activity.sqlite3` or add a table to it).
  - Table DDL (verbatim from TR.md §3b):
    ```sql
    CREATE TABLE IF NOT EXISTS adhoc_files (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT    NOT NULL,
      file_type  TEXT    NOT NULL CHECK(file_type IN ('md', 'html')),
      content    TEXT    NOT NULL,
      created_at INTEGER NOT NULL
    );
    ```
  - Exports:
    - `saveAdhocFile(name, fileType, content)` → `{ id: number }` | `null` on error
    - `listAdhocFiles()` → `[{ id, name, fileType, createdAt }]` (no content field)
    - `getAdhocFile(id)` → `{ id, name, fileType, content, createdAt }` | `null`
    - `deleteAdhocFile(id)` → `{ deleted: 1 }` | `{ deleted: 0 }`
  - `saveAdhocFile`: uses `stmtInsert.run(name, fileType, content, Date.now())`;
    return `{ id: info.lastInsertRowid }` on success. Wrap in `try/catch`, log error,
    return `null` on failure.
  - `listAdhocFiles`: uses `stmtList.all()`, maps `file_type` → `fileType` and
    `created_at` → `createdAt` (camelCase convention matching `activityDb.js`'s `getAskHistory`).
  - `getAdhocFile`: uses `stmtGet.get(id)`, returns mapped object or `null` if undefined.
  - `deleteAdhocFile`: uses `stmtDelete.run(id)`, returns `{ deleted: info.changes }`.
  - Size target: ≤ 80 lines.
  - Verify: `node -e "const db = require('./adhocDb'); console.log(db.saveAdhocFile('test.md','md','# hello'))"`
    returns `{ id: 1 }` without error. `db.listAdhocFiles()` returns one entry.
    `db.getAdhocFile(1)` returns full record. `db.deleteAdhocFile(1)` returns `{ deleted: 1 }`.
    Second `deleteAdhocFile(1)` returns `{ deleted: 0 }`. `data/adhoc.sqlite3` is created.

---

## Phase 2 — Backend: `server.js` new routes

**Agent role: backend**

- [ ] **Task 2** — Add four `/api/adhoc*` routes to `server.js`.
  - File: `server.js`
  - Read `server.js` in full before editing — understand where to `require('./adhocDb')` and
    where to insert routes. Follow the existing `logEvent(type, root, data)` call pattern
    seen at lines 84-160 for mutating actions.
  - Add at top of route section: `const { saveAdhocFile, listAdhocFiles, getAdhocFile, deleteAdhocFile } = require('./adhocDb');`
  - Routes to add (API contracts verbatim from TR.md §4):

    **POST /api/adhoc**
    - Parse `req.body` JSON (`express.json()` middleware already present — do not add again).
    - Validate `name` (non-empty string), `fileType` (`'md'` or `'html'`), `content` (string).
    - Check `content.length <= 10_485_760` — return 413 `{ error: 'Content too large (max 10 MB)' }` if not.
    - Call `saveAdhocFile(name, fileType, content)`. If returns `null`, return 500 `{ error: 'Failed to save file' }`.
    - On success: `logEvent('adhoc_open', activeRoot, { name, fileType })` (mirrors `/api/root`'s logEvent call pattern); return 200 `{ id }`.

    **GET /api/adhoc**
    - Call `listAdhocFiles()`. Return 200 with the array (empty array if none). Wrap in try/catch → 500 on error.

    **GET /api/adhoc/:id**
    - Parse `parseInt(req.params.id, 10)`. If `!Number.isFinite(id) || id < 1` → 400 `{ error: 'Invalid id' }`.
    - Call `getAdhocFile(id)`. If `null` → 404 `{ error: 'Not found' }`. Return 200 with full record.

    **DELETE /api/adhoc/:id**
    - Same `id` validation as GET.
    - Call `deleteAdhocFile(id)`. Return 200 `{ deleted: result.deleted }`.
    - Wrap in try/catch → 500 on error.

  - `resolveSafe()` is intentionally NOT called in any of these routes — they access SQLite,
    not the filesystem. Add a comment to that effect at the top of the POST handler:
    `// No resolveSafe() needed — content goes to SQLite, not the filesystem.`
  - Verify:
    - `curl -s -X POST http://localhost:4400/api/adhoc -H 'Content-Type: application/json' -d '{"name":"test.md","fileType":"md","content":"# Hello"}'` → `{"id":1}`
    - `curl -s http://localhost:4400/api/adhoc` → `[{"id":1,"name":"test.md","fileType":"md","createdAt":...}]`
    - `curl -s http://localhost:4400/api/adhoc/1` → full record with content
    - `curl -s -X DELETE http://localhost:4400/api/adhoc/1` → `{"deleted":1}`
    - `curl -s -X DELETE http://localhost:4400/api/adhoc/1` → `{"deleted":0}` (idempotent)
    - `curl -s http://localhost:4400/api/adhoc/999` → 404 `{"error":"Not found"}`
    - `curl -s -X POST http://localhost:4400/api/adhoc -H 'Content-Type: application/json' -d '{"name":"x","fileType":"sh","content":"rm -rf"}'` → 400 `{"error":"Invalid fileType"}`

---

## Phase 3 — Frontend: `src/fileManager.ts` changes

**Agent role: frontend**

- [ ] **Task 3** — Add `openAdhocFile`, `isAdhocPath`, and update `clearAll` in `fileManager.ts`.
  - File: `src/fileManager.ts`
  - Read the current file in full before editing (137 lines). This task makes three surgical
    additions; do not refactor unrelated logic.
  - **Addition 1: `static isAdhocPath(path: string): boolean`**
    ```typescript
    static isAdhocPath(path: string): boolean {
      return path.startsWith('adhoc:');
    }
    ```
    Place after the `FileHandle` interface, before the class body — or as a static method
    on `FileManager`. Implementer's call; consistency with existing code style wins.

  - **Addition 2: `openAdhocFile(path, content, previousScrollTop?)`**
    Synchronous (no `async`, no `await`, no `fetch`). Mirrors `openFile()`'s state-update
    logic exactly:
    1. If `currentPath && currentPath !== path`, save `previousScrollTop` (default 0) to `tabScrollPositions`.
    2. `this.tabContentCache.set(path, content)`.
    3. Build `nextTabs` (deduplicate as `openFile` does).
    4. `stateManager.setState({ openTabs: nextTabs, currentPath: path, currentRaw: content })`.
    No return value needed.

  - **Addition 3: narrow `clearAll()`**
    Replace the current two-line unconditional `.clear()` calls with per-key loops that
    skip entries where `FileManager.isAdhocPath(key)` is true (see FRS §4c for exact code).
    Ad-hoc entries must survive root switches.

  - Verify: `npm run type-check` passes. Read the diff carefully — `clearAll()` touches a
    code path used by every root switch in the app; confirm the loop logic is correct before
    marking done. **Size after changes: ~157 lines** — slightly over guideline but accepted
    (see FRS §4b rationale).

---

## Phase 4 — Frontend: `src/htmlViewer.ts` new export

**Agent role: frontend**

- [ ] **Task 4** — Add `renderFromContent` to `htmlViewer.ts`.
  - File: `src/htmlViewer.ts`
  - Read the current file in full (120 lines). One new export only — do NOT modify any
    existing function.
  - Add after the existing `render()` function:
    ```typescript
    /**
     * Renders `htmlContent` as a sandboxed iframe using `srcdoc` (no server
     * round-trip). Used exclusively for ad-hoc dropped HTML files that are not
     * under the active root and cannot be served via /raw-html?path=.
     *
     * Sandboxing is identical to render(): "allow-same-origin" only, no scripts.
     * Trust-banner + enable-scripts flow is handled by app.ts (see renderAdhocHtmlFile).
     */
    export function renderFromContent(
      htmlContent: string,
      container: HTMLElement
    ): HTMLIFrameElement {
      const iframe = document.createElement('iframe');
      iframe.className = 'html-viewer-frame';
      iframe.sandbox.value = SANDBOXED;
      iframe.srcdoc = htmlContent;
      container.appendChild(iframe);
      return iframe;
    }
    ```
  - Verify: `npm run type-check` passes. `npm run lint` passes. **Size after: ~130 lines** —
    within guideline.
  - Dependency: none (standalone addition).

---

## Phase 5 — Frontend: `src/adhocManager.ts` (new module)

**Agent role: frontend**

- [ ] **Task 5** — Create `src/adhocManager.ts`.
  - File: `src/adhocManager.ts` (new)
  - Pattern to mirror: `paletteManager.ts` and `outlineManager.ts` — standalone leaf
    modules (no imports from other `src/` modules) that accept callbacks from `app.ts`
    rather than importing `app.ts`'s dependencies directly.
  - Target: ≤ 150 lines. If implementation runs long, extract helpers into a second leaf
    module (e.g. `adhocHelpers.ts`) — do not bloat `adhocManager.ts` past the guideline.
  - Full spec in FRS §2. Key implementation points:
    - `ALLOWED_EXTENSIONS = new Set(['.md', '.markdown', '.html', '.htm'])`
    - `MAX_FILE_BYTES = 10 * 1024 * 1024`
    - Constructor: `(dropTargetEl, errorEl, onFileOpen: AdhocFileOpenCallback)`
    - `dragenter` counter pattern for drop-zone activation (FRS §2c).
    - `processFiles(fileList)` runs validation, FileReader, POST, callback (FRS §2d).
    - Show/hide `errorEl` inline — never `window.alert()`. Auto-dismiss after 3000 ms via
      `setTimeout(() => errorEl.classList.add('hidden'), 3000)`.
    - `openFilePicker()` public method — calls `this.fileInput.click()`.
    - `getFileInput()` public method — returns the hidden `<input>` element so `app.ts` can
      append it to `document.body`.
    - Reset `input.value = ''` after each `change` event so the same file can be re-selected.
  - `processFiles` async flow:
    1. Collect `rejected[]` and `oversized[]` for error display.
    2. For each allowed, non-oversized file: `FileReader.readAsText()` — wrap in a Promise
       (standard pattern since FileReader is event-based, not promise-based).
    3. `const res = await fetch('/api/adhoc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: file.name, fileType, content }) })`.
    4. If `res.ok`: `const { id } = await res.json(); onFileOpen(id, file.name, content, fileType)`.
    5. If `!res.ok`: add to error list.
    6. After all files: show combined error if any rejections/oversized/server-errors.
  - Verify: `npm run type-check` passes. `npm run lint` passes.
  - Dependency: Task 4 (imports nothing from src — but app.ts wiring in Task 7 depends on this).

---

## Phase 6 — HTML / CSS

**Agent role: frontend**

- [ ] **Task 6** — Add hamburger button and drop-error element to `index.html`.
  - File: `index.html`
  - Read `index.html` in full first (105 lines). Two surgical additions only.

  **Addition 1 — Hamburger button** (inside `.sidebar-header`, as first child before `#root-switcher-btn`):
  ```html
  <button id="sidebar-hamburger-btn" class="icon-btn hamburger-menu-btn" title="Menu">&#9776;</button>
  ```
  The `&#9776;` entity is the standard hamburger (☰) character. Insert BEFORE the existing
  `<button id="root-switcher-btn" ...>` — do NOT move, rename, or alter that button.

  **Addition 2 — Drop error element** (inside `.sidebar-top`, after `.sidebar-header` div,
  before `<input id="search" ...>`):
  ```html
  <div id="adhoc-drop-error" class="adhoc-drop-error hidden"></div>
  ```

  Verify: `index.html` still renders in browser without console errors. `#sidebar-hamburger-btn`
  visible far-left of header. `#root-switcher-btn` unchanged and functional. `#adhoc-drop-error`
  present in DOM (hidden).

- [ ] **Task 7** — Add CSS rules to `public/style.css`.
  - File: `public/style.css`
  - Read the CSS file; identify where to append new rules (after the existing `.html-trust-banner*`
    rules is a logical place — they are the closest existing precedent for new-feature styles).
  - New rules needed (use `var(--bg)`, `var(--accent)`, `var(--border)`, `var(--text-dim)` etc.
    — do not introduce hard-coded color values):

    | Selector | Description |
    |---|---|
    | `.hamburger-menu-btn` | Same sizing as `.icon-btn`; minimal extra styling (the existing `.icon-btn` class already handles most of it) |
    | `.hamburger-menu-dropdown` | `position: absolute`; `background: var(--bg)`; `border: 1px solid var(--border)`; `border-radius: 4px`; `z-index: 200`; `min-width: 180px`; `box-shadow: 0 4px 12px rgba(0,0,0,.35)` |
    | `.hamburger-menu-dropdown.hidden` | `display: none` |
    | `.hamburger-menu-item` | `display: block; width: 100%; padding: 7px 12px; text-align: left; background: none; border: none; color: inherit; cursor: pointer; font-size: 13px` |
    | `.hamburger-menu-item:hover` | `background: var(--accent)` — consistent with `.dir-suggestion-item:hover` |
    | `#sidebar.adhoc-drop-zone-active` | `outline: 2px dashed var(--accent); outline-offset: -4px` |
    | `.adhoc-drop-error` | `font-size: 12px; color: var(--text-dim); padding: 4px 8px; background: rgba(255,80,80,.08); border-radius: 3px; margin: 4px 8px` |
    | `.adhoc-drop-error.hidden` | `display: none` |
    | `.tab-remove-btn` | `background: none; border: none; cursor: pointer; color: var(--text-dim); padding: 0 2px; font-size: 11px; opacity: .6` |
    | `.tab-remove-btn:hover` | `color: #e06060; opacity: 1` |

  - Verify: visual inspection in browser — hamburger button aligned left of project name; drop-zone
    highlight visible when a file is dragged over sidebar; error message styled correctly when triggered.
  - Dependency: Task 6.

---

## Phase 7 — Frontend: `src/app.ts` wiring

**Agent role: frontend**

This is the highest-risk task: `app.ts` is 1138 lines and touches every other concern.
Read the full file before making any change. Make one logical change at a time and verify
type-check passes between changes.

- [ ] **Task 8** — Wire `AdhocManager`, hamburger menu, `openAdhocTab`, and
  `renderAdhocHtmlFile` into `app.ts`.
  - File: `src/app.ts`
  - Dependencies: Tasks 3, 4, 5, 6, 7.
  - Read the full `app.ts` before editing. Identify these exact locations:
    - Line ~23 (`import * as htmlViewer`) — add `import { AdhocManager } from './adhocManager';`
    - Line ~74 (`rootSwitcherBtnEl`) — locate for reuse in hamburger handler
    - Line ~86 (`const dirPicker = new DirPickerManager(...)`) — AdhocManager instantiation goes after all existing manager instantiations
    - Line ~482 (`function renderTabs()`) — add trash-button logic for ad-hoc tabs
    - Line ~584 (`function renderHtmlFile(path)`) — add `renderAdhocHtmlFile(path, content)` nearby
    - Line ~603 (`async function renderActiveFile()`) — add ad-hoc dispatch branch at top
    - After `state.loadPersisted()` in init — add rehydration loop

  **8a. Import**
  Add `import { AdhocManager, type AdhocFileOpenCallback } from './adhocManager';` with the
  existing imports. (Remove `type AdhocFileOpenCallback` if unused directly — the callback
  type is inlined in the instantiation.)

  **8b. Hamburger button DOM**
  ```typescript
  const hamburgerBtnEl = requireEl<HTMLButtonElement>('sidebar-hamburger-btn');
  const hamburgerDropdown = document.createElement('div');
  hamburgerDropdown.id = 'hamburger-dropdown';
  hamburgerDropdown.className = 'hamburger-menu-dropdown hidden';

  const switchItem = document.createElement('button');
  switchItem.className = 'hamburger-menu-item';
  switchItem.textContent = 'Switch project/root…';
  switchItem.addEventListener('click', () => {
    hamburgerDropdown.classList.add('hidden');
    rootSwitcherBtnEl.click(); // reuse existing handler — no duplication
  });

  const openFileItem = document.createElement('button');
  openFileItem.className = 'hamburger-menu-item';
  openFileItem.textContent = 'Open file…';
  openFileItem.addEventListener('click', () => {
    hamburgerDropdown.classList.add('hidden');
    adhocMgr.openFilePicker();
  });

  hamburgerDropdown.appendChild(switchItem);
  hamburgerDropdown.appendChild(openFileItem);
  document.body.appendChild(hamburgerDropdown);

  hamburgerBtnEl.addEventListener('click', (e) => {
    e.stopPropagation();
    hamburgerDropdown.classList.toggle('hidden');
    // Position below the hamburger button
    const rect = hamburgerBtnEl.getBoundingClientRect();
    hamburgerDropdown.style.top = `${rect.bottom + 4}px`;
    hamburgerDropdown.style.left = `${rect.left}px`;
  });

  document.addEventListener('click', () => {
    hamburgerDropdown.classList.add('hidden');
  });
  ```
  Add `hamburgerDropdown` to the Escape priority chain (between the existing `if (dirPicker.isOpen())` and `if (palette.isOpen())` guards, or after — position based on reading the actual chain).

  **8c. AdhocManager instantiation**
  ```typescript
  const adhocMgr = new AdhocManager(
    sidebarEl,
    requireEl('adhoc-drop-error'),
    (id, filename, content, fileType) => void openAdhocTab(id, filename, content, fileType)
  );
  document.body.appendChild(adhocMgr.getFileInput());
  ```

  **8d. `openAdhocTab` function**
  (Full spec: FRS §6c)
  ```typescript
  async function openAdhocTab(
    id: number,
    filename: string,
    content: string,
    fileType: 'md' | 'html'
  ): Promise<void> {
    const path = `adhoc:${id}/${filename}`;
    fileManager.openAdhocFile(path, content, mainEl.scrollTop);
    const { currentPath } = state.getState();
    if (currentPath) {
      toolbarPathEl.textContent = currentPath;
      toolbarEl.classList.remove('hidden');
    }
    renderTabs();
    persistState();
    await renderActiveFile();
  }
  ```

  **8e. `renderAdhocHtmlFile` function**
  Add near `renderHtmlFile()`. Uses `htmlViewer.renderFromContent()` (Task 4) instead of
  `htmlViewer.render()`. The trust-banner `onEnable` closure recreates the iframe with
  `iframe.srcdoc = content` + `allow-same-origin allow-scripts` directly (because
  `enableScripts()` copies `iframe.src` which is empty for srcdoc iframes — handle inline
  without changing `htmlViewer.enableScripts()`). Full code: FRS §6e.

  **8f. `renderActiveFile()` dispatch**
  Insert at the very top of `renderActiveFile()`, before the existing HTML test at line 610
  (References: FRS §6d):
  ```typescript
  if (currentPath && FileManager.isAdhocPath(currentPath)) {
    if (/\.html?$/i.test(currentPath)) {
      renderAdhocHtmlFile(currentPath, currentRaw ?? '');
    } else {
      if (currentRaw === null) { /* existing "Could not load" block */ return; }
      // ... existing markdown render pipeline
    }
    return;
  }
  // existing /\.html?$/i test follows unchanged
  ```
  The `currentRaw === null` check for ad-hoc markdown: this can only happen if
  `openAdhocFile` was called with empty content or if rehydration failed. Show the same
  "Could not load file" text as the existing path — do not special-case it.

  **8g. Trash button in `renderTabs()`**
  After building `closeBtn` for each tab: if `FileManager.isAdhocPath(path)`, create and
  append a `removeBtn` (class `tab-remove-btn`) whose click handler calls `removeAdhocTab(path)`.
  (Full code: FRS §6f).

  **8h. `removeAdhocTab` function**
  ```typescript
  async function removeAdhocTab(path: string): Promise<void> {
    const id = parseInt(path.slice(6, path.lastIndexOf('/')), 10);
    try {
      await fetch(`/api/adhoc/${id}`, { method: 'DELETE' });
    } catch {
      // network error — proceed with local close anyway; DB row may linger
      console.error('[app] removeAdhocTab: DELETE failed for id', id);
    }
    fileManager.closeTab(path);
    const { currentPath } = state.getState();
    if (currentPath === null) {
      toolbarEl.classList.add('hidden');
      tabbarEl.classList.add('hidden');
      contentEl.style.display = 'none';
      placeholderEl.style.display = 'block';
      outlineManager.clear();
    } else {
      toolbarPathEl.textContent = currentPath;
      void renderActiveFile();
    }
    renderTabs();
    persistState();
  }
  ```

  **8i. Rehydration loop in init**
  After `state.loadPersisted()` and after seeding FileManager's scroll map — before the
  initial `refreshTree()` call. Full code: FRS §6g. After the loop, call `state.persist()`
  to write back any cleaned `openTabs` (after removing 404'd paths).

  - Verify: `npm run type-check` passes. `npm run lint` passes. `npm run build` passes.
  - **Regression check**: read the diff and confirm that:
    1. The ad-hoc dispatch branch in `renderActiveFile()` returns before reaching the
       existing `/\.html?$/i` test.
    2. `renderHtmlFile()` is unchanged.
    3. `openFile()` is unchanged (only `openAdhocFile` is new on `FileManager`).
    4. The tab `renderTabs()` label extraction is unchanged (no modification to the
       `path.slice(path.lastIndexOf('/') + 1)` line).

---

## Phase 8 — Static Quality Gate

**Agent role: verification**

- [ ] **Task 9** — Static gate pass.
  - Run `npm run lint` — must be clean.
  - Run `npm run type-check` — must be clean.
  - Run `npm run build` — must be clean, `dist/` produced without errors.
  - If any of the three fail, fix before proceeding to Task 10. Do not mark Task 10
    started until all three are green.
  - Note: a clean static gate is necessary but NOT sufficient. Task 10 is the real gate.

---

## Phase 9 — Live Interactive Verification

**Agent role: verification**

This is the required final gate. Per `memory-bank/activeContext.md`'s documented history
of features that passed `lint` + `type-check` + `build` but exhibited interactive bugs
during manual verification (repeated across multiple phases), the static gate does not
substitute for browser testing.

- [ ] **Task 10** — Live interactive browser verification pass.
  - Start the dev server: `npm run dev` (or `npm start`).
  - Work through each scenario below in a real browser session. Mark each sub-item as it
    passes. Do NOT mark this task complete until all sub-items pass.

  **Ad-hoc open — drag-and-drop:**
  - [ ] Drag one `.md` file onto sidebar → tab opens with label = filename, content rendered
  - [ ] Drag one `.html` file onto sidebar → sandboxed iframe, trust banner visible, scripts do NOT run
  - [ ] Click "Enable scripts" on the trust banner → banner disappears, iframe re-rendered with allow-scripts
  - [ ] Switch away from the HTML tab and back → trust banner reappears (scripts-enabled state not persisted)
  - [ ] Drag 3 files simultaneously → 3 tabs open, each with correct content
  - [ ] Drag `.pdf` file → inline error appears in sidebar; no tab opens; no `alert()`; error disappears after ~3 s
  - [ ] Drop-zone highlight (dashed outline on sidebar) appears when dragging over sidebar; disappears on drop or drag-away

  **Ad-hoc open — hamburger menu:**
  - [ ] Hamburger button visible far-left of sidebar header; project-name button unchanged and functional
  - [ ] Click hamburger → dropdown shows "Switch project/root…" and "Open file…"
  - [ ] Click "Switch project/root…" → root-switch modal opens (identical to clicking project-name button)
  - [ ] Click outside dropdown → dropdown closes
  - [ ] Press Escape while dropdown open → dropdown closes
  - [ ] Click "Open file…" → OS file picker opens with correct accept filter
  - [ ] Select a `.md` file → tab opens identically to drag-drop

  **Persistence:**
  - [ ] Open 2 ad-hoc files; reload page → both tabs reappear with correct content
  - [ ] Close one ad-hoc tab (×); reload → that tab does NOT reappear (was removed from openTabs)
  - [ ] Open ad-hoc file; click trash icon → tab closes; reload → tab does NOT reappear
  - [ ] After trash-icon removal: `curl http://localhost:4400/api/adhoc/<id>` returns 404

  **Root switch coexistence:**
  - [ ] Open an ad-hoc tab; switch to a different root via the switcher → ad-hoc tab remains in tab bar; tree-based tabs cleared
  - [ ] Click the ad-hoc tab after root switch → content renders correctly

  **Regression — existing features unaffected:**
  - [ ] Open a tree-file (`.md`) tab → renders correctly; close tab → normal behavior
  - [ ] Open a tree-file (`.html`) tab from the file tree → sandboxed iframe via `/raw-html?path=` (NOT srcdoc); trust banner works
  - [ ] Tree filter / search input → functions as before
  - [ ] Quick-open palette (Ctrl+P) → opens and filters correctly
  - [ ] Root-switch modal (via project-name button) → unchanged
  - [ ] Ask-your-docs chat panel → opens, sends question, receives answer
  - [ ] View-mode toggle (Visual / Raw) on a markdown tab → unchanged

  If any sub-item fails: fix and re-verify that sub-item before marking complete.
