# Phase 18 — In-Place Editing: Functional Requirement Specification

**Date:** 2026-07-08
**References:** FRD.md (business requirements), TR.md (technical implementation)

---

## 1. Numbered Functional Requirements

### FR-001 — Edit Mode Toggle Button

**Description:** A toolbar button (or button group) enables the user to enter and exit edit mode for the currently active tab.

**Behaviour:**
- The button is labelled **Edit** in read mode and transitions to **Save / Cancel** in edit mode (or an equivalent two-button group).
- The button is **disabled** when:
  - No file is currently open.
  - The current tab is an ad-hoc path (`adhoc:` prefix).
  - The current tab is an HTML file (`.html` / `.htm` extension).
- The button's enabled/disabled state updates whenever the active tab changes.
- Keyboard shortcut: no global shortcut for entering edit mode (to avoid accidental entry); Ctrl+S / Cmd+S only triggers Save _while already in edit mode_.

**Affected files:** `index.html` (button markup), `public/style.css` (styling), `src/app.ts` (wiring), `src/editManager.ts` (logic).

---

### FR-002 — WYSIWYG Edit Mode (Rendered View)

**Description:** When the user enters edit mode while `viewMode === 'rendered'`, the `#content` element becomes a live, editable rich-text surface.

**Behaviour:**
- `#content.contentEditable` is set to `"true"`.
- The `#content` element receives a CSS class (e.g. `.edit-mode`) to signal visual edit state to styles.
- All **diagram wrapper islands** (`.mermaid-wrap`, `.graphviz-wrap`, `.d2-wrap`) receive `contentEditable="false"` on the wrapper `div` itself, making them atomic non-editable regions within the parent.
- All **fenced code blocks** (`<pre>` elements inside `#content`) receive `contentEditable="false"`.
- All `<img>` elements inside `#content` receive `contentEditable="false"`.
- The cursor is placed at the start of `#content` on enter (or at the last known cursor position if the implementation tracks it).
- The view-mode toggle buttons (Raw / Rendered) are **disabled** while in edit mode — the user cannot switch view modes with unsaved edits.

**DOM mutation contract:** Only prose nodes (paragraphs, headings, lists, blockquotes, inline text) should be freely editable. The contenteditable architecture isolates all structured/opaque nodes as islands. This preserves the DOM structure that `turndownService`'s custom rules depend on for round-trip fidelity.

**Affected files:** `src/editManager.ts` (enter/exit edit logic), `src/viewModes.ts` (mode-switch guard), `public/style.css` (edit mode visual treatment).

---

### FR-003 — Raw-Mode Editor (CodeMirror 6)

**Description:** When the user enters edit mode while `viewMode === 'raw'`, the read-only `<pre class="raw-view">` element is replaced by a CodeMirror 6 editor instance.

**Behaviour:**
- On edit mode entry: the read-only `<pre>` is removed from `#content`; a CodeMirror `EditorView` is mounted into `#content` (or a wrapper div within it) pre-populated with the current file's markdown source (`state.currentRaw`).
- The editor is **lazily loaded**: CodeMirror packages are `await import()`-ed only at the moment the user first enters raw-mode edit — never on app startup, never for rendered-mode edits.
- The editor uses `@codemirror/lang-markdown` for syntax highlighting.
- The editor is themed using a custom `EditorView.theme()` extension that maps CodeMirror's token colours to the app's existing CSS custom properties (`--bg`, `--bg-panel`, `--accent`, `--text-dim`, `--border`, `--text`). No pre-built CodeMirror theme package is imported.
- Ctrl+S / Cmd+S inside the editor fires the Save action.
- On edit mode exit (cancel or post-save): the `EditorView` is destroyed and the read-only `<pre>` is restored from the current cache content.

