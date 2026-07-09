# FRS — Ad-Hoc File Open + Sidebar Restructure (md-reader Phase 14)

## Feature ID: adhoc-file-open | Date: 2026-07-08

---

## 1. Module Inventory

### New modules

| File | Description |
|---|---|
| `src/adhocManager.ts` | New standalone leaf module. Owns drag-and-drop event wiring on `#sidebar`, `FileReader` reads, extension validation, `POST /api/adhoc` save calls, and the hidden file-picker `<input>`. Accepts an `onFileOpen` callback injected by `app.ts`. No imports from other `src/` modules. |
| `adhocDb.js` | New CommonJS backend module (sibling of `activityDb.js`). Opens `data/adhoc.sqlite3`, creates `adhoc_files` table if absent, exposes `saveAdhocFile`, `listAdhocFiles`, `getAdhocFile`, `deleteAdhocFile`. Follows `activityDb.js`'s exact pattern. |

### Modified modules

| File | Change summary |
|---|---|
| `server.js` | Four new routes: `POST /api/adhoc`, `GET /api/adhoc`, `GET /api/adhoc/:id`, `DELETE /api/adhoc/:id`. Requires `./adhocDb`. No existing routes modified. |
| `src/fileManager.ts` | New `openAdhocFile(path, content, previousScrollTop?)` method — synchronous parallel to `openFile()` that bypasses `fetchAndCache`. New `isAdhocPath(path)` static helper. `clearAll()` updated to preserve ad-hoc cache entries. |
| `src/app.ts` | Hamburger button + dropdown DOM construction and wiring. Hidden file-picker element. `openAdhocTab()` orchestration function. Rehydration loop in init. `renderActiveFile()` gains an ad-hoc dispatch branch. `renderHtmlFile()` extended via a parallel `renderAdhocHtmlFile()` that uses `iframe.srcdoc`. Tab bar gains trash-icon button for ad-hoc tabs. |
| `src/htmlViewer.ts` | New exported `renderFromContent(htmlContent, container)` function: creates an `iframe` with `srcdoc = htmlContent` and `sandbox = "allow-same-origin"`. Follows the exact same sandboxing posture as `render()`. |
| `index.html` | New `#sidebar-hamburger-btn` button as first child of `.sidebar-header`. New `#adhoc-drop-error` element above `#tree` (hidden by default). |
| `public/style.css` | Styles for `.hamburger-menu-btn`, `.hamburger-menu-dropdown`, `.hamburger-menu-item`, `.adhoc-drop-zone-active`, `#adhoc-drop-error`, `.tab-remove-btn`, `.adhoc-drop-error`. |

### Unchanged modules

`state.ts`, `rendering.ts`, `viewModes.ts`, `searchManager.ts`, `copyPopover.ts`,
`dirPicker.ts`, `paletteManager.ts`, `outlineManager.ts`, `chatManager.ts`,
`chatHistory.ts`, `domHelpers.ts`, `activityDb.js`, `public/sw.js`.

---

## 2. New Module: `src/adhocManager.ts`

Target: ≤ 150 lines. No imports from other `src/` modules.

### 2a. Constructor signature

```typescript
export type AdhocFileOpenCallback = (
  id: number,
  filename: string,
  content: string,
  fileType: 'md' | 'html'
) => void;

export class AdhocManager {
  constructor(
    dropTargetEl: HTMLElement,    // #sidebar
    errorEl: HTMLElement,         // #adhoc-drop-error
    onFileOpen: AdhocFileOpenCallback
  ) {}
}
```

`app.ts` constructs `AdhocManager` with a callback that calls `openAdhocTab(id, filename, content, fileType)` (see §6).

### 2b. Extension validation

```typescript
const ALLOWED_EXTENSIONS = new Set(['.md', '.markdown', '.html', '.htm']);

function isAllowed(filename: string): boolean {
  const ext = filename.slice(filename.lastIndexOf('.')).toLowerCase();
  return ALLOWED_EXTENSIONS.has(ext);
}

function inferFileType(filename: string): 'md' | 'html' {
  const ext = filename.slice(filename.lastIndexOf('.')).toLowerCase();
  return ext === '.html' || ext === '.htm' ? 'html' : 'md';
}
```

