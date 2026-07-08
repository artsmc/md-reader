# Technical Requirements: Dynamic Root Directory Switcher

## Feature ID: dynamic-root | Date: 2026-07-07

---

## 1. Architecture Decision: Server-Side Mutable Root

`ROOT_DIR` in `server.js` becomes a mutable `let` variable (instead of `const`).
A new `POST /api/root` endpoint validates and updates it. All existing endpoints
(`/api/tree`, `/api/file`, `/api/search`, `/assets/*`) continue to read from
the module-level `ROOT_DIR` with no signature changes.

**Rationale over query-param approach:** passing `root` to every existing
endpoint would require threaded changes across all frontend API calls and break
the clean `resolveSafe()` / `buildTree()` signatures. The server is a
single-process, single-user localhost tool; shared mutable state is acceptable
and simpler.

---

## 2. Backend Changes (server.js)

### 2.1 ROOT_DIR mutability

```js
// Before
const ROOT_DIR = path.resolve(process.env.MD_READER_ROOT || '/home/artsmc/applications');

// After
let ROOT_DIR = path.resolve(process.env.MD_READER_ROOT || '/home/artsmc/applications');
```

`resolveSafe()` already closes over `ROOT_DIR` by reference via `path.resolve`
calls at call-time, so no changes are needed inside `resolveSafe()`, `buildTree()`,
or `collectMdFiles()`.

### 2.2 New endpoint: GET /api/root

Returns the current active root for the frontend to read on startup (allows
the frontend to avoid storing the root redundantly with what the server holds).

**Request:** `GET /api/root`

**Response 200:**
```json
{ "root": "/home/artsmc/applications" }
```

No error states; always returns the current value of `ROOT_DIR`.

### 2.3 New endpoint: POST /api/root

Validates and updates the server's `ROOT_DIR`.

**Request:**
```
POST /api/root
Content-Type: application/json
{ "path": "/home/artsmc/tools" }
```

**Validation (in order):**
1. Body `path` is a non-empty string after trimming.
2. `path.resolve(rawPath)` produces an absolute path (node `path.resolve` always
   does; this step normalises `../` segments).
3. `fs.statSync(resolved)` does not throw (`ENOENT` / `EACCES` → 400).
4. `stat.isDirectory()` is true (file path → 400).

**Response 200 (success):**
```json
{ "root": "/home/artsmc/tools" }
```
After this response, `ROOT_DIR` is set to the resolved path. Subsequent calls to
`/api/tree`, `/api/file`, and `/api/search` use the new root.

**Response 400 (validation failure):**
```json
{ "error": "not_found" }          // ENOENT or EACCES
{ "error": "not_a_directory" }    // stat succeeded but isDirectory() false
{ "error": "invalid_path" }       // missing or empty path field
```

**Middleware:** `app.use(express.json())` must be added before the route (not
currently present in `server.js`).

### 2.4 Security

`resolveSafe()` already protects against path traversal within `ROOT_DIR`. The
only new attack surface is the `POST /api/root` path itself. Since the resolved
path is validated against the filesystem (stat must succeed and be a directory)
and no shell execution or symlink dereferencing is performed by the feature,
path traversal in the new root argument reduces only to choosing which directory
to serve — acceptable for a single-user localhost tool.

Optional hardening (not required for MVP): maintain an `ALLOWED_ROOTS` env var
as an allowlist of directory prefixes; reject any root that does not start with
one of them.

---

## 3. Frontend Changes

### 3.1 State shape extension (state.ts)

Add `rootDir` to `AppState` and `PersistedState`:

```typescript
// AppState addition
rootDir: string;

// PersistedState addition
rootDir?: string;
```

