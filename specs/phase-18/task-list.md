# Phase 18 — In-Place Editing: Task List

**Date:** 2026-07-08
**Feature:** In-Place Markdown Editing (WYSIWYG + Raw/CodeMirror)
**Spec references:** FRD.md, FRS.md, GS.md, TR.md

---

## Parallelization Note

Tasks are grouped into four independently executable streams after the backend and state foundations (Phases A–B) are complete. Streams C (WYSIWYG), D (Raw/CodeMirror), and E (Toolbar/UI) can be developed in parallel once A and B are done. Phase F (Conflict UI) depends on F-backend (task A2) but is otherwise independent. Phase G (Navigation Guards) depends on editManager existing (C1) but not on the full editor implementations.

```
Phase A (Backend)    → unblocks everything
Phase B (State)      → unblocks C, D, E, G
Phase C (WYSIWYG)    → can parallel with D, E
Phase D (Raw/CM)     → can parallel with C, E
Phase E (Toolbar/UI) → can parallel with C, D
Phase F (Conflict)   → depends on A2 + C4/D-save tasks
Phase G (Guards)     → depends on B + C1
Phase H (Integration & QA) → depends on all prior phases
```

---

## Phase A — Backend: Server Endpoints

### A1 — Extend `GET /api/file` to return `mtimeMs`
**Target file:** `server.js`
**Complexity:** S
**References:** TR.md §1.1, FRS.md FR-011, GS.md Scenario 6.4

- [ ] In the `GET /api/file` handler, after `fs.readFile()` succeeds, call `fs.stat(abs, callback)` to obtain `stat.mtimeMs`
- [ ] Update the `res.json()` call to include `mtimeMs` in the response object
- [ ] Handle `statErr` gracefully: if stat fails, fall back to `Date.now()` (file was just successfully read so stat failure is unexpected — fallback prevents a broken response)
- [ ] Verify with `curl http://127.0.0.1:4400/api/file?path=<any-md-path>` that response now includes `mtimeMs`

### A2 — Add `PUT /api/file` write endpoint
**Target file:** `server.js`
**Complexity:** M
**References:** TR.md §1.2, FRS.md FR-010, GS.md Scenarios 1.4, 3.1–3.5, 6.1–6.3
**Dependencies:** None (can be done before frontend exists; test with `curl`)

- [ ] Add `app.put('/api/file', ...)` handler after the existing `app.get('/api/file', ...)` block
- [ ] Validate `req.body.path` (string, ends in `.md`) — return 400 if not
- [ ] Call `resolveSafe(rel)` — return 400 if null (path traversal rejected)
- [ ] Validate `typeof req.body.content === 'string'` — return 400 if not
- [ ] Call `fs.stat(abs)` — return 404 if file does not exist
- [ ] If `expectedMtimeMs` is provided and does not match `stat.mtimeMs`: read current content and return 409 with `{ error: 'conflict', currentContent, currentMtimeMs }`
- [ ] Call `fs.writeFile(abs, content, 'utf8', callback)` — return 500 on error
- [ ] Call `fs.stat(abs)` again post-write to get new `mtimeMs`
- [ ] Call `logEvent('file_write', ROOT_DIR, { path: rel })`
- [ ] Return 200 `{ path, mtimeMs: newMtimeMs }`
- [ ] Manual test happy path: `curl -X PUT -H 'Content-Type: application/json' -d '{"path":"<test.md>","content":"# test"}' http://127.0.0.1:4400/api/file`
- [ ] Manual test conflict: curl GET, record mtime; touch the file; curl PUT with old mtime → expect 409
- [ ] Manual security test: `curl -X PUT -d '{"path":"../../package.json","content":"x"}' ...` → expect 400

---

## Phase B — State & FileManager Foundation

### B1 — Extend `AppState` with `isEditing` and `dirtyPaths`
**Target file:** `src/state.ts`
**Complexity:** S
**References:** TR.md §5.3, FRS.md FR-009

- [ ] Add `isEditing: boolean` to the `AppState` interface
- [ ] Add `dirtyPaths: Set<string>` to the `AppState` interface
- [ ] Add both fields to `createDefaultState()` with values `false` and `new Set<string>()`
- [ ] Verify `PersistedState` does NOT include these fields
- [ ] Verify `persist()` does NOT serialize these fields
- [ ] Run `npm run type-check` — must pass

