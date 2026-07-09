# Phase 18 — In-Place Editing: Technical Requirements

**Date:** 2026-07-08
**References:** FRD.md, FRS.md (functional spec), GS.md (behaviour scenarios)

---

## 1. API Contracts

### 1.1 Extended: `GET /api/file`

**Current response shape:**
```json
{ "path": "specs/phase-18/FRD.md", "content": "# Phase 18..." }
```

**New response shape:**
```json
{ "path": "specs/phase-18/FRD.md", "content": "# Phase 18...", "mtimeMs": 1752012345678 }
```

**Implementation change in `server.js`:**
```js
// After fs.readFile() succeeds, stat the file to get mtimeMs:
fs.readFile(abs, 'utf8', (err, content) => {
  if (err) return res.status(404).json({ error: 'not found' });
  fs.stat(abs, (statErr, stat) => {
    const mtimeMs = statErr ? Date.now() : stat.mtimeMs;
    logEvent('file_view', ROOT_DIR, { path: rel });
    res.json({ path: rel, content, mtimeMs });
  });
});
```

No change to the existing route path, method, or query parameter.

**TypeScript client-side type update (`src/fileManager.ts`):**
```ts
// In fetchAndCache(), update the parsed response type:
const data = (await res.json()) as { content: string; mtimeMs: number };
content = data.content;
this.tabMtimes.set(path, data.mtimeMs);
```

---

### 1.2 New: `PUT /api/file`

**Method:** `PUT`
**Path:** `/api/file`
**Content-Type:** `application/json`

**Request body:**
```ts
{
  path: string;           // Root-relative path (e.g. "specs/phase-18/FRD.md")
  content: string;        // Full UTF-8 markdown content to write
  expectedMtimeMs?: number; // Omit for unconditional write (Overwrite path)
}
```

**Success response — `200 OK`:**
```json
{ "path": "specs/phase-18/FRD.md", "mtimeMs": 1752012399000 }
```
`mtimeMs` is the new mtime obtained by `fs.stat()` after the write completes.

**Conflict response — `409 Conflict`:**
```json
{
  "error": "conflict",
  "currentContent": "# Phase 18...",
  "currentMtimeMs": 1752012355000
}
```

**Error responses:**

| Status | Body | Condition |
|---|---|---|
| `400` | `{ "error": "invalid path" }` | `path` missing / not a string / doesn't end in `.md` |
| `400` | `{ "error": "invalid path" }` | `resolveSafe(path)` returns null (traversal attempt) |
| `404` | `{ "error": "not found" }` | File does not exist at resolved path |
| `500` | `{ "error": "write failed" }` | `fs.writeFile` threw |

**Full implementation in `server.js`:**
```js
app.put('/api/file', (req, res) => {
  const { path: rel, content, expectedMtimeMs } = req.body || {};

  // Validate path
  if (typeof rel !== 'string' || !rel.toLowerCase().endsWith('.md')) {
    return res.status(400).json({ error: 'invalid path' });
  }

  // Path-traversal guard — MANDATORY, same as GET /api/file
  const abs = resolveSafe(rel);
  if (!abs) return res.status(400).json({ error: 'invalid path' });

  // Validate content type
  if (typeof content !== 'string') {
    return res.status(400).json({ error: 'invalid content' });
  }

  // Stat for conflict check (and existence validation)
  fs.stat(abs, (statErr, stat) => {
    if (statErr) return res.status(404).json({ error: 'not found' });

    // Conflict check
    if (expectedMtimeMs !== undefined && stat.mtimeMs !== expectedMtimeMs) {
      return fs.readFile(abs, 'utf8', (readErr, currentContent) => {
        if (readErr) return res.status(500).json({ error: 'conflict_read_failed' });
        return res.status(409).json({
          error: 'conflict',
          currentContent,
          currentMtimeMs: stat.mtimeMs,
        });
      });
    }

    // Write
    fs.writeFile(abs, content, 'utf8', (writeErr) => {
      if (writeErr) return res.status(500).json({ error: 'write failed' });

      // Get new mtime after write
      fs.stat(abs, (statErr2, newStat) => {
        const newMtime = statErr2 ? Date.now() : newStat.mtimeMs;
        logEvent('file_write', ROOT_DIR, { path: rel });
        res.json({ path: rel, mtimeMs: newMtime });
      });
    });
  });
});
```

