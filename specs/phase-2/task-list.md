# Task List: Autocomplete Directory Picker

**Feature ID:** autocomplete-dir-picker | **Phase:** md-reader Phase 2 | **Date:** 2026-07-08

---

## Phase 1 — Backend (server.js)

- [ ] **Task 1** — Add `GET /api/nearby-dirs` endpoint.
  - File: `server.js`
  - Logic: resolve `req.query.path`, determine `parentDir` and optional `prefix` via
    `statSync`, call `readdirSync(parentDir, { withFileTypes: true })`, handle
    symlinks with `statSync`, skip `.` prefixes and `SKIP_DIRS`, filter by prefix,
    sort, cap at 20, return `{ dirs: string[] }`. Return 400 on missing/empty `path`.
  - Pattern: follow `resolveSafe()` + `SKIP_DIRS` conventions already in `server.js`.
  - No new middleware needed (`express.json()` already present from Phase 1).
  - Verify: `curl "http://localhost:4400/api/nearby-dirs?path=/home/artsmc"` returns
    array of absolute directory paths. `curl` with missing param returns 400.
  - Size: small | Ref: TR.md §2.1

---

## Phase 2 — New Frontend Module (src/dirPicker.ts)

- [ ] **Task 2** — Create `src/dirPicker.ts` skeleton with localStorage helpers.
  - File: `src/dirPicker.ts` (new)
  - Implement `DirPickerManager` class constructor and `recordSelection()`.
  - Constants: `HISTORY_KEY = 'md-reader-dir-history'`, `MAX_RECENT = 10`.
  - Private helpers: `readHistory(): string[]`, `writeHistory(dirs: string[]): void`
    (both silent-catch, mirroring `StateManager.readPersisted()` / `persist()` patterns).
  - Verify: `recordSelection('/some/path')` called twice writes correct deduplicated
    array to `localStorage.getItem('md-reader-dir-history')`.
  - Size: small | Ref: TR.md §3.1

- [ ] **Task 3** — Add dropdown DOM construction and `init()` to `DirPickerManager`.
  - File: `src/dirPicker.ts`
  - `init()`: create `#root-dir-dropdown` div, append to `modalInnerEl`, wire `focus`
    and `input` events on `inputEl`. Wire `document` click listener (capture phase)
    to close dropdown on click-outside.
  - Private `renderDropdown(recent: string[], nearby: string[]): void` — clears and
    rebuilds dropdown innerHTML using group headers + `.dir-suggestion` buttons.
  - Private `showRecent()` — reads `readHistory()`, calls `renderDropdown(recent, [])`,
    toggles `hidden` class.
  - Expose `isDropdownOpen()`, `closeDropdown()`, `reset()`.
  - Dependency: Task 2.
  - Size: medium | Ref: TR.md §3.1

- [ ] **Task 4** — Add keyboard navigation to `DirPickerManager`.
  - File: `src/dirPicker.ts`
  - Wire `keydown` on `inputEl` for ArrowDown, ArrowUp, Enter.
  - Maintain `private activeIndex = -1`; update `.active` class on `.dir-suggestion`
    items; wrap at boundaries.
  - Enter: populate `inputEl.value` from highlighted item's `data-path`, call
    `closeDropdown()`, call `e.preventDefault()`.
  - Reset `activeIndex` to -1 whenever `renderDropdown()` is called.
  - Dependency: Task 3.
  - Size: small | Ref: TR.md §3.1, AC-4, AC-5

- [ ] **Task 5** — Add debounced `GET /api/nearby-dirs` fetch to `DirPickerManager`.
  - File: `src/dirPicker.ts`
  - Wire `input` event: cancel pending timer; if value empty call `showRecent()`;
    else set `DEBOUNCE_MS = 200` timer → `fetchNearby(value)`.
  - `private async fetchNearby(typed: string)`: increment generation counter before
    fetch; discard response if counter changed when it resolves. On success render
    merged dropdown (recent section + nearby section). On any error call
    `closeDropdown()`.
  - Dependency: Tasks 3, 4.
  - Size: small | Ref: TR.md §3.1, AC-2, AC-3, AC-11

---

## Phase 3 — HTML (index.html)

- [ ] **Task 6** — Wrap `#root-input` in `<div id="root-input-wrap">`.
  - File: `index.html`
  - Replace the bare `<input id="root-input">` with a `<div id="root-input-wrap">`
    containing that input. Add a comment noting that `DirPickerManager.init()`
    injects `#root-dir-dropdown` here at runtime.
  - Dependency: can be applied before or after Phase 2; the wrapper is inert without
    the CSS from Phase 5.
  - Size: small | Ref: TR.md §3.2

---

## Phase 4 — app.ts Integration

- [ ] **Task 7** — Import, instantiate, and wire `DirPickerManager` in `app.ts`.
  - File: `src/app.ts`
  - Add import: `import { DirPickerManager } from './dirPicker';`
  - Instantiate after `requireEl` calls: `const dirPicker = new DirPickerManager(rootInputEl, requireEl('root-modal-inner'));`
  - In `init()`: call `dirPicker.init()`.
  - In `showRootModal()`: call `dirPicker.reset()`.
  - In `hideRootModal()`: call `dirPicker.reset()`.
  - In `handleRootConfirm()` on 200 success: call `dirPicker.recordSelection(data.root)`
    before `resetStateForRootChange()`.
  - Update Escape handler: check `dirPicker.isDropdownOpen()` first (see TR.md §3.1.2).
  - Dependency: Tasks 1–5, 6.
  - Size: small | Ref: TR.md §3.3, AC-7, AC-8

---

## Phase 5 — Styling (public/style.css)

- [ ] **Task 8** — Add CSS for `#root-input-wrap`, `#root-dir-dropdown`, group headers,
  and suggestion items.
  - File: `public/style.css`
  - Append new `/* Root Dir Dropdown */` section after the existing root modal styles.
  - Key rules: `#root-input-wrap { position: relative }`, dropdown `position: absolute;
    top: calc(100% + 2px)`, max-height 220px with `overflow-y: auto`, `.dir-suggestion`
    hover/active state using `var(--accent)`.
  - Move `width: 100%` from existing `#root-input` rule into `#root-input` under the
    new wrap context (no net change to rendered layout).
  - Dependency: Task 6 (wrapper must exist in HTML).
  - Size: small | Ref: TR.md §3.4

---

## Notes

- Tasks 1–5 can be built and tested in isolation (Task 1 via curl; Tasks 2–5 by
  temporarily calling `dirPicker.init()` from the browser console with a mock input).
- Tasks 6–8 must land together to avoid a broken layout in any intermediate commit.
- Task 7 is the final wiring step; all other tasks should be complete before it is merged.
- `specs/` is not listed in `.gitignore` (only `dist/` is). Phase 1 specs are already
  tracked. Phase 2 specs will be committed alongside the implementation unless `.gitignore`
  is updated.