### B2 — Add `tabMtimes` map and `getMtime`/`setMtime` to `FileManager`
**Target file:** `src/fileManager.ts`
**Complexity:** S
**References:** TR.md §5.4, FRS.md FR-008

- [ ] Add `private readonly tabMtimes = new Map<string, number>()`
- [ ] In `fetchAndCache()`: update the parsed response type to `{ content: string; mtimeMs: number }` and call `this.tabMtimes.set(path, data.mtimeMs)` when `data.mtimeMs` is a number
- [ ] Add public `getMtime(path: string): number | undefined` accessor
- [ ] Add public `setMtime(path: string, ms: number): void` mutator
- [ ] In `closeTab()`: call `this.tabMtimes.delete(path)` when removing the tab
- [ ] In `clearAll()`: iterate `tabMtimes` and delete non-adhoc entries
- [ ] Run `npm run type-check` — must pass

**Note:** `fetchAndCache()` will only receive `mtimeMs` after A1 is deployed. Until then, the fallback `if (typeof data.mtimeMs === 'number')` guard prevents crashes.

---

## Phase C — Frontend: WYSIWYG Edit Mode (Rendered View)

### C1 — Scaffold `src/editManager.ts`
**Target file:** `src/editManager.ts` (new file)
**Complexity:** S
**References:** TR.md §5.1, FRS.md §2.5
**Dependencies:** B1, B2

- [ ] Create `src/editManager.ts`
- [ ] Define `EditManager` class with constructor accepting `StateManager` and `FileManager`
- [ ] Stub out: `init()`, `enterEditMode()`, `exitEditMode()`, `save()`, `isDirty(path)`, `isEditMode()`, `isEditableTab(path)`
- [ ] `isEditableTab(path)`: return `false` for `adhoc:` prefix and paths ending in `.html`/`.htm`, `true` otherwise
- [ ] Add `private contentEl: HTMLElement` (resolved from `#content` in `init()`)
- [ ] Add to module graph comment in file header
- [ ] Run `npm run type-check` — must pass

### C2 — Implement `enterEditMode` for rendered view (contenteditable + islands)
**Target file:** `src/editManager.ts`
**Complexity:** M
**References:** FRS.md FR-002, FR-004, TR.md §4.1, GS.md Scenarios 1.1, 1.2

- [ ] In `enterEditMode()`: branch on `state.getState().viewMode`
- [ ] For `'rendered'` mode:
  - Set `contentEl.contentEditable = 'true'`
  - Add `.edit-mode` CSS class to `contentEl`
  - Query all `.mermaid-wrap`, `.graphviz-wrap`, `.d2-wrap`, `pre`, `img` inside `contentEl` and set `contentEditable = 'false'` on each
  - Register an `input` event listener on `contentEl` → call `markDirty(currentPath)` (which sets `dirtyPaths.add(path)` + updates state + fires dirty indicator)
  - Update state: `stateManager.setState({ isEditing: true })`
- [ ] Call `viewModeManager.disableToggle()` (see E-related task for `disableToggle` implementation)
- [ ] Manual verify: edit button → `#content` becomes editable; clicking inside `.mermaid-wrap` SVG does NOT place cursor inside it

### C3 — Implement `exitEditMode` for rendered view
**Target file:** `src/editManager.ts`
**Complexity:** S
**References:** FRS.md FR-002, GS.md Scenarios 1.5, 1.6

- [ ] In `exitEditMode({ discard })` for rendered mode:
  - Remove `input` event listener
  - Remove `contentEditable` attribute from `contentEl` and all islands
  - Remove `.edit-mode` class from `contentEl`
  - If `discard`: re-render from `fileManager.getContent(currentPath)` (restore unchanged content)
  - Clear dirty: `dirtyPaths.delete(path)`, update state `{ isEditing: false }`
  - Re-enable view mode toggle: `viewModeManager.enableToggle()`
- [ ] Hide Save/Cancel buttons, show Edit button
- [ ] Update dirty indicator in tab
- [ ] Run `npm run type-check`

### C4 — Implement save for WYSIWYG mode
**Target file:** `src/editManager.ts`
**Complexity:** M
**References:** FRS.md FR-005, TR.md §1.2, GS.md Scenario 1.4
**Dependencies:** A2 deployed (or testable via curl)

