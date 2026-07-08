# Technical Requirements: Autocomplete Directory Picker

## Feature ID: autocomplete-dir-picker | Date: 2026-07-08

---

## 1. Architecture Overview

The feature adds one new backend endpoint, one new frontend TypeScript module
(`src/dirPicker.ts`), and targeted wiring changes in `app.ts`. State for recently
used directories is managed entirely within the new module using its own localStorage
key — `StateManager` is not modified.

Module dependency additions (no new cycles introduced):
```
dirPicker.ts  (root — no src imports; owns its own localStorage key)
app.ts        -> dirPicker.ts  (existing arrow from app.ts to all modules)
```

---

## 2. Backend Changes (server.js)

### 2.1 New endpoint: GET /api/nearby-dirs

Returns sibling directories for the autocomplete dropdown. Not restricted to
`ROOT_DIR` — intentionally filesystem-wide for navigation purposes.

**Request:**
```
GET /api/nearby-dirs?path=/home/artsmc/app
```

**Server logic (synchronous, consistent with existing endpoints):**
1. Read `req.query.path`; if missing or empty after trim, return 400.
2. `const typed = path.resolve(req.query.path.trim())` — normalises `../` segments.
3. Determine `parentDir`:
   - Try `fs.statSync(typed)`. If it succeeds and `isDirectory()`: `parentDir = path.dirname(typed)`, `prefix = ''`.
   - Otherwise: `parentDir = path.dirname(typed)`, `prefix = path.basename(typed).toLowerCase()`.
4. Try `fs.readdirSync(parentDir, { withFileTypes: true })`. On any error (EACCES, ENOENT): return `{ dirs: [] }`.
5. For each `Dirent` entry (skipping names that start with `.` or are in `SKIP_DIRS`):
   - `entry.isDirectory()` → include.
   - `entry.isSymbolicLink()` → try `fs.statSync(path.join(parentDir, entry.name))`; include if `isDirectory()`; skip on error.
   - All others → skip.
6. Filter: if `prefix` is non-empty, keep only entries whose `name.toLowerCase().startsWith(prefix)`.
7. Sort: `localeCompare` ascending on `name`.
8. Take first 20 entries. Map each to absolute path: `path.join(parentDir, entry.name)`.
9. Return `{ dirs: string[] }`.

**Response 200:**
```json
{ "dirs": ["/home/artsmc/applications", "/home/artsmc/tools"] }
```

**Response 400:**
```json
{ "error": "invalid_path" }
```

**No new middleware required** — `express.json()` is already present from Phase 1.

---

## 3. Frontend Changes

### 3.1 New module: src/dirPicker.ts

Single exported class `DirPickerManager`. Owns all dropdown DOM, event listeners,
debounce timer, and the recent-dirs localStorage key.

**Class interface:**
```typescript
export class DirPickerManager {
  constructor(inputEl: HTMLInputElement, modalInnerEl: HTMLElement)

  /** Injects dropdown element into modalInnerEl, attaches all event listeners. */
  init(): void

  /** Returns true when the suggestion dropdown is currently visible. */
  isDropdownOpen(): boolean

  /** Hides the dropdown and resets keyboard highlight index. */
  closeDropdown(): void

  /**
   * Prepends dir to the recent-dirs list in localStorage, de-duplicates,
   * caps at MAX_RECENT (10). Call this after a successful root switch.
   */
  recordSelection(dir: string): void

  /**
   * Clears any pending debounce timer and closes the dropdown.
   * Call this when the modal is shown (reset) or hidden.
   */
  reset(): void
}
```

**Constants:**
```typescript
const HISTORY_KEY = 'md-reader-dir-history';  // separate from 'md-reader-state'
const MAX_RECENT = 10;
const DEBOUNCE_MS = 200;
const MAX_NEARBY = 20;
```

**localStorage schema (`HISTORY_KEY`):**
```json
["/home/artsmc/applications", "/home/artsmc/tools"]
```
Plain `string[]`, most-recently-used first. Stored via `JSON.stringify`/`JSON.parse`.
Corrupt values degrade to `[]`.

**Dropdown DOM (injected by `init()` into `modalInnerEl`):**
```html
<div id="root-dir-dropdown" class="hidden">
  <!-- rendered dynamically; one section per category -->
  <div class="dir-suggestion-group">Recent</div>
  <button class="dir-suggestion" data-path="/home/artsmc/applications">
    /home/artsmc/applications
  </button>
  <div class="dir-suggestion-group">Nearby</div>
  <button class="dir-suggestion" data-path="/home/artsmc/tools">
    /home/artsmc/tools
  </button>
</div>
```

Sections are only rendered when they have content. Group headers are not focusable
and are excluded from keyboard navigation index.

**Event wiring (all attached in `init()`):**
- `inputEl` `focus`: call `showRecent()` — reads localStorage, renders recent-dirs section only; shows dropdown if list is non-empty.
- `inputEl` `input`: cancel pending timer; if value is empty call `showRecent()`; else start `DEBOUNCE_MS` timer → call `fetchNearby(inputEl.value)` → render merged dropdown (recent section + nearby section).
- `inputEl` `keydown`: handle ArrowDown, ArrowUp, Enter (see §3.1.1), Escape (see §3.1.2).
- `document` `click` (capture phase): if dropdown is open and click target is outside `modalInnerEl`, call `closeDropdown()`.