**Important:** `express.json()` is already installed as middleware in `server.js` (line 24: `app.use(express.json())`). No additional body-parser setup is required.

---

## 2. New npm Dependencies — Authorized List

### 2.1 Decision: CodeMirror 6 for Raw-Mode Source Editor

**AUTHORIZED packages (add to `package.json` under `dependencies`):**

| Package | Purpose |
|---|---|
| `@codemirror/state` | Core state machine (EditorState, transactions) |
| `@codemirror/view` | DOM layer (EditorView, keymap, updateListener) |
| `@codemirror/lang-markdown` | Markdown language support + syntax highlighting |
| `@codemirror/language` | Required peer of `lang-markdown` (HighlightStyle, syntaxHighlighting) |
| `@codemirror/commands` | Standard editing commands (defaultKeymap, history, undo/redo) |

**No version pins required beyond a semver range** — CodeMirror 6's `@codemirror/*` packages follow a unified versioning policy (`^6.x.x`). Use `npm install @codemirror/state @codemirror/view @codemirror/lang-markdown @codemirror/language @codemirror/commands`.

**Why CodeMirror 6 and NOT Monaco:**

1. **Bundle size discipline.** This codebase has an established, explicit pattern (Phase 8: Graphviz via `@viz-js/viz`; Phase 8/10: D2 via `@terrastruct/d2`) of dynamically importing heavy rendering engines only when their content type is actually present in the document. An editor library should follow the exact same lazy-import pattern. CodeMirror 6's core+markdown bundle is an order of magnitude smaller than Monaco's full VS Code engine (CodeMirror ~130KB gzipped vs Monaco >4MB gzipped), and size matters even in a lazy-load scenario because the user experiences the load latency on first entry to raw edit mode.

2. **Theme integration.** CodeMirror 6's `EditorView.theme()` is a plain JS object mapping CSS selectors to style strings. It integrates naturally with this app's CSS custom properties (`--bg`, `--bg-panel`, `--accent`, `--text-dim`, `--border`) without importing any pre-built theme package or fighting a mismatched colour scheme. Monaco requires substantial setup to achieve the same parity with a custom dark theme.

3. **First-class markdown support.** `@codemirror/lang-markdown` provides production-quality markdown syntax highlighting with no additional configuration.

4. **Lazy-load precedent.** The entire CodeMirror import occurs inside an `await import()` call gated on the user entering raw edit mode — identical to how `@viz-js/viz` and `@terrastruct/d2` are loaded. This means zero cost to users who never use raw edit mode.

**Monaco is NOT excluded on principle** — it is a legitimate alternative. It is excluded here because the bundle-size and theme-integration tradeoffs are materially worse for this specific codebase's established conventions. This decision is explicitly recorded so it can be revisited.

### 2.2 No New Dependencies for WYSIWYG Mode

The WYSIWYG half of this feature requires **zero new npm dependencies**. The full bidirectional markdown ↔ HTML pipeline already exists:

- **markdown → HTML:** `marked` (existing UMD global, loaded via `<script>`)
- **HTML → markdown:** `turndownService` (existing singleton in `domHelpers.ts`) with custom rules that already correctly handle: resolved internal links (`data-md-href`), resolved images (`data-md-src`), Mermaid fences (`data-mermaid-source`), Graphviz fences (`data-graphviz-source`), D2 fences (`data-d2-source`).

This round-trip is already exercised in production by `getSelectionAsMarkdown()` in `domHelpers.ts`. WYSIWYG editing reuses it verbatim for the save path.

---

## 3. Data Model: mtime-Based Conflict Detection

### 3.1 Problem Context

This repo's memory-bank documents multiple real incidents of concurrent Claude Code sessions editing this repo's own files (`memory-bank/`, `specs/`) and producing lost-write collisions — one session's write silently overwroting another's. The conflict check addresses this documented, real-world pattern, not a hypothetical edge case.

### 3.2 Client-Side mtime Storage

`FileManager` gains a parallel map alongside its existing content cache:

```ts
// Existing:
private readonly tabContentCache = new Map<string, string | null>();

// New (Phase 18):
private readonly tabMtimes = new Map<string, number>();
```

**Lifecycle:**
- Set: in `fetchAndCache()` after a successful `GET /api/file` response.
- Read: by `editManager.ts` at save time to populate `expectedMtimeMs`.
- Updated: by `editManager.ts` after a successful `PUT /api/file` response (server returns new `mtimeMs`).
- Cleared: in `closeTab()` when the tab is closed; in `clearAll()` for non-adhoc entries (root switch).

**Why not wire up the existing `FileHandle` interface?** `FileHandle` (declared in `fileManager.ts` lines 14–18) has a `loadedAt: number` field, but the actual cache is a `Map<string, string | null>` (not `Map<string, FileHandle>`). Refactoring the cache to use `FileHandle` as the value type would require changing every callsite that reads from `tabContentCache`. A parallel `tabMtimes` map is a smaller, safer change with the same result. Future cleanup can consolidate them.

### 3.3 Conflict Check Flow

```
Client                              Server
  |                                    |
  |-- GET /api/file?path=X ----------->|
  |<-- { content, mtimeMs: T1 } -------|  tabMtimes.set(X, T1)
  |                                    |
  | [user edits]                       | [external process writes X at T2]
  |                                    |
  |-- PUT /api/file { path:X,         |
  |     expectedMtimeMs: T1 } -------->|
  |                                    | fs.stat(abs) → mtimeMs: T2
  |                                    | T2 !== T1 → read file → ...
  |<-- 409 { currentContent,           |
  |          currentMtimeMs: T2 } -----|
  |                                    |
  | [user chooses Overwrite]           |
  |-- PUT /api/file { path:X,         |
  |     content, no expectedMtimeMs } ->|
  |                                    | fs.stat → T2; no expectedMtimeMs → skip check
  |<-- 200 { mtimeMs: T3 } ------------|  tabMtimes.set(X, T3)
```

### 3.4 Explicit-Save Design (vs Autosave)

Autosave is a **non-goal** for Phase 18 for the following reasons:
- Autosave with every keystroke would trigger the conflict-check endpoint on every debounce flush — functionally a polling loop.
- Autosave with a longer debounce would either spam the endpoint or create a window where edits are lost (if the user closes before the debounce fires).
- Merge logic for autosave conflicts (what to show the user mid-edit, mid-debounce) is substantially more complex than the single explicit-save conflict dialog.

Explicit Save provides one clear moment to run the conflict check, one clear moment to surface a decision to the user, and zero background network activity during editing.

---

## 4. ContentEditable Island Strategy (WYSIWYG)

### 4.1 Technique

When `#content` is made `contenteditable="true"`, certain child elements must be marked as atomic, non-editable islands. The standard technique:

```js
// Enter edit mode on rendered content
contentEl.contentEditable = 'true';

// Mark diagram wrappers as islands
for (const selector of ['.mermaid-wrap', '.graphviz-wrap', '.d2-wrap']) {
  contentEl.querySelectorAll(selector).forEach(el => {
    el.contentEditable = 'false';
  });
}

// Mark code blocks and images as islands
contentEl.querySelectorAll('pre, img').forEach(el => {
  el.contentEditable = 'false';
});
```

`contenteditable="false"` on a child within a `contenteditable="true"` parent is **standard HTML5 behaviour** supported by all modern browsers (Chrome, Firefox, Safari, Edge). The browser treats the island as an atomic unit: the user can select it and delete it as a whole, but cannot place a cursor inside it or modify its children. No polyfill, no library, no workaround.

### 4.2 Why This Matters for Round-Trip Fidelity