- [ ] In `save()` for rendered mode:
  - Call `turndownService.turndown(contentEl.innerHTML)` to get markdown string
  - Get `expectedMtimeMs = fileManager.getMtime(currentPath)`
  - Disable the Save button (prevent double-submit)
  - `fetch('PUT /api/file', { method: 'PUT', body: JSON.stringify({ path, content, expectedMtimeMs }), headers: { 'Content-Type': 'application/json' } })`
  - On 200: update content cache via `fileManager` (call `fetchAndCache` or directly update cache), call `fileManager.setMtime(path, data.mtimeMs)`, call `exitEditMode()` (clean, no discard)
  - On 409: call `handleConflict(data)` (see F1)
  - On other errors: show inline error message, re-enable Save button, remain in edit mode
- [ ] Import `turndownService` from `./domHelpers`
- [ ] Run `npm run type-check`

**Note:** `fileManager.tabContentCache` is currently private. Either expose a `updateContent(path, content)` method on `FileManager`, or update `state.currentRaw` and bust the cache entry via a new accessor. Decide during implementation and document the approach.

### C5 — Dirty indicator wiring
**Target file:** `src/editManager.ts`, `public/style.css`
**Complexity:** S
**References:** FRS.md FR-007, TR.md §7.4, GS.md Scenario 1.3

- [ ] `markDirty(path)`: add path to `state.dirtyPaths`, update state, find the tab DOM element for `path` and add `.is-dirty` class
- [ ] `clearDirty(path)`: remove from `state.dirtyPaths`, remove `.is-dirty` from tab DOM element
- [ ] Add CSS rule `.tab.is-dirty .tab-label::after { content: ' •'; color: var(--accent); }` to `public/style.css`

---

## Phase D — Frontend: Raw-Mode Editor (CodeMirror 6)

### D1 — Install CodeMirror 6 packages
**Target:** `package.json`, `node_modules`
**Complexity:** S
**References:** TR.md §2.1

- [ ] Run: `npm install @codemirror/state @codemirror/view @codemirror/lang-markdown @codemirror/language @codemirror/commands`
- [ ] Verify packages appear in `package.json` dependencies
- [ ] Run `npm run build` — Vite should produce a separate code-split chunk for CodeMirror (will only be visible once the dynamic import exists in D2)
- [ ] Run `npm run type-check` — CodeMirror ships types; should pass with no `@types` install

### D2 — Mount CodeMirror EditorView (lazy-loaded) in raw edit mode
**Target file:** `src/editManager.ts` (or new `src/editorRaw.ts` if line-count warrants a split)
**Complexity:** M
**References:** FRS.md FR-003, TR.md §2.1, GS.md Scenarios 2.1, 2.2

- [ ] In `enterEditMode()` for `'raw'` mode:
  - `await import('@codemirror/state')`, `view`, `lang-markdown`, `language`, `commands` (dynamic imports, cached by module loader after first call)
  - Remove the existing `<pre class="raw-view">` from `#content`
  - Create a wrapper `<div class="cm-editor-wrap">` and insert into `#content`
  - Construct `EditorState.create({ doc: state.currentRaw, extensions: [...] })`
  - Mount `new EditorView({ state: editorState, parent: wrapperDiv })`
  - Store the `EditorView` instance on `this` for later access
  - Update state: `{ isEditing: true }`
- [ ] **If `editManager.ts` exceeds 150 lines at this point:** extract CodeMirror logic into `src/editorRaw.ts` with a callback interface (`onDirty: () => void, onSave: () => Promise<void>`)

### D3 — Apply dark theme to CodeMirror matching CSS custom properties
**Target file:** `src/editManager.ts` or `src/editorRaw.ts`
**Complexity:** M
**References:** TR.md §7.2–7.3, GS.md Scenario 2.1

- [ ] Create a `buildCmTheme()` function using `EditorView.theme({ ... })` as described in TR.md §7.3
- [ ] Map at minimum: `&` (background, color), `.cm-content` (caret), `.cm-gutters`, `.cm-selectionBackground`, `.cm-cursor`
- [ ] Add the theme extension to `EditorState.create({ extensions: [buildCmTheme(), ...] })`
- [ ] Add `syntaxHighlighting(defaultHighlightStyle)` from `@codemirror/language` to extensions (provides token colours; they will inherit from the theme)
- [ ] Add CSS in `public/style.css` for `.cm-editor-wrap` sizing (see TR.md §7.2)
- [ ] Manual verify: CodeMirror in raw edit mode looks dark, accent-coloured cursor, no white flash

### D4 — Wire Ctrl+S keybinding in CodeMirror
**Target file:** `src/editManager.ts` or `src/editorRaw.ts`
**Complexity:** S
**References:** FRS.md FR-003, GS.md Scenario 2.4