**Dirty tracking:** Any keystroke or change in the editor marks the file as dirty (via CodeMirror's `updateListener` extension detecting `update.docChanged`).

**Affected files:** `src/editManager.ts` (editor lifecycle), `src/editorRaw.ts` (CodeMirror init/destroy — split if editManager.ts exceeds 150 lines), `public/style.css` (editor container sizing).

---

### FR-004 — Diagram Island Non-Editability

**Description:** Rendered diagram nodes inside a WYSIWYG-editable `#content` must be atomic, non-editable islands that the user cannot type inside.

**Behaviour:**
- The following elements receive `contentEditable="false"` when edit mode is entered for rendered view:
  - `.mermaid-wrap` (outer wrapper `div`)
  - `.graphviz-wrap` (outer wrapper `div`)
  - `.d2-wrap` (outer wrapper `div`)
  - Any `<pre>` element (fenced code blocks)
  - Any `<img>` element
- The user CAN click to select the entire island as an atomic unit, and CAN delete it by selecting it and pressing Backspace/Delete.
- The user CANNOT place the text cursor inside the island or modify its content.
- When the user deletes a diagram island, the `turndownService` custom rules will no longer find the island wrapper — the diagram source is thus removed from the saved markdown. This is correct and expected behaviour; the user explicitly deleted the diagram.

**Implementation note:** `contentEditable="false"` on a child within a `contentEditable="true"` parent is standard browser behaviour (supported in all modern browsers). No polyfill or workaround is required.

**Affected files:** `src/editManager.ts`.

---

### FR-005 — Save Action

**Description:** The Save button (and Ctrl+S in raw mode) persists the current edited content to disk and updates the in-memory cache.

**Behaviour — Rendered View (WYSIWYG) save flow:**
1. Call `turndownService.turndown(contentEl.innerHTML)` to convert the edited DOM to markdown.
2. Send `PUT /api/file` with `{ path, content: markdownString, expectedMtimeMs }`.
3. On `200 OK`: update `FileManager`'s content cache for the current path, update the stored `mtimeMs` for the current path, clear the dirty flag, exit edit mode.
4. On `409 Conflict`: invoke the conflict resolution flow (FR-006).
5. On other errors (network, 400, 500): show an inline error message; remain in edit mode so the user can retry or copy their content.

**Behaviour — Raw View (CodeMirror) save flow:**
1. Read the current editor document string from the `EditorView` state (`view.state.doc.toString()`).
2. Send `PUT /api/file` with `{ path, content: editorString, expectedMtimeMs }`.
3. On `200 OK`: update content cache, update stored `mtimeMs`, clear dirty flag, exit edit mode. Re-render the `<pre>` from the updated cache.
4. On `409 Conflict`: invoke conflict resolution flow (FR-006).
5. On other errors: show inline error; remain in edit mode.

**Race condition guard:** The Save button is disabled (spinner) while the PUT request is in flight to prevent double-submits.

**Affected files:** `src/editManager.ts`, `src/fileManager.ts` (mtime storage), `server.js` (PUT endpoint).

---

### FR-006 — Conflict Detection and Resolution

**Description:** When the server detects that the file's on-disk `mtimeMs` has changed since the client last loaded it, the save is rejected with `409 Conflict` and the user is given a choice.

**Conflict dialog options (v1):**
- **Overwrite** — discard the on-disk version; force-write the user's edits. Sends a follow-up `PUT /api/file` request _without_ `expectedMtimeMs` (unconditional write). On success, updates cache and mtime, clears dirty, exits edit mode.
- **Reload** — discard the user's edits; re-fetch the current on-disk content. Exits edit mode, fetches the file fresh (bypassing cache), re-renders.
- **Cancel** — dismiss the dialog; return the user to edit mode with their edits intact so they can manually reconcile.

**Rationale for this design:** This repo's own memory-bank documents multiple real incidents of concurrent Claude Code sessions editing this exact repo's files and producing lost-write collisions. The conflict check is not a theoretical nicety — it is a response to lived history.

**Affected files:** `src/editManager.ts` (conflict dialog), `server.js` (409 response), `public/style.css` (dialog styling).

---

### FR-007 — Unsaved Changes Warning (Navigation Guards)

**Description:** Any navigation action that would abandon unsaved edits must prompt the user for confirmation before proceeding.

**Guarded actions:**
1. **Tab close** (clicking the × on the active tab): intercept `FileManager.closeTab()` when `dirtyPaths` contains the current path. Show a `confirm()` dialog. If confirmed, exit edit mode then close. If cancelled, do nothing.
2. **File navigate** (tree click, palette jump, in-document link click): intercept the `navigateTo` call in `app.ts` when the current path is dirty. Same confirm/cancel flow.
3. **Root switch** (changing the root directory): same guard — a root switch implicitly navigates away from all current files.
4. **View mode switch**: blocked entirely while in edit mode (the mode toggle buttons are disabled per FR-002). No confirmation needed because the user cannot switch modes without first clicking Cancel or Save.

**Affected files:** `src/app.ts` (navigation interception), `src/editManager.ts` (dirty check helper).

---

### FR-008 — mtime Tracking in FileManager

**Description:** `FileManager` must track the `mtimeMs` of each loaded file to support the conflict check at save time.

**Behaviour:**
- `GET /api/file` response is extended to include `mtimeMs: number` (see TR.md FR-011 / API contract).
- `FileManager.fetchAndCache()` stores the returned `mtimeMs` in a parallel `Map<string, number>` (`tabMtimes`).
- `FileManager` exposes `getMtime(path): number | undefined` and `setMtime(path, ms)` for use by `editManager.ts`.
- When `FileManager.closeTab(path)` removes a tab, it also removes the entry from `tabMtimes`.
- When `FileManager.clearAll()` clears the cache (on root switch), it also clears `tabMtimes` for non-adhoc entries.

**Affected files:** `src/fileManager.ts`.

---

### FR-009 — AppState Extension (Edit Mode & Dirty Tracking)

**Description:** `AppState` in `state.ts` must be extended with two new fields to support edit mode lifecycle.

**New fields:**

| Field | Type | Default | Persisted? | Description |
|---|---|---|---|---|
| `isEditing` | `boolean` | `false` | No | Whether the current tab is in edit mode |
| `dirtyPaths` | `Set<string>` | `new Set()` | No | Paths with unsaved edits |

**Rationale for non-persistence:** Edit mode state is intentionally transient — a page reload should always start in read-only mode. Dirty state is in-memory only; the user should never reload mid-edit expecting to find edits preserved (there is no autosave and no draft storage).

**Affected files:** `src/state.ts`.

---

### FR-010 — Server Write Endpoint (`PUT /api/file`)

**Description:** A new Express route in `server.js` that safely writes content to a file within `ROOT_DIR`.

**Full behaviour specification:**
1. Parse `req.body`: extract `path` (string), `content` (string), `expectedMtimeMs` (number | undefined).
2. Validate: `path` must be a non-empty string ending in `.md`. Reject `400` if not.
3. Call `resolveSafe(path)`. If `null`, reject `400`. This is the mandatory path-traversal guard.
4. Call `fs.stat(abs)` to get current `mtimeMs`:
   - If the file does not exist: reject `404` (this endpoint updates existing files only; creation is out of scope).
   - If `expectedMtimeMs` is provided AND `stat.mtimeMs !== expectedMtimeMs`: read current file content, return `409 { error: 'conflict', currentContent: string, currentMtimeMs: number }`.
5. Call `fs.writeFile(abs, content, 'utf8')`.
6. Call `fs.stat(abs)` again to get the new `mtimeMs` after write.
7. Log the event via `logEvent('file_write', ROOT_DIR, { path })`.
8. Return `200 { path, mtimeMs: newMtimeMs }`.

**Error responses:**

| Status | Condition |
|---|---|
| `400` | Path missing, not a string, doesn't end with `.md`, or fails `resolveSafe` |
| `404` | File does not exist at the resolved path |
| `409` | `expectedMtimeMs` provided and doesn't match current on-disk mtime |
| `500` | `fs.writeFile` or post-write `fs.stat` failed |

**Affected files:** `server.js`.

---

### FR-011 — Server File Read Extension (mtimeMs in Response)

**Description:** The existing `GET /api/file` handler must be extended to include the file's `mtimeMs` in its response.

**Current response shape:** `{ path: string, content: string }`

**New response shape:** `{ path: string, content: string, mtimeMs: number }`

**Implementation:** After `fs.readFile()` succeeds, call `fs.stat(abs)` to obtain `stat.mtimeMs` and include it in the JSON response. (Alternatively, use `fs.readFile` + `fs.stat` in parallel, but the simpler sequential approach is fine for a local tool with no concurrency requirements.)

**Affected files:** `server.js`.

---

## 2. Component Breakdown

### 2.1 `server.js` Changes

| Change | Requirement |
|---|---|
| Extend `GET /api/file` response with `mtimeMs` | FR-011 |
| Add `PUT /api/file` endpoint | FR-010 |

No changes to any other server routes.

### 2.2 `src/state.ts` Changes

| Change | Requirement |
|---|---|
| Add `isEditing: boolean` to `AppState` interface | FR-009 |
| Add `dirtyPaths: Set<string>` to `AppState` interface | FR-009 |
| Add both fields to `createDefaultState()` | FR-009 |
| Exclude both fields from `PersistedState` and `persist()` | FR-009 |

### 2.3 `src/fileManager.ts` Changes

| Change | Requirement |
|---|---|
| Add `private tabMtimes = new Map<string, number>()` | FR-008 |
| In `fetchAndCache()`: store `mtimeMs` from response | FR-008 |
| Add `getMtime(path)` public accessor | FR-008 |
| Add `setMtime(path, ms)` public mutator | FR-008 |
| In `closeTab()`: delete from `tabMtimes` | FR-008 |
| In `clearAll()`: clear non-adhoc entries in `tabMtimes` | FR-008 |

### 2.4 `src/viewModes.ts` Changes

| Change | Requirement |
|---|---|
| In `setMode()`: early-return no-op when `state.isEditing === true` | FR-002 |
| Expose `disableToggle()` / `enableToggle()` helpers for edit mode to call | FR-002 |

### 2.5 New `src/editManager.ts`

Owns the entire edit mode lifecycle. If this file exceeds ~150 lines, the CodeMirror raw-editor logic is split into a peer module `src/editorRaw.ts`.

| Responsibility | Requirement |
|---|---|
| `enterEditMode(path, viewMode)` | FR-002, FR-003 |
| `exitEditMode(discard?)` | FR-002, FR-003 |
| `markIslandsNonEditable(contentEl)` | FR-004 |
| `save(path, viewMode)` | FR-005 |
| `handleConflict(response)` — shows conflict dialog | FR-006 |
| `isDirty(path)` | FR-007 |
| Integration with `StateManager` (`isEditing`, `dirtyPaths`) | FR-009 |

**Dependency graph position:**
```
editManager.ts → state, fileManager, domHelpers
editorRaw.ts   → (no src imports; receives editManager callbacks as args)
app.ts         → editManager (+ all existing deps)
```

### 2.6 `src/app.ts` Changes

| Change | Requirement |
|---|---|
| Instantiate and init `EditManager` | FR-001 |
| Wrap `navigateTo` to check dirty state before navigation | FR-007 |
| Wire tree-click, palette-jump, and in-doc link handlers to the dirty guard | FR-007 |
| Wire root-switch (`DirPickerManager`) to the dirty guard | FR-007 |

### 2.7 `index.html` Changes

| Change | Requirement |
|---|---|
| Add Edit button to toolbar (initially Read-only) | FR-001 |
| Add Save and Cancel buttons (initially hidden) | FR-001, FR-005 |
| Add conflict modal markup (initially hidden) | FR-006 |

### 2.8 `public/style.css` Changes

| Change | Requirement |
|---|---|
| `.edit-mode` class on `#content` — visual edit indicator (e.g. inset border) | FR-002 |
| Edit/Save/Cancel button states (active, disabled) | FR-001 |
| Dirty indicator (asterisk or dot on toolbar) | FR-007 |
| CodeMirror editor container sizing (`height: 100%`, `overflow: auto`) | FR-003 |
| Conflict modal overlay and dialog | FR-006 |

---

## 3. User Workflow Diagrams

### 3.1 WYSIWYG Edit & Save (Happy Path)

```
User reads file (rendered view)
  → clicks Edit
    → #content becomes contenteditable
    → island nodes get contenteditable="false"
    → Save/Cancel appear, Edit hidden
  → user types/edits
    → dirty flag set, tab indicator shows *
  → clicks Save
    → turndownService.turndown(innerHTML) → markdown string
    → PUT /api/file {path, content, expectedMtimeMs}
      → 200 OK
        → cache updated, mtime updated
        → dirty cleared, edit mode exited
        → view re-renders from updated cache
```

### 3.2 Raw Edit & Save (Happy Path)

```
User reads file (raw view)
  → clicks Edit
    → CodeMirror packages lazy-loaded (first time only)
    → <pre> replaced by EditorView in #content
    → Save/Cancel appear
  → user edits
    → dirty flag set via updateListener
  → Ctrl+S or clicks Save
    → view.state.doc.toString() → string
    → PUT /api/file {path, content, expectedMtimeMs}
      → 200 OK
        → cache updated, mtime updated, EditorView destroyed, <pre> restored
```

### 3.3 Conflict Path

```
  → PUT /api/file → 409 Conflict {currentContent, currentMtimeMs}
    → conflict dialog shown
      → Overwrite: PUT /api/file (no expectedMtimeMs) → 200 → exit edit
      → Reload:    exit edit, fetch fresh, re-render
      → Cancel:    remain in edit mode with user's edits intact
```

### 3.4 Navigation-Away Guard

```
User in edit mode (dirty)
  → clicks another file in tree
    → confirm("Discard unsaved changes?")
      → OK: exit edit (discard), navigate
      → Cancel: stay on current file in edit mode
```