`createDefaultState()` sets `rootDir: ''` (empty string signals "use server
default"). `loadPersisted()` reads `rootDir` from localStorage; `persist()`
writes it back. An empty string means the frontend does not send an initial
`POST /api/root` on startup — it simply uses whatever the server already has.

### 3.2 Startup flow (app.ts — init())

```
1. loadPersisted() — reads rootDir from localStorage
2. if (state.rootDir is non-empty):
     POST /api/root { path: state.rootDir }
     on failure: clear rootDir from state, continue with server default
3. loadTree() — existing call, reads new ROOT_DIR implicitly via /api/tree
```

This makes a persisted root survive a page refresh without requiring the user
to re-enter it, while gracefully degrading if the directory has been deleted.

### 3.3 Header element (index.html)

Convert the static `<h1>` to an interactive element:

```html
<!-- Before -->
<h1>applications/</h1>

<!-- After -->
<button id="root-switcher-btn" class="root-switcher-btn" title="Change root directory">
  <span id="root-label">applications/</span>
</button>
```

`#root-label` is updated to `basename(ROOT_DIR) + '/'` after every successful
root change and on initial `loadTree()` (use the `root` field already returned
by `/api/tree`).

### 3.4 Modal / popover (index.html + app.ts)

Add a modal overlay following the existing `#folder-filter-panel` and
`#lightbox` patterns (hidden by default, toggled via class).

```html
<div id="root-modal" class="hidden">
  <div id="root-modal-inner">
    <label for="root-input">Root directory</label>
    <input id="root-input" type="text" spellcheck="false" autocomplete="off">
    <p id="root-error" class="root-error hidden"></p>
    <div class="root-modal-actions">
      <button id="root-cancel">Cancel</button>
      <button id="root-confirm">Switch</button>
    </div>
  </div>
</div>
```

**Open:** click `#root-switcher-btn` → populate `#root-input` with current root
path (full absolute path from `lastTreeJson.root`) → remove `hidden` from
`#root-modal`.

**Confirm flow:**
1. Trim input value.
2. `POST /api/root { path: trimmedValue }`.
3. On 200: call `resetStateForRootChange(newRoot)`, then `loadTree()`, hide modal.
4. On 400: show `#root-error` with human-readable message derived from the error
   code; do not close modal.

**Cancel / Escape:** add `hidden` back to `#root-modal`; clear `#root-error`.

**Click-outside:** same pattern used by `#folder-filter-panel` — `document`
click listener checks if target is outside `#root-modal-inner`.

### 3.5 State reset on root change (app.ts)

```typescript
function resetStateForRootChange(newRoot: string): void {
  fileManager.clearAll();          // new method — clears cache and scroll map
  state.setState({
    rootDir: newRoot,
    openTabs: [],
    currentPath: null,
    currentRaw: null,
    search: '',
    expandedPaths: new Set(),
    hiddenFolders: new Set(),
    scrollPositions: {},
  });
  searchEl.value = '';
  toolbarEl.classList.add('hidden');
  tabbarEl.classList.add('hidden');
  contentEl.style.display = 'none';
  placeholderEl.style.display = 'block';
  document.querySelectorAll('.tree-label.active').forEach(el => el.classList.remove('active'));
  persistState();
}
```

### 3.6 FileManager extension (fileManager.ts)

Add `clearAll()` to purge all cached content and scroll positions:

```typescript
clearAll(): void {
  this.tabContentCache.clear();
  this.tabScrollPositions.clear();
}
```

### 3.7 Root label update

After `loadTree()` resolves, update `#root-label`:

```typescript
// In loadTree(), after parsing the response:
const rootLabel = requireEl('root-label');
const baseName = lastTreeJson.root.split('/').filter(Boolean).at(-1) ?? lastTreeJson.root;
rootLabel.textContent = baseName + '/';
```

---

## 4. Dependencies

No new npm packages required. `express.json()` middleware is included in the
existing `express` dependency.

---

## 5. Error Handling Strategy

| Layer | Scenario | Handling |
|-------|----------|----------|
| Server | `path` body field missing or empty | Return 400 `{ error: "invalid_path" }` |
| Server | Directory not found / no permission | Return 400 `{ error: "not_found" }` |
| Server | Path is a file | Return 400 `{ error: "not_a_directory" }` |
| Frontend | POST /api/root returns 400 | Show inline `#root-error`; keep modal open; do NOT change `ROOT_DIR` or reset state |
| Frontend | POST /api/root network failure | Show generic "Could not reach server" error; keep modal open |
| Frontend | Persisted `rootDir` fails on startup | Log warning, clear `rootDir` from state, continue with server default |
| Frontend | `/api/tree` fails after root switch | Show error in tree area (existing empty-tree behaviour) |

---

## 6. Performance Considerations

- `buildTree()` on the new root is synchronous and blocks the event loop. For
  extremely large trees this is a pre-existing limitation, not introduced by
  this feature. No change required for MVP.
- The frontend clears `tabContentCache` entirely on root switch, so files
  opened in the new root are always freshly fetched.

---

## 7. Persistence and State Coordination

`rootDir` is persisted to `localStorage` under the existing `md-reader-state`
key via the existing `persist()` / `loadPersisted()` cycle. No new storage keys
or migration logic needed — the field is optional in `PersistedState`, so
existing stored state without `rootDir` loads cleanly (falls back to `''`).