- [ ] Add `keymap.of([{ key: 'Ctrl-s', mac: 'Cmd-s', run: () => { this.save(); return true; } }])` to EditorState extensions
- [ ] Use `keymap` from `@codemirror/view`
- [ ] Verify: focus CodeMirror editor, press Ctrl+S → triggers save flow

### D5 — Dirty tracking via CodeMirror updateListener
**Target file:** `src/editManager.ts` or `src/editorRaw.ts`
**Complexity:** S
**References:** FRS.md FR-003, GS.md Scenario 2.3

- [ ] Add `EditorView.updateListener.of((update) => { if (update.docChanged) this.markDirty(currentPath); })` to EditorState extensions
- [ ] Verify: type in CodeMirror → dirty indicator appears

### D6 — Implement `exitEditMode` for raw view
**Target file:** `src/editManager.ts` or `src/editorRaw.ts`
**Complexity:** S
**References:** FRS.md FR-003, GS.md Scenarios 2.5, 2.6

- [ ] In `exitEditMode()` for raw mode:
  - Call `editorView.destroy()` to clean up the CodeMirror instance
  - Clear `this.editorView = null`
  - Remove the `.cm-editor-wrap` div from `#content`
  - Re-create and insert the `<pre class="raw-view">` from the current cache content
  - Update state `{ isEditing: false }`, clear dirty
- [ ] If `discard`: use cached content; if post-save: use the updated content

### D7 — Implement save for raw mode
**Target file:** `src/editManager.ts`
**Complexity:** S (reuses save logic from C4; only content extraction differs)
**References:** FRS.md FR-005, GS.md Scenario 2.5
**Dependencies:** A2, D2

- [ ] In `save()` for raw mode: `const content = this.editorView.state.doc.toString()`
- [ ] Remainder of save flow is identical to C4 (PUT request, 200/409/error handling)
- [ ] Refactor shared save logic into a private `performSave(content: string)` method

---

## Phase E — Toolbar, UI Buttons & Availability Guards

### E1 — Add Edit / Save / Cancel buttons to `index.html`
**Target file:** `index.html`
**Complexity:** S
**References:** FRS.md FR-001, GS.md Scenario 1.1

- [ ] Add `<button id="btn-edit">Edit</button>` to the toolbar (follow existing toolbar markup pattern)
- [ ] Add `<button id="btn-save" hidden>Save</button>` to the toolbar
- [ ] Add `<button id="btn-cancel" hidden>Cancel</button>` to the toolbar
- [ ] Verify buttons appear in the correct toolbar position

### E2 — Style edit-mode buttons
**Target file:** `public/style.css`
**Complexity:** S
**References:** TR.md §7.1

- [ ] Style `#btn-edit`, `#btn-save`, `#btn-cancel` following existing toolbar button patterns
- [ ] Add `#content.edit-mode { outline: 2px solid var(--accent); outline-offset: -2px; border-radius: 4px; }` (visual edit indicator)
- [ ] Add disabled state styles: `button:disabled { opacity: 0.4; cursor: not-allowed; }`

### E3 — Wire toolbar buttons in `src/editManager.ts`
**Target file:** `src/editManager.ts`
**Complexity:** S
**References:** FRS.md FR-001, FRS.md §2.5

- [ ] In `init()`: resolve `#btn-edit`, `#btn-save`, `#btn-cancel` from DOM
- [ ] `#btn-edit` click → `enterEditMode()` (if `isEditableTab(currentPath)`)
- [ ] `#btn-save` click → `save()`
- [ ] `#btn-cancel` click → prompt if dirty → `exitEditMode({ discard: true })`
- [ ] `toggleToolbar(editing: boolean)`: toggle `hidden` on save/cancel vs edit buttons

### E4 — Disable Edit button for ad-hoc and HTML tabs
**Target file:** `src/editManager.ts` or `src/app.ts`
**Complexity:** S
**References:** FRS.md FR-001, GS.md Scenarios 5.1, 5.2