**3.1.1 Keyboard navigation algorithm:**
```
activeIndex: number = -1  // -1 = no item highlighted

ArrowDown:
  items = querySelectorAll('.dir-suggestion') within dropdown
  activeIndex = (activeIndex + 1) % items.length
  update .active class on items[activeIndex]
  e.preventDefault()  // prevent cursor jump in input

ArrowUp:
  items = querySelectorAll('.dir-suggestion') within dropdown
  activeIndex = (activeIndex - 1 + items.length) % items.length
  update .active class on items[activeIndex]
  e.preventDefault()

Enter:
  if activeIndex >= 0 and dropdown is open:
    inputEl.value = items[activeIndex].dataset.path
    closeDropdown()
    e.preventDefault()  // do NOT submit the modal
```

**3.1.2 Escape key — coordination with app.ts:**
`DirPickerManager` does NOT handle Escape itself. Instead, `app.ts` is updated:
```typescript
// existing Escape handler in app.ts — modified:
if (e.key === 'Escape') {
  if (dirPicker.isDropdownOpen()) {
    dirPicker.closeDropdown();
  } else if (!rootModalEl.classList.contains('hidden')) {
    hideRootModal();
  } else {
    closeLightbox();
  }
}
```

### 3.2 index.html changes

Wrap `#root-input` in a positioning container so the dropdown can be anchored
absolutely. Replace:
```html
<input id="root-input" type="text" spellcheck="false" autocomplete="off">
```
With:
```html
<div id="root-input-wrap">
  <input id="root-input" type="text" spellcheck="false" autocomplete="off">
  <!-- DirPickerManager injects #root-dir-dropdown here via init() -->
</div>
```

### 3.3 app.ts integration

Four targeted changes only — no structural refactor:

1. Import: `import { DirPickerManager } from './dirPicker';`
2. Instantiate (after `requireEl` calls are established):
   ```typescript
   const dirPicker = new DirPickerManager(rootInputEl, requireEl('root-modal-inner'));
   ```
3. In `init()`, call `dirPicker.init()` (after DOM is ready).
4. In `showRootModal()`, call `dirPicker.reset()` (clears in-flight state on reopen).
5. In `hideRootModal()`, call `dirPicker.reset()`.
6. In `handleRootConfirm()`, on successful 200 response call `dirPicker.recordSelection(data.root)`.
7. Update the Escape handler as shown in §3.1.2.

### 3.4 CSS additions (public/style.css)

New rules appended after the `/* Root Modal Overlay */` section:

```css
/* ── Root Dir Dropdown ─────────────────────────────────────────── */

#root-input-wrap {
  position: relative;
}

#root-input {
  width: 100%;                /* moved from standalone rule; keep existing properties */
}

#root-dir-dropdown {
  position: absolute;
  top: calc(100% + 2px);
  left: 0;
  right: 0;
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: 4px;
  max-height: 220px;
  overflow-y: auto;
  z-index: 10;
  box-shadow: 0 4px 16px rgba(0,0,0,0.4);
}

#root-dir-dropdown.hidden {
  display: none;
}

.dir-suggestion-group {
  font-size: 10px;
  color: var(--text-dim);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  padding: 6px 10px 2px;
  font-weight: 600;
  pointer-events: none;
}

.dir-suggestion {
  display: block;
  width: 100%;
  text-align: left;
  background: transparent;
  border: none;
  color: var(--text);
  font-size: 12px;
  font-family: Consolas, Menlo, monospace;
  padding: 5px 10px;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dir-suggestion:hover,
.dir-suggestion.active {
  background: rgba(90, 169, 230, 0.15);
  color: var(--accent);
}
```

---

## 4. Dependencies

No new npm packages. Uses only `fs` (Node built-in, already used by `server.js`),
`localStorage` (already used by `StateManager`), and `fetch` (already used throughout `app.ts`).

---

## 5. Error Handling Strategy

| Layer | Scenario | Handling |
|-------|----------|----------|
| Server | `path` query param absent or empty | Return 400 `{ error: "invalid_path" }` |
| Server | `readdirSync` fails (EACCES, ENOENT) | Return 200 `{ dirs: [] }` — not an error from the client's perspective |
| Server | Broken symlink in `statSync` | Skip entry silently |
| Frontend | Fetch returns non-200 | `closeDropdown()` silently; do not update `#root-input` |
| Frontend | Fetch throws (network error) | Same as non-200 |
| Frontend | Modal closed before fetch resolves | Check `isDropdownOpen()` before rendering; discard stale response |
| Frontend | `localStorage` read fails | Catch parse error, treat as `[]` |
| Frontend | `localStorage` write fails | Swallow error (same pattern as `StateManager.persist()`) |

---

## 6. Performance Considerations

- `readdirSync` is synchronous and blocks the event loop. The 20-entry cap limits
  work to at most 20 extra `statSync` calls (for symlinks). For a localhost tool with
  directories that typically have <200 entries this is acceptable; median response
  should be under 10 ms.
- Debounce of 200 ms prevents per-keystroke API calls; fast typists produce one
  call per 200 ms window at most.
- The dropdown itself is re-rendered by replacing `innerHTML` on each update;
  no virtual DOM. With max 10 recent + 20 nearby items this is negligible.
- In-flight fetch is not cancelled (no `AbortController`) in MVP. Stale responses
  are silently discarded via a generation counter check before rendering.