The `turndownService` custom rules depend on specific DOM structure:
- `.mermaid-wrap[data-mermaid-source]` → reconstructs the ` ```mermaid ` fence
- `.graphviz-wrap[data-graphviz-source]` → reconstructs the ` ```dot ` fence
- `.d2-wrap[data-d2-source]` → reconstructs the ` ```d2 ` fence
- `a[data-md-href]` → reconstructs `[text](href)`
- `img[data-md-src]` → reconstructs `![alt](src)`

If a user could type inside a `.mermaid-wrap`, they could corrupt the `data-mermaid-source` attribute or the inner SVG DOM — neither is valid markdown, and the turndown rule would produce garbage. Making these nodes islands eliminates this class of corruption.

### 4.3 Exit Cleanup

On `exitEditMode()`, `contentEditable` is removed from all island elements AND from `#content` itself:
```js
contentEl.contentEditable = 'false';
// (or remove the attribute: contentEl.removeAttribute('contenteditable'))
contentEl.querySelectorAll('[contenteditable="false"]').forEach(el => {
  el.removeAttribute('contenteditable');
});
```

### 4.4 Known Limitation: New Internal Links in WYSIWYG Mode

When a user hand-types `[some text](path/to/file.md)` in a contenteditable surface, the browser renders it as a plain text string — there is no auto-conversion to an `<a>` tag with `data-doc-link` and `data-md-href` attributes. After save and re-render via `marked`, the link will be correctly rendered as a functional doc-link. However, in the same editing session, the link is just raw text. This is acceptable and documented in FRD.md §5.1 as a v1 known limitation.

---

## 5. Module Architecture Changes

### 5.1 New Module: `src/editManager.ts`

Owns the full edit mode lifecycle. Depends on: `state.ts`, `fileManager.ts`, `domHelpers.ts`.