- [ ] On every tab switch (hook into `app.ts`'s tab-change event): call `editManager.isEditableTab(newPath)` and set `btnEdit.disabled` accordingly
- [ ] `isEditableTab(path)` returns `false` for `adhoc:` prefix and `.html`/`.htm` extension
- [ ] Add `title="Editing not available for this file type"` to the button when disabled
- [ ] Verify: switch to an adhoc tab → Edit button greyed and non-clickable

### E5 — Add `disableToggle()` / `enableToggle()` to `ViewModeManager`
**Target file:** `src/viewModes.ts`
**Complexity:** S
**References:** FRS.md FR-002, TR.md §5.5

- [ ] Add `disableToggle()`: sets `disabled` attribute on both mode buttons
- [ ] Add `enableToggle()`: removes `disabled` attribute from both mode buttons
- [ ] Add guard in `setMode()`: `if (this.state.getState().isEditing) return;`
- [ ] Run `npm run type-check`

---

## Phase F — Conflict Detection UI

### F1 — Conflict dialog markup and styling
**Target files:** `index.html`, `public/style.css`
**Complexity:** S
**References:** FRS.md FR-006, TR.md §7.5, GS.md Scenarios 3.1–3.4

- [ ] Add conflict modal markup to `index.html` (initially hidden): overlay + dialog with message text, Overwrite / Reload / Cancel buttons
- [ ] Add CSS for `.conflict-modal-overlay` and `.conflict-modal` following TR.md §7.5 pattern
- [ ] Ensure modal appears above all other content (`z-index: 1000`)

### F2 — Implement `handleConflict()` in `EditManager`
**Target file:** `src/editManager.ts`
**Complexity:** M
**References:** FRS.md FR-006, GS.md Scenarios 3.2, 3.3, 3.4

- [ ] In `handleConflict({ currentContent, currentMtimeMs })`:
  - Show the conflict modal overlay
  - **Overwrite** button:
    - Re-send `PUT /api/file` WITHOUT `expectedMtimeMs`
    - On 200: update cache, update mtime, close modal, exit edit mode
  - **Reload** button:
    - Close modal
    - Exit edit mode (no save, no confirm — user chose to discard)
    - Re-fetch file (bypass cache): call a fresh `fetchAndCache`-equivalent that updates content + mtime
    - Re-render
  - **Cancel** button: close modal, return user to edit mode with edits intact
- [ ] Manual test: trigger 409 (touch file between load and save); verify all three choices work

---

## Phase G — Navigation Guards (Unsaved Changes)

### G1 — Intercept tab close when dirty
**Target file:** `src/app.ts`
**Complexity:** M
**References:** FRS.md FR-007, GS.md Scenario 4.1

- [ ] Find the tab-close click handler in `app.ts` (the `×` button on each tab)
- [ ] Before calling `fileManager.closeTab(path)`: check `editManager.isDirty(path)`
- [ ] If dirty: `if (!confirm('Discard unsaved changes?')) return;`
- [ ] If confirmed: call `editManager.exitEditMode({ discard: true })` before `fileManager.closeTab(path)`

### G2 — Intercept file-navigate when dirty
**Target file:** `src/app.ts`
**Complexity:** M
**References:** FRS.md FR-007, GS.md Scenarios 4.2, 4.3, 4.4

- [ ] Identify all `navigateTo(path)` call sites in `app.ts` (tree click, palette callback, in-doc link click)
- [ ] Extract a shared `guardedNavigateTo(path)` function that:
  - Checks `editManager.isDirty(currentPath)`
  - If dirty: `if (!confirm('Discard unsaved changes?')) return;` then `editManager.exitEditMode({ discard: true })`
  - Then proceeds with normal navigation
- [ ] Replace all direct `navigateTo` calls with `guardedNavigateTo`

### G3 — Intercept root-switch when dirty
**Target file:** `src/app.ts` (where `DirPickerManager` callback is wired)
**Complexity:** S
**References:** FRS.md FR-007, GS.md Scenario 4.5

- [ ] In the root-switch callback (where `POST /api/root` is called and `fileManager.clearAll()` is invoked): check `editManager.isDirty(currentPath)` first
- [ ] If dirty: confirm before proceeding; if cancelled, abort root switch

---

## Phase H — Integration, Wiring & Quality Gate

### H1 — Wire `EditManager` in `app.ts`
**Target file:** `src/app.ts`
**Complexity:** M
**References:** FRS.md §2.6

- [ ] Import `EditManager` from `./editManager`
- [ ] Construct: `const editManager = new EditManager(stateManager, fileManager)`
- [ ] Call `editManager.init()` during app startup (after DOM is ready)
- [ ] Pass `viewModeManager` reference to `editManager` (either in constructor or via a setter) for toggle disable/enable
- [ ] Verify module dependency graph remains acyclic: `editManager → state, fileManager, domHelpers` only; `app → editManager` (no reverse)
- [ ] Run `npm run type-check`

### H2 — Update module graph documentation
**Target file:** `CLAUDE.md`, `src/editManager.ts` header
**Complexity:** S

- [ ] Update the module graph in `CLAUDE.md`'s Architecture section to include `editManager.ts` (and `editorRaw.ts` if split)
- [ ] Add the standard dependency graph comment to the top of `src/editManager.ts`
- [ ] Update `src/state.ts` header to list `editManager.ts` as a dependent module

### H3 — `FileManager`: expose content-cache update method
**Target file:** `src/fileManager.ts`
**Complexity:** S
**References:** C4 implementation note

- [ ] Decide approach from C4 note: add `updateContent(path: string, content: string): void` public method to `FileManager` that sets `tabContentCache.set(path, content)` and `stateManager.setState({ currentRaw: content })` when the path is the current path
- [ ] Update `editManager.ts` save flow to call this instead of touching private internals
- [ ] Run `npm run type-check`

### H4 — Lint + type-check + build (clean quality gate)
**Complexity:** S

- [ ] `npm run lint` — must pass with zero errors
- [ ] `npm run type-check` — must pass with zero errors
- [ ] `npm run build` — must pass; verify CodeMirror appears as a split chunk (not in main bundle)

### H5 — Manual browser validation (full acceptance test)
**Complexity:** M
**References:** TR.md §9.3 Quality Gate

- [ ] **WYSIWYG happy path:** Open a `.md` file with a Mermaid diagram in rendered view. Click Edit. Type a change in a paragraph. Click Save. Reload the file — change persists, diagram is intact.
- [ ] **Raw happy path:** Open a `.md` file in raw view. Click Edit. CodeMirror loads, markdown highlighted. Edit a line. Ctrl+S. Reload — change persists.
- [ ] **Diagram island:** Enter WYSIWYG edit mode. Click inside the Mermaid diagram SVG — cursor should NOT enter. Try to type — nothing should happen inside the SVG.
- [ ] **Dirty indicator:** Enter edit mode, make a change — asterisk/dot appears on tab. Cancel (confirm discard) — asterisk disappears.
- [ ] **Tab-close guard:** Enter edit mode, make a change. Click × on tab — confirm dialog appears. Click Cancel on dialog — tab stays open in edit mode. Click × again, confirm OK — tab closes.
- [ ] **Navigate-away guard:** Enter edit mode, make a change. Click a different file in the tree — confirm dialog appears. Cancel — original file stays. OK — navigates away.
- [ ] **Conflict detection:** Open file in two browser sessions. Edit in both. Save first → 200. Save second → 409. Verify conflict dialog. Test Overwrite: file has session-2 content. Test Reload: editor closes, on-disk content shown.
- [ ] **Ad-hoc tab:** Drag a file into md-reader (Phase 14 ad-hoc). Switch to that tab. Verify Edit button is disabled.
- [ ] **Security (curl):** `curl -X PUT -H 'Content-Type: application/json' -d '{"path":"../../package.json","content":"x"}' http://127.0.0.1:4400/api/file` → expect `400`.

### H6 — Update memory-bank with Phase 18 capability delivery
**Target file:** `memory-bank/progress.md`, `memory-bank/activeContext.md`
**Complexity:** S

- [ ] Record Phase 18 as complete in `memory-bank/progress.md`
- [ ] Describe the capability delivered: "md-reader now supports in-place editing of tree-based .md files in both rendered (WYSIWYG via contenteditable + turndown) and raw (CodeMirror 6, lazy-loaded) view modes, with mtime-based conflict detection and navigation guards"
- [ ] Note the two key architectural decisions: zero new deps for WYSIWYG; CodeMirror 6 for raw mode, lazy-loaded only

---

## Summary Checklist

| Stream | Tasks | Complexity |
|---|---|---|
| A — Backend | A1, A2 | S + M |
| B — State/FileManager | B1, B2 | S + S |
| C — WYSIWYG | C1–C5 | S+M+S+M+S |
| D — Raw/CodeMirror | D1–D7 | S+M+M+S+S+S+S |
| E — Toolbar/UI | E1–E5 | S+S+S+S+S |
| F — Conflict UI | F1–F2 | S+M |
| G — Navigation Guards | G1–G3 | M+M+S |
| H — Integration & QA | H1–H6 | M+S+S+S+M+S |

**Total:** ~30 atomic tasks. Estimated 3–4 parallel sessions to complete.