Validation runs on both the drag-drop path and the file-picker path before any FileReader
call. Unsupported extensions show the inline error and skip that file. A mixed drop of
valid + invalid files opens the valid ones and shows one error listing the rejected names.

### 2c. Drag-and-drop event handling

Four events registered on `dropTargetEl`:

| Event | Behavior |
|---|---|
| `dragenter` | Increment internal enter-counter. If counter reaches 1 and `event.dataTransfer.items` contains at least one `kind === 'file'`, add `.adhoc-drop-zone-active` to `dropTargetEl`. |
| `dragleave` | Decrement counter. If reaches 0, remove `.adhoc-drop-zone-active`. |
| `dragover` | `event.preventDefault()` (required to make the element a valid drop target). No visual change beyond what dragenter already set. |
| `drop` | `event.preventDefault()`. Reset counter. Remove `.adhoc-drop-zone-active`. Call `processFiles(event.dataTransfer.files)`. |

The enter/leave counter pattern avoids the false-deactivation bug where `dragleave` fires
when the pointer crosses into a child element.

### 2d. File processing pipeline

```typescript
async processFiles(fileList: FileList): Promise<void>
```

For each file in `fileList`:
1. Check `isAllowed(file.name)`. If not, collect the name in `rejected[]`.
2. Check `file.size <= MAX_FILE_BYTES` (10 MB). If oversized, collect in `oversized[]`.
3. Otherwise, read via `FileReader.readAsText(file)`, awaited as a Promise.
4. POST content to `/api/adhoc` → receive `{ id }`.
5. Call `onFileOpen(id, file.name, content, inferFileType(file.name))`.

After processing all files:
- If `rejected.length > 0`, display error: `"Unsupported file type: <names>. Only .md, .markdown, .html, .htm are supported."` in `errorEl`, auto-dismiss after 3000 ms.
- If `oversized.length > 0`, display error: `"File too large (max 10 MB): <names>."` in `errorEl`, auto-dismiss after 3000 ms.
- If both, show a combined message.

`errorEl` uses inline display, not `window.alert()`. Show by removing `.hidden`, hide by adding `.hidden`.

### 2e. File-picker integration

`AdhocManager` creates (but does not attach to the DOM directly) a hidden
`<input type="file" id="adhoc-file-input" accept=".md,.markdown,.html,.htm" multiple>`.
`app.ts` appends it to `document.body`.

Public method:
```typescript
openFilePicker(): void  // programmatically clicks the hidden input
```

The `change` event on the input routes `event.target.files` through `processFiles()`.
After each use, `input.value = ''` is reset so the same file can be re-picked.

---

## 3. New Module: `adhocDb.js`

Target: ≤ 80 lines. Follows `activityDb.js`'s exact pattern.

### 3a. Initialization