**If `editManager.ts` exceeds ~150 lines** (the codebase's per-module SRP limit defined in `CLAUDE.md`), the CodeMirror raw-editor logic is extracted to a peer module `src/editorRaw.ts` that receives callbacks from `editManager.ts`. `editorRaw.ts` has no `src/` imports of its own — it is passed `onDirty`, `onSave` function references by `editManager.ts`.

**Public interface (draft):**
```ts
export class EditManager {
  constructor(
    stateManager: StateManager,
    fileManager: FileManager,
  ) {}

  init(): void;                          // wire toolbar buttons
  enterEditMode(): void;                 // branch on viewMode
  exitEditMode(opts?: { discard?: boolean }): Promise<void>;
  save(): Promise<void>;                 // branch on viewMode for content extraction
  isDirty(path: string): boolean;
  isEditMode(): boolean;
  isEditableTab(path: string): boolean;  // returns false for adhoc: and .html/.htm
}
```

### 5.2 Updated Module Graph

```
domHelpers.ts     (no src imports — pure utilities)
state.ts          (no src imports — leaf)
fileManager.ts    → state
rendering.ts      → state, domHelpers
viewModes.ts      → state, rendering
searchManager.ts  → state, domHelpers
copyPopover.ts    → state, domHelpers
editManager.ts    → state, fileManager, domHelpers   ← NEW
editorRaw.ts      (no src imports — leaf; optional split)  ← NEW (if needed)
dirPicker.ts      (standalone)
paletteManager.ts (standalone)
outlineManager.ts (standalone)
app.ts            → all of the above
```

The graph remains strictly acyclic. `npm run type-check` must continue to pass.

### 5.3 `AppState` Extension

```ts
// src/state.ts — AppState interface additions:
export interface AppState {
  // ... existing fields ...
  isEditing: boolean;           // NEW — not persisted
  dirtyPaths: Set<string>;      // NEW — not persisted (Set; not serialized to localStorage)
}

// createDefaultState():
{
  // ... existing defaults ...
  isEditing: false,
  dirtyPaths: new Set<string>(),
}

// PersistedState — DO NOT add these fields (transient only)
// persist() — DO NOT serialize these fields
```

### 5.4 `FileManager` Extension

```ts
// New private field:
private readonly tabMtimes = new Map<string, number>();

// Updated fetchAndCache():
const data = (await res.json()) as { content: string; mtimeMs: number };
content = data.content;
if (typeof data.mtimeMs === 'number') {
  this.tabMtimes.set(path, data.mtimeMs);
}

// New public accessors:
getMtime(path: string): number | undefined {
  return this.tabMtimes.get(path);
}
setMtime(path: string, ms: number): void {
  this.tabMtimes.set(path, ms);
}

// closeTab() — add:
this.tabMtimes.delete(path);

// clearAll() — add:
for (const key of this.tabMtimes.keys()) {
  if (!FileManager.isAdhocPath(key)) this.tabMtimes.delete(key);
}
```

### 5.5 `ViewModeManager` Extension

```ts
// setMode() — add early guard:
setMode(mode: ViewMode): void {
  // Block mode switch while editing
  if (this.state.getState().isEditing) return;
  // ... rest of existing logic
}

// New helpers for EditManager to call:
disableToggle(): void {
  this.modeRenderedBtn.setAttribute('disabled', '');
  this.modeRawBtn.setAttribute('disabled', '');
}
enableToggle(): void {
  this.modeRenderedBtn.removeAttribute('disabled');
  this.modeRawBtn.removeAttribute('disabled');
}
```

---

## 6. Security Analysis: Write Path

### 6.1 Threat Model

The write endpoint is the first mutation API in this tool. Although it runs on localhost and is single-user, the following threats are in scope:

| Threat | Mitigation |
|---|---|
| Path traversal (`../../etc/shadow`) | `resolveSafe()` resolves and checks prefix against `ROOT_DIR`; returns null for any path outside |
| Writing non-markdown files (`.env`, `server.js`) | Reject requests where path doesn't end in `.md` |
| Writing to non-existent files (file creation) | `fs.stat()` before `fs.writeFile()` rejects if file missing (404) |
| Race between stat and write (TOCTOU) | Acceptable risk for a local single-user tool; mitigated by the mtime check itself |
| Oversized content write | Not guarded in v1 (out of scope for a local tool); `express.json()` has a default 100KB body limit which is sufficient for most markdown files; can be raised if needed |

### 6.2 `resolveSafe()` Review

Current implementation (lines 38-44 of `server.js`):
```js
function resolveSafe(relPath) {
  const resolved = path.resolve(ROOT_DIR, relPath || '.');
  if (resolved !== ROOT_DIR && !resolved.startsWith(ROOT_DIR + path.sep)) {
    return null;
  }
  return resolved;
}
```

This correctly handles:
- Absolute paths passed as `relPath` (Node `path.resolve` ignores `ROOT_DIR` if `relPath` is absolute — the result is just `relPath`, which would fail the `startsWith(ROOT_DIR)` check unless it genuinely is under `ROOT_DIR`)
- `..` traversal components in the path
- Empty/null paths (defaults to `ROOT_DIR` itself, which passes — but the `.md` extension check blocks writes to the root dir itself)

The write endpoint uses `resolveSafe()` in **exactly the same position** as every existing read endpoint. No special additional guard is needed beyond what is already proven.

### 6.3 Content Validation

The server validates `typeof content === 'string'` but does NOT validate content structure (e.g. whether it's actually valid markdown). This is intentional — markdown has no strict schema, and imposing one would be brittle. The user wrote the content; the server stores it verbatim.

---

## 7. CSS Strategy

All edit-mode styles go into `public/style.css` (the single stylesheet). Follow existing conventions:

### 7.1 Edit Mode Visual Indicator

```css
/* Applied to #content when edit mode is active */
#content.edit-mode {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
  border-radius: 4px;
}
```

### 7.2 CodeMirror Container

```css
/* Wrapper for the CodeMirror EditorView in #content */
.cm-editor-wrap {
  height: 100%;
  display: flex;
  flex-direction: column;
}
.cm-editor {
  flex: 1;
  font-family: var(--font-mono, monospace);
  font-size: 13px;
}
```

### 7.3 CodeMirror Theme (EditorView.theme extension)

Map to existing CSS custom properties. Example (to be refined in implementation):
```ts
EditorView.theme({
  '&': { backgroundColor: 'var(--bg)', color: 'var(--text)' },
  '.cm-content': { caretColor: 'var(--accent)' },
  '.cm-gutters': { backgroundColor: 'var(--bg-panel)', borderRight: '1px solid var(--border)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--bg)' },
  '.cm-selectionBackground': { backgroundColor: 'var(--accent)33' },
  '&.cm-focused .cm-selectionBackground': { backgroundColor: 'var(--accent)55' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)' },
})
```

### 7.4 Dirty Indicator

```css
.tab.is-dirty .tab-label::after {
  content: ' •';
  color: var(--accent);
}
```

### 7.5 Conflict Modal

Follow the existing modal pattern (if one exists from Phase 14 or adhoc UI); otherwise create:
```css
.conflict-modal-overlay {
  position: fixed; inset: 0;
  background: rgba(0, 0, 0, 0.6);
  display: flex; align-items: center; justify-content: center;
  z-index: 1000;
}
.conflict-modal {
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 24px;
  max-width: 480px;
  width: 100%;
}
```

---

## 8. Performance Considerations

- **CodeMirror lazy-load** — imported only on first entry to raw edit mode via `await import('@codemirror/...')`. Subsequent entries reuse the already-loaded module (module loader cache). No penalty for users who only use WYSIWYG editing.
- **WYSIWYG has zero load cost** — contenteditable is a browser native feature; no library, no download.
- **`turndownService.turndown()` is synchronous** — already runs on every copy-as-markdown action in the existing codebase. No performance concern for single-file save.
- **`PUT /api/file` response time** — `fs.stat` + `fs.writeFile` + `fs.stat` on a local filesystem. Under 50ms for typical markdown files. Acceptable.
- **No debounce on the Save button** — the button is disabled while the request is in flight (prevents double-submit). No need for client-side debounce.

---

## 9. Deployment & Build

### 9.1 Build Impact

- CodeMirror packages are dynamically imported via `await import()`, so Vite will **code-split** them into a separate chunk automatically. They will NOT be included in the main bundle.
- `npm run build` should complete cleanly; `npm run type-check` should also pass (CodeMirror packages ship TypeScript types).
- The new `src/editManager.ts` (and optional `src/editorRaw.ts`) are standard Vite-bundled TypeScript modules — no special configuration required.

### 9.2 No Migration Required

- No data migration (no schema changes, no localStorage schema changes).
- The `GET /api/file` response extension (`mtimeMs` field) is additive — existing clients that don't use the field will ignore it silently.
- The `PUT /api/file` endpoint is new; existing clients don't call it.

### 9.3 Quality Gate

Per `CLAUDE.md`: `npm run lint` + `npm run type-check` + `npm run build` all clean, then manual browser validation covering:
1. WYSIWYG edit + save happy path (with a file containing a Mermaid diagram)
2. Raw edit + save happy path (Ctrl+S)
3. Conflict: open file in two tabs or sessions, edit in both, save first → then save second (expect 409)
4. Tab close with dirty edits (expect confirmation)
5. Navigate-away with dirty edits (expect confirmation)
6. Edit button disabled for an ad-hoc tab (drag a file in, verify Edit is greyed)
7. Path traversal attempt via `curl -X PUT -d '{"path":"../../etc/passwd","content":"x"}' http://127.0.0.1:4400/api/file` → expect 400

---

## 10. Alternatives Considered

### 10.1 ProseMirror Instead of Raw contenteditable

ProseMirror provides a more structured WYSIWYG editing model with a strict schema. It was not chosen because:
- It requires substantial schema definition for all markdown node types.
- The existing `marked` → turndown round-trip already provides the structured save path — ProseMirror's schema enforcement is redundant given that turndown handles the conversion.
- It is a large additional dependency.
- contenteditable with island marking is sufficient for the prose-editing use case.

### 10.2 Single Editor for Both Modes (CodeMirror in Rendered Mode Too)

CodeMirror could theoretically power both modes (syntax-highlighted markdown source in both raw and rendered views). This was not chosen because:
- The WYSIWYG (rendered) mode's value proposition is that users edit rich rendered output — headings rendered as large text, lists rendered as bullets. A CodeMirror source editor in rendered mode would undermine this entirely.
- Zero additional dependencies for the WYSIWYG mode is the right outcome for this codebase.

### 10.3 Server-Sent Events for Conflict Notification

Instead of checking mtime at save time, the server could push conflict notifications when it detects that a file has changed while a client has it open. This was not chosen because:
- SSE adds a persistent server connection and significant complexity.
- The explicit-save + mtime-check model is simpler, equally effective for this tool's use pattern, and has no idle overhead.