```javascript
'use strict';
const Database = require('better-sqlite3');
const fs       = require('fs');
const path     = require('path');

const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'adhoc.sqlite3'));
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS adhoc_files (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL,
    file_type  TEXT    NOT NULL,
    content    TEXT    NOT NULL,
    created_at INTEGER NOT NULL
  );
`);
```

### 3b. Exported functions

```javascript
saveAdhocFile(name, fileType, content)   // → { id } | null on error
listAdhocFiles()                         // → [{ id, name, fileType, createdAt }]
getAdhocFile(id)                         // → { id, name, fileType, content, createdAt } | null
deleteAdhocFile(id)                      // → { deleted: 1 } | { deleted: 0 }
```

All write operations use `try/catch` with `console.error('[adhocDb] ...')` on failure,
returning `null` rather than throwing — same pattern as `activityDb.js`'s `logEvent`.

---

## 4. Modified Module: `src/fileManager.ts`

### 4a. New method: `openAdhocFile`

```typescript
openAdhocFile(path: string, content: string, previousScrollTop = 0): void
```

Mirrors `openFile()`'s state update logic but is synchronous and bypasses `fetchAndCache`:
1. If `currentPath && currentPath !== path`, save `previousScrollTop` to `tabScrollPositions`.
2. `tabContentCache.set(path, content)`.
3. `const nextTabs = openTabs.includes(path) ? openTabs : [...openTabs, path]`.
4. `stateManager.setState({ openTabs: nextTabs, currentPath: path, currentRaw: content })`.

For ad-hoc HTML tabs, `content` is the raw HTML string; `currentRaw` is set to it. The
rendering branch in `app.ts` reads `currentRaw` directly for `iframe.srcdoc` rather than
letting `renderActiveFile()` treat `null currentRaw` as an error.

### 4b. New static helper: `isAdhocPath`

```typescript
static isAdhocPath(path: string): boolean {
  return path.startsWith('adhoc:');
}
```

Used by `app.ts` and `clearAll()` to identify ad-hoc entries.

### 4c. `clearAll()` modification

Current behavior: clears `tabContentCache` and `tabScrollPositions` entirely.

New behavior: only clear entries whose path does NOT satisfy `FileManager.isAdhocPath()`.
Ad-hoc content is not re-fetchable from the server on the current root-relative API, so
evicting it would leave ad-hoc tabs unrenderable after a root switch.

```typescript
clearAll(): void {
  for (const key of this.tabContentCache.keys()) {
    if (!FileManager.isAdhocPath(key)) this.tabContentCache.delete(key);
  }
  for (const key of this.tabScrollPositions.keys()) {
    if (!FileManager.isAdhocPath(key)) this.tabScrollPositions.delete(key);
  }
}
```

**Size note:** `fileManager.ts` is currently 137 lines. These additions add approximately
18–20 lines, reaching ~157 lines — slightly above the ~150-line guideline. This is
accepted because the additions are cohesive with `FileManager`'s single responsibility
(tab state + content cache) and do not introduce a new cross-module concern. If the module
grows further in a future phase, extract the ad-hoc cache logic into a subclass or helper.

---

## 5. Modified Module: `src/htmlViewer.ts`

### 5a. New export: `renderFromContent`

```typescript
export function renderFromContent(
  htmlContent: string,
  container: HTMLElement
): HTMLIFrameElement
```

Identical sandboxing to `render()` (`sandbox = "allow-same-origin"`, no `allow-scripts`
by default) but uses `iframe.srcdoc = htmlContent` instead of `iframe.src = buildSrc(path)`.
The browser renders the blob locally — no round-trip to the server.

This function is the ONLY new export. `render()`, `enableScripts()`, `buildTrustBanner()`,
`hideTrustBanner()`, `renderForPresentation()`, `buildPresentationNote()` are unchanged.

**htmlViewer.ts currently has 120 lines.** Adding `renderFromContent` (≈ 8 lines) keeps it
under the 150-line guideline.

---

## 6. Modified Module: `src/app.ts`

### 6a. Hamburger button and dropdown

Constructed in the initialization section alongside the existing `dirPicker` / `palette`
instantiations, then inserted into `index.html`'s `.sidebar-header` via `insertBefore`:

```typescript
const hamburgerBtn = requireEl<HTMLButtonElement>('sidebar-hamburger-btn');
const hamburgerDropdown = document.createElement('div');
hamburgerDropdown.id = 'hamburger-dropdown';
hamburgerDropdown.className = 'hamburger-menu-dropdown hidden';
// ... build menu items
document.body.appendChild(hamburgerDropdown);
```

"Switch project/root…" item click handler: `rootSwitcherBtnEl.click()` (reuse existing
click handler by simulating a click on the existing button — no code duplication).

"Open file…" item click handler: `adhocMgr.openFilePicker()`.

Dropdown closes on any `document` click that is not inside the dropdown or the hamburger
button (same pattern used by `DirPickerManager` for `#root-dir-dropdown`).

Escape closes the dropdown as part of `app.ts`'s centralized Escape priority chain (same
as `dirPicker.isOpen()` / `palette.isOpen()` pattern).

### 6b. `AdhocManager` instantiation

```typescript
const adhocMgr = new AdhocManager(
  sidebarEl,
  requireEl('adhoc-drop-error'),
  (id, filename, content, fileType) => openAdhocTab(id, filename, content, fileType)
);
document.body.appendChild(adhocMgr.getFileInput()); // hidden <input>
```

### 6c. `openAdhocTab` orchestration function

```typescript
async function openAdhocTab(
  id: number,
  filename: string,
  content: string,
  fileType: 'md' | 'html'
): Promise<void>
```

1. Build synthetic path: `` `adhoc:${id}/${filename}` ``.
2. Call `fileManager.openAdhocFile(path, content, mainEl.scrollTop)`.
3. Update `toolbarPathEl.textContent`, show `toolbarEl`.
4. `renderTabs()`.
5. `persistState()`.
6. `await renderActiveFile()`.

### 6d. `renderActiveFile()` dispatch change

Insert a new branch at the top of `renderActiveFile()`, before the existing
`/\.html?$/i.test(currentPath)` check:

```typescript
if (currentPath && FileManager.isAdhocPath(currentPath)) {
  if (/\.html?$/i.test(currentPath)) {
    renderAdhocHtmlFile(currentPath, currentRaw ?? '');
  } else {
    // currentRaw is the markdown content — falls through to existing pipeline
    if (currentRaw === null) { /* show "Could not load" */ return; }
    const rendered = renderingEngine.render(currentRaw, viewMode);
    contentEl.replaceChildren(rendered);
    updateOutline();
    await renderingEngine.runMermaid(rendered);
    // ... same as existing markdown path
  }
  return;
}
```

### 6e. `renderAdhocHtmlFile(path, content)`

```typescript
function renderAdhocHtmlFile(path: string, content: string): void {
  contentEl.replaceChildren();
  outlineManager.clear();

  let iframe = htmlViewer.renderFromContent(content, contentEl);
  const banner = htmlViewer.buildTrustBanner(() => {
    // enableScripts() uses iframe.src for replacement — doesn't apply here.
    // Build replacement manually with srcdoc + allow-scripts.
    const replacement = document.createElement('iframe');
    replacement.className = iframe.className;
    replacement.sandbox.value = 'allow-same-origin allow-scripts';
    replacement.srcdoc = content;
    iframe.replaceWith(replacement);
    iframe = replacement;
    htmlViewer.hideTrustBanner(banner);
  });
  banner.addEventListener('click', (e) => e.stopPropagation());
  contentEl.insertBefore(banner, iframe);
}
```

Note: the existing `enableScripts()` in `htmlViewer.ts` copies `iframe.src`, which is
empty for srcdoc iframes. The inline closure above handles the srcdoc case directly,
keeping the existing `htmlViewer.enableScripts()` unchanged and unambiguous in its
server-path role.

### 6f. Tab bar: trash icon for ad-hoc tabs

In `renderTabs()`, after building the `closeBtn`, add a `removeBtn` only when the path is
an ad-hoc path:

```typescript
if (FileManager.isAdhocPath(path)) {
  const removeBtn = document.createElement('button');
  removeBtn.className = 'tab-remove-btn';
  removeBtn.title = 'Remove file from storage';
  removeBtn.textContent = '🗑';
  removeBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    await removeAdhocTab(path);
  });
  tab.appendChild(removeBtn);
}
```

`removeAdhocTab(path)`:
1. Extract ID: `parseInt(path.slice(6, path.lastIndexOf('/')))`.
2. `DELETE /api/adhoc/:id`.
3. `fileManager.closeTab(path)` (closes tab in state and cache).
4. `renderTabs()`, `persistState()`.

### 6g. Rehydration on startup

After `state.loadPersisted()` and before the first tree fetch, scan `openTabs` for ad-hoc
paths. Fetch each in parallel:

```typescript
const adhocTabs = state.getState().openTabs.filter(FileManager.isAdhocPath);
if (adhocTabs.length > 0) {
  const results = await Promise.allSettled(
    adhocTabs.map(async (path) => {
      const id = parseInt(path.slice(6, path.lastIndexOf('/')));
      const res = await fetch(`/api/adhoc/${id}`);
      if (!res.ok) return { path, ok: false as const };
      const data = await res.json() as { content: string; fileType: string };
      return { path, ok: true as const, content: data.content, fileType: data.fileType };
    })
  );

  const validPaths = new Set<string>();
  for (const r of results) {
    if (r.status === 'fulfilled' && r.value.ok) {
      fileManager.openAdhocFile(r.value.path, r.value.content);
      validPaths.add(r.value.path);
    }
  }

  // Remove 404'd paths from openTabs
  const cleaned = state.getState().openTabs.filter(
    (p) => !FileManager.isAdhocPath(p) || validPaths.has(p)
  );
  state.setState({ openTabs: cleaned });
}
```

After rehydration, continue normal startup (tree fetch, render current file, etc.).

---

## 7. Modified: `index.html`

Two additions inside `<div class="sidebar-header">`:

1. `<button id="sidebar-hamburger-btn" class="icon-btn hamburger-menu-btn" title="Menu">☰</button>` — inserted as the **first** child of `.sidebar-header`, before the existing `#root-switcher-btn`.

2. After `.sidebar-header` and before `#tree` (inside `.sidebar-top`):
   `<div id="adhoc-drop-error" class="adhoc-drop-error hidden"></div>`

No existing elements are moved, renamed, or removed.

---

## 8. Modified: `public/style.css`

New rules to add (following `.dir-suggestion-group` / `.view-toggle` naming conventions):

| Selector | Purpose |
|---|---|
| `.hamburger-menu-btn` | Icon button sizing, matching `.icon-btn` baseline |
| `.hamburger-menu-dropdown` | Absolute positioned dropdown card; `z-index` above sidebar content |
| `.hamburger-menu-item` | Full-width button row; hover state consistent with existing dropdown items in `dirPicker`'s suggestion list |
| `#sidebar.adhoc-drop-zone-active` | Subtle highlight border/overlay showing the sidebar is an active drop target |
| `.adhoc-drop-error` | Inline error banner above `#tree`; `var(--text-dim)` warning-colored text; 3-second auto-dismiss via JS (no CSS animation required) |
| `.tab-remove-btn` | Trash icon button on ad-hoc tabs; smaller than `.tab-close`; muted red on hover |

---

## 9. Workflow Descriptions

### 9a. Drag-and-drop open

1. User drags files from OS onto `#sidebar`.
2. `dragenter` → counter=1 → `.adhoc-drop-zone-active` applied.
3. `dragover` → `preventDefault()` (allows drop).
4. `drop` → `preventDefault()` → counter reset → class removed → `processFiles(dataTransfer.files)`.
5. For each allowed file: `FileReader.readAsText()` → `POST /api/adhoc` → server saves row, returns `{id}`.
6. `onFileOpen(id, name, content, fileType)` → `app.ts`'s `openAdhocTab()`.
7. `openAdhocTab()` builds synthetic path, calls `fileManager.openAdhocFile()`, calls `renderTabs()`, calls `renderActiveFile()`.
8. User sees tab in tab bar; content rendered.

### 9b. Hamburger "Open file…" path

1. User clicks `#sidebar-hamburger-btn` → dropdown appears.
2. User clicks "Open file…" → `adhocMgr.openFilePicker()` → `adhocFileInput.click()`.
3. OS file picker opens; user selects one or more files.
4. `change` event → `processFiles(input.files)` → same pipeline as §9a from step 5 onward.
5. `input.value = ''` reset after processing.

### 9c. Reload rehydration

1. Page loads → `state.loadPersisted()` → `openTabs` contains ad-hoc synthetic paths from last session.
2. `app.ts` init scans `openTabs` → finds ad-hoc paths → parallel `GET /api/adhoc/:id` for each.
3. 200 responses: `fileManager.openAdhocFile(path, content)` populates cache.
4. 404 responses: path removed from `openTabs`; `state.persist()` called to update localStorage.
5. Normal render proceeds; ad-hoc tabs appear in tab bar alongside tree-based tabs.

### 9d. Explicit remove

1. User clicks trash icon on ad-hoc tab → `removeAdhocTab(path)` called.
2. `DELETE /api/adhoc/:id` → server deletes row, returns `{ deleted: 1 }`.
3. `fileManager.closeTab(path)` → tab removed from `openTabs`; content purged from cache.
4. If removed tab was active, fallback to neighboring tab (existing `closeTab` logic).
5. `renderTabs()` + `persistState()`.
6. On next reload, rehydration finds no row for that ID → tab does not reappear.
