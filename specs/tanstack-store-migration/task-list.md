# TanStack Store Migration: Task List

**Feature:** `tanstack-store-migration`
**Spec docs:** `specs/tanstack-store-migration/FRD.md`, `specs/tanstack-store-migration/FRS.md`,
`specs/tanstack-store-migration/GS.md`, `specs/tanstack-store-migration/TR.md`
**Target files:** `src/store.ts` (new), `src/storePersistence.ts` (new), `src/fileManager.ts`,
`src/rendering.ts`, `src/viewModes.ts`, `src/searchManager.ts`, `src/copyPopover.ts`,
`src/editManager.ts`, `src/app.ts`, `src/state.ts` (deleted at end)

> **Sequencing note:** Tasks 1–2 (new store modules) must be completed before any consumer
> migration task — consumers will import from `./store` which must exist. Tasks 3–8 (consumer
> modules) follow graph-depth order (leaves first) so that `npm run type-check` can be run
> incrementally after each task without phantom import errors. Task 9 (app.ts) is last because
> it is the top-level consumer of everything else. Task 10 (verification + deletion) must
> follow Task 9 — do not delete `state.ts` while any consumer still imports it. Task 11
> (sidebar-layout retargeting) is a documentation-only task that must be the final act of
> this migration effort.
>
> **Do not implement `sidebar-layout-preferences` until this migration and Task 11 are complete.**

---

## Phase A — New store modules

### Task 1 — Install @tanstack/store and create `src/store.ts`
**Files:** `package.json` (install), `src/store.ts` (new) | **Size:** Small

- Run `npm install @tanstack/store`
- Create `src/store.ts` with:
  - `ViewMode` type export (`'raw' | 'rendered'`)
  - `SidebarLayoutPlaceholder` type alias (`Record<string, unknown>`)
  - `AppState` interface matching FRS.md §1.1 exactly, plus `sidebarLayout: SidebarLayoutPlaceholder | null`
  - `PersistedState` interface (FRS.md §1.3 fields + `sidebarLayout`)
  - `STORAGE_KEY` constant (`'md-reader-state'`)
  - `createDefaultState()` private factory (TR.md §2.2)
  - `export const appStore = new Store<AppState>(createDefaultState())`
- Zero imports from other `src/` files — only `@tanstack/store`
- Module must stay within ~150 lines

**References:** TR.md §1, §2
**Verify:** `npm run type-check` — `src/store.ts` compiles without errors; `appStore.state` is
typed as `AppState`; `state.ts` still exists and all existing consumers still compile

---

### Task 2 — Create `src/storePersistence.ts`
**File:** `src/storePersistence.ts` (new) | **Size:** Small

- Create `src/storePersistence.ts` with:
  - `hydrateFromLocalStorage()`: reads localStorage under `STORAGE_KEY`, calls
    `appStore.setState(() => hydratedState)` merging persisted values over defaults,
    rehydrates `expandedPaths`/`hiddenFolders` as `new Set(array)`, resets transient
    fields (`isEditing: false`, `dirtyPaths: new Set()`, `currentRaw: null`)
  - `initPersistence()`: subscribes to `appStore` and calls `writePersisted(appStore.state)`
    on every change; returns the unsubscribe function
  - Private `writePersisted(state: AppState)`: serializes persisted fields only (excludes
    `currentRaw`, `isEditing`, `dirtyPaths`), serializes Sets as arrays, writes to
    `localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))`; wraps in `try/catch`
    (silent, no throw or log)
  - Private `readPersisted()`: `try { JSON.parse(localStorage.getItem(STORAGE_KEY)) } catch { return {} }`
- Import only from `./store` within `src/`
- Module must stay within ~150 lines

**References:** TR.md §3
**Verify:** `npm run type-check` clean; `state.ts` still exists; all prior consumers still
compile against the old `StateManager`

---

## Phase B — Consumer migrations (leaf modules first)

### Task 3 — Migrate `src/fileManager.ts`
**File:** `src/fileManager.ts` | **Size:** Small

- Remove `import { StateManager } from './state'`
- Add `import { appStore } from './store'`
- Remove `StateManager` constructor parameter; remove `private readonly stateManager` field
- Replace all `this.stateManager.getState()` calls with `appStore.state`
- Replace all `this.stateManager.setState(delta)` calls with
  `appStore.setState(s => ({ ...s, ...delta }))` (or field-by-field where needed for
  clarity, e.g., `appStore.setState(s => ({ ...s, openTabs: nextTabs, currentPath: path, currentRaw: content }))`)

**References:** FRS.md §2.1, TR.md §4.1, §4.2
**Verify:** `npm run type-check` clean; `state.ts` still exists; importing modules compile

---

### Task 4 — Migrate `src/rendering.ts`
**File:** `src/rendering.ts` | **Size:** Small

- Remove `import type { StateManager, ViewMode } from './state'`
- Add `import { appStore } from './store'` and `import type { ViewMode } from './store'`
- Remove `StateManager` constructor parameter; remove `stateManager` field
- Replace the single `this.stateManager.getState().currentPath` access with
  `appStore.state.currentPath` inside its lazy closure

**References:** FRS.md §2.2, TR.md §4.3
**Verify:** `npm run type-check` clean

---

### Task 5 — Migrate `src/viewModes.ts`
**File:** `src/viewModes.ts` | **Size:** Small

- Remove `import { StateManager } from './state'`
- Add `import { appStore } from './store'`; keep `ViewMode` re-exported from `./store`
- Remove `StateManager` constructor parameter and `state` field
- Replace `this.state.getState().viewMode` → `appStore.state.viewMode`
- Replace `this.state.getState().isEditing` → `appStore.state.isEditing`
- Replace `this.state.getState().currentRaw` → `appStore.state.currentRaw`
- Replace `this.state.setState({ viewMode: mode })` →
  `appStore.setState(s => ({ ...s, viewMode: mode }))`
- Remove `this.state.persist()` call — no replacement needed (automatic)

**References:** FRS.md §2.3, TR.md §4.4
**Verify:** `npm run type-check` clean; toggling raw/rendered mode in the browser works

---

### Task 6 — Migrate `src/searchManager.ts`
**File:** `src/searchManager.ts` | **Size:** Small

- Remove `import type { StateManager } from './state'`
- Add `import { appStore } from './store'`
- Remove `StateManager` constructor parameter and field reference
- Replace `this.state.getState().hiddenFolders` → `appStore.state.hiddenFolders`
- Replace `this.state.getState().expandedPaths` → `appStore.state.expandedPaths`
- Replace any direct `expandedPaths.add(...)` + `state.persist()` with:
  `appStore.setState(s => ({ ...s, expandedPaths: new Set([...s.expandedPaths, ancestorPath]) }))`
  (persist call removed)

**References:** FRS.md §2.4, TR.md §4.5
**Verify:** `npm run type-check` clean; search results click to expand tree nodes correctly

---

### Task 7 — Migrate `src/copyPopover.ts`
**File:** `src/copyPopover.ts` | **Size:** Small

- Remove `import type { StateManager } from './state'`
- Add `import { appStore } from './store'`
- Remove `StateManager` constructor parameter (or any field reference to it)
- Replace `this.state.getState().viewMode` → `appStore.state.viewMode`
- Replace `this.state.getState().currentPath` → `appStore.state.currentPath`

**References:** FRS.md §2.5, TR.md §4.6
**Verify:** `npm run type-check` clean; text selection in rendered view still triggers the
action menu

---

### Task 8 — Migrate `src/editManager.ts`
**File:** `src/editManager.ts` | **Size:** Medium

- Remove `import { StateManager } from './state'`
- Add `import { appStore } from './store'`
- Remove `StateManager` constructor parameter and field
- Replace all `this.state.getState().*` reads with `appStore.state.*`
- Replace `this.state.setState({ isEditing: true })` → `appStore.setState(s => ({ ...s, isEditing: true }))`
- Replace `this.state.setState({ isEditing: false })` → `appStore.setState(s => ({ ...s, isEditing: false }))`
- **Critical — fix direct Set mutations:**
  - `this.state.getState().dirtyPaths.add(path)` →
    `appStore.setState(s => ({ ...s, dirtyPaths: new Set([...s.dirtyPaths, path]) }))`
  - `this.state.getState().dirtyPaths.delete(path)` →
    `appStore.setState(s => { const d = new Set(s.dirtyPaths); d.delete(path); return { ...s, dirtyPaths: d }; })`

**References:** FRS.md §2.6, TR.md §4.7
**Note:** The direct Set mutation pattern (`getState().dirtyPaths.add(path)`) previously
worked because `StateManager` stored a reference and the caller held the same reference.
TanStack Store does not fire subscriber notifications on direct mutations — the immutable
update pattern above is required.
**Verify:** `npm run type-check` clean; entering and exiting edit mode works; unsaved
indicator appears on the tab when a change is made

---

## Phase C — Top-level consumer migration

### Task 9 — Migrate `src/app.ts`
**File:** `src/app.ts` | **Size:** Large

This is the largest single task. Work through `app.ts` top-to-bottom:

**Import block:**
- Remove `import { StateManager } from './state'`
- Add `import { appStore } from './store'`
- Add `import { hydrateFromLocalStorage, initPersistence } from './storePersistence'`

**Remove StateManager instantiation and loadPersisted call:**
- Delete `const state = new StateManager()` (or however it is instantiated)
- Delete `state.loadPersisted()` call

**Add at startup (in place of the removed loadPersisted call):**
```typescript
hydrateFromLocalStorage();
initPersistence();
```

**Update all manager constructor calls** (remove the `state` argument from each):
- `new FileManager()` (was `new FileManager(state)`)
- `new RenderingEngine()` (was `new RenderingEngine(state)`)
- `new ViewModeManager(renderingEngine)` (was `new ViewModeManager(state, renderingEngine)`)
- `new SearchManager(...)` (remove `state` arg)
- `new CopyPopoverManager(...)` (remove `state` arg)
- `new EditManager(fileManager, requestReload)` (was `new EditManager(state, fileManager, requestReload)`)

**State reads — apply uniformly throughout the file:**
- `state.getState()` → `appStore.state`
- `state.getState().someField` → `appStore.state.someField`
- `const { field1, field2 } = state.getState()` → `const { field1, field2 } = appStore.state`

**State writes — apply uniformly:**
- `state.setState({ field: value })` → `appStore.setState(s => ({ ...s, field: value }))`
- `state.setState({ f1: v1, f2: v2 })` → `appStore.setState(s => ({ ...s, f1: v1, f2: v2 }))`
- Remove all `state.persist()` calls (no replacement; persistence is automatic)

**Critical Set mutation fix in app.ts — the local `persistState()` helper (line ~311):**

This helper is called after every one of the mutation sites below, so migrate it first:

```typescript
// Before:
function persistState(): void {
  state.setState({ scrollPositions: fileManager.getAllScrollPositions() });
  state.persist();
}

// After:
function persistState(): void {
  appStore.setState(s => ({ ...s, scrollPositions: fileManager.getAllScrollPositions() }));
}
```

Every call site below keeps its existing `persistState();` call immediately after the
Set update, unchanged — it still exists, it just no longer calls `state.persist()`
internally (persistence is automatic via `storePersistence.ts`'s subscription).

**Critical Set mutation fix in app.ts — all 6 direct-mutation sites. Grep BOTH
`expandedPaths\.\(add\|delete\)\|hiddenFolders\.\(add\|delete\|clear\)` AND
`expandAncestors(` in `src/app.ts` before editing — `expandAncestors` mutates
whatever `Set` it's given in place, so every call site is itself a mutation site
even though it doesn't literally say `.add(`:**

1. **Line ~565-566** (tree node expand/collapse click handler):
   ```typescript
   // Before:
   if (wasCollapsed) expandedPaths.add(node.path);
   else expandedPaths.delete(node.path);

   // After:
   appStore.setState(s => {
     const expandedPaths = new Set(s.expandedPaths);
     if (wasCollapsed) expandedPaths.add(node.path);
     else expandedPaths.delete(node.path);
     return { ...s, expandedPaths };
   });
   ```

2. **Line ~648-649** (folder-filter checkbox change handler):
   ```typescript
   // Before:
   if (checkbox.checked) hiddenFolders.delete(node.path);
   else hiddenFolders.add(node.path);

   // After:
   appStore.setState(s => {
     const hiddenFolders = new Set(s.hiddenFolders);
     if (checkbox.checked) hiddenFolders.delete(node.path);
     else hiddenFolders.add(node.path);
     return { ...s, hiddenFolders };
   });
   ```

3. **Line ~753** (`filter-select-all` click handler):
   ```typescript
   // Before:
   state.getState().hiddenFolders.clear();

   // After:
   appStore.setState(s => ({ ...s, hiddenFolders: new Set<string>() }));
   ```

4. **Line ~764** (`filter-select-none` click handler, inside a `for` loop over tree nodes):
   ```typescript
   // Before:
   const { hiddenFolders } = state.getState();
   for (const node of lastTreeJson.tree) {
     if (node.type === 'dir') hiddenFolders.add(node.path);
   }

   // After:
   if (!lastTreeJson) return;
   appStore.setState(s => {
     const hiddenFolders = new Set(s.hiddenFolders);
     for (const node of lastTreeJson.tree) {
       if (node.type === 'dir') hiddenFolders.add(node.path);
     }
     return { ...s, hiddenFolders };
   });
   ```

5. **Line ~1173** (auto-unhide-on-navigate, alongside an `expandAncestors` call). Note that
   `expandAncestors` (`src/domHelpers.ts:374`) mutates whatever `Set` it's given **in place**
   (`expandedPaths.add(acc)`) — passing `appStore.state.expandedPaths` directly would mutate the
   store's live Set without going through `setState`, silently reintroducing the exact bug this
   task exists to fix. Clone before calling it, then commit the mutated clone via `setState`:
   ```typescript
   // Before:
   const { hiddenFolders, expandedPaths } = state.getState();
   const topLevel = path.split('/')[0];
   if (hiddenFolders.has(topLevel)) {
     hiddenFolders.delete(topLevel);
     applyTreeFilters();
     renderFolderFilterPanel();
   }
   expandAncestors(path, expandedPaths);

   // After:
   const topLevel = path.split('/')[0];
   if (appStore.state.hiddenFolders.has(topLevel)) {
     appStore.setState(s => {
       const hiddenFolders = new Set(s.hiddenFolders);
       hiddenFolders.delete(topLevel);
       return { ...s, hiddenFolders };
     });
     applyTreeFilters();
     renderFolderFilterPanel();
   }
   const expandedPaths = new Set(appStore.state.expandedPaths);
   expandAncestors(path, expandedPaths);
   appStore.setState(s => ({ ...s, expandedPaths }));
   ```

6. **Line ~1195** (`toolbarPathEl` "reveal in folder tree" click handler — the other
   `expandAncestors` call site, same in-place-mutation hazard as #5):
   ```typescript
   // Before:
   const { currentPath, expandedPaths } = state.getState();
   if (!currentPath) return;
   expandAncestors(currentPath, expandedPaths);
   persistState();

   // After:
   const { currentPath } = appStore.state;
   if (!currentPath) return;
   const expandedPaths = new Set(appStore.state.expandedPaths);
   expandAncestors(currentPath, expandedPaths);
   appStore.setState(s => ({ ...s, expandedPaths }));
   persistState();
   ```

Each site above must be followed by whatever non-state side effects the original code ran
(`persistState()`, `applyTreeFilters()`, `reapplySearchAndActive()`, `renderFolderFilterPanel()`)
in the same order as today — only the Set-mutation itself changes shape, not the surrounding
control flow.

**References:** FRS.md §2.7, TR.md §4.8
**Verify:** `npm run type-check` clean after all changes in this task

---

## Phase D — Verification and deletion

### Task 10 — Verify no remaining state.ts imports, then delete src/state.ts
**Files:** All `src/*.ts`, `src/state.ts` (deleted) | **Size:** Small

- Run: `grep -r "from './state'" src/`
  - **Expected output:** no lines. If any matches appear, fix the offending file before proceeding.
- Run: `grep -r "from \"./state\"" src/`
  - Same expectation.
- If both greps return empty, delete `src/state.ts`.
- Run the full quality gate:
  - `npm run lint` — must exit clean
  - `npm run type-check` — must exit clean
  - `npm run build` — must exit clean

**References:** FRD.md §4.3, GS.md "Module graph remains acyclic"
**Verify:** All three quality gate commands exit with code 0; `src/state.ts` no longer exists on disk

---

### Task 11 — Manual browser validation
**Files:** None | **Size:** Small

Walk through the verification checklist in FRS.md §6:

- [ ] Page loads without console errors
- [ ] Opening a file opens it in the tab bar and renders it
- [ ] Switching raw/rendered mode persists after reload
- [ ] Expanding/collapsing tree nodes persists after reload
- [ ] Hiding/showing folders via the folder filter persists after reload
- [ ] Search input value persists after reload
- [ ] Scroll position is restored when switching tabs
- [ ] Root directory change works and persists
- [ ] Edit mode entry and exit work without console errors
- [ ] Dirty path tracking (unsaved indicator) appears and clears correctly
- [ ] `JSON.parse(localStorage.getItem('md-reader-state'))` contains: `currentPath`,
  `openTabs`, `viewMode`, `expandedPaths` (array), `hiddenFolders` (array),
  `search`, `scrollPositions`, `rootDir`, `sidebarLayout` (null)
- [ ] The parsed localStorage object does NOT contain `currentRaw`, `isEditing`, or `dirtyPaths`

---

## Phase E — Sibling spec retargeting

### Task 12 — Retarget specs/sidebar-layout-preferences/TR.md and task-list.md to the new TanStack Store API
**Files:** `specs/sidebar-layout-preferences/TR.md`, `specs/sidebar-layout-preferences/task-list.md`
| **Size:** Medium (documentation only — no code changes)

The `sidebar-layout-preferences` spec was written against the old `StateManager` API.
Now that `state.ts` is deleted, those references are invalid. Update both files so the
feature can be implemented directly against TanStack Store without confusion or
double-implementation of schema changes.

**TR.md changes required:**

- **§2.2 "AppState (src/state.ts)"**: Change heading and all body text to target
  `src/store.ts`. The `AppState` interface is in `store.ts`, not `state.ts`. The
  `sidebarLayout` field is already present as a placeholder (`SidebarLayoutPlaceholder | null`);
  Task 1 of that spec should replace `SidebarLayoutPlaceholder | null` with the proper
  `SidebarLayoutState` type imported from `./sectionRegistry`.

- **§2.3 "PersistedState (src/state.ts)"**: Change to `src/store.ts`. The `PersistedState`
  interface is in `store.ts`. Add `sidebarLayout?: SidebarLayoutState` to that interface.

- **§2.4 "createDefaultState()"**: Change to reference `src/store.ts`'s `createDefaultState()`
  function. The import arc is `store.ts → sectionRegistry.ts` (for `defaultSidebarLayout()`).
  Note that this creates the only new arc into `store.ts` from within `src/`; verify it
  does not violate acyclicity (`sectionRegistry.ts` must not import from `store.ts` in
  return — it only provides a pure function).

- **§2.5 / §2.6 "StateManager.persist() / loadPersisted()"**: Replace entirely. The
  persistence layer is now `src/storePersistence.ts`. Task 2 for sidebar-layout becomes:
  "In `storePersistence.ts`'s `writePersisted()`, add `sidebarLayout: state.sidebarLayout`
  to the payload. In `hydrateFromLocalStorage()`, restore
  `sidebarLayout: persisted.sidebarLayout ?? defaultSidebarLayout()` with the same
  width-clamp fallback logic currently described in §2.6."

- **§3 "sectionRegistry.ts" imports**: Update to note that `SectionRegistryManager`'s
  reference to the state layer is via `appStore` (imported directly from `./store`), not
  via a `StateManager` constructor argument. All `state.getState()` calls in §3.3/§3.4
  become `appStore.state`; all `state.setState(...)` calls become
  `appStore.setState(s => ({ ...s, ... }))`.

- **§7 "app.ts Wiring Changes"**: Remove all `state.persist()` calls from the wiring
  code snippets in §7.3. Replace `state.setState({ sidebarLayout: ... }); state.persist()`
  with `appStore.setState(s => ({ ...s, sidebarLayout: ... }))`. The callback no longer
  needs to call persist explicitly.

- **§8 "Module Graph"**: Update `sectionRegistry.ts → store.ts` (not `state.ts`). The
  import arc notation changes from `state.ts → sectionRegistry.ts` to
  `store.ts → sectionRegistry.ts` (for `defaultSidebarLayout()`).

**task-list.md changes required:**

- **Header "Target files"**: Remove `src/state.ts`; add `src/store.ts` and
  `src/storePersistence.ts`.

- **Task 1 heading and body**: Change "Export new layout types from sectionRegistry.ts and
  import into src/state.ts" to "Replace SidebarLayoutPlaceholder with SidebarLayoutState
  in src/store.ts and src/storePersistence.ts". The task now:
  - Creates `sectionRegistry.ts` with types + `defaultSidebarLayout()` (same as before)
  - In `src/store.ts`: replaces `SidebarLayoutPlaceholder | null` with `SidebarLayoutState | null`;
    imports `SidebarLayoutState` and `defaultSidebarLayout` from `./sectionRegistry`;
    updates `createDefaultState()` to use `defaultSidebarLayout()`
  - Does NOT touch `AppState` interface field names (field already exists as placeholder)

- **Task 2 heading and body**: Change "Wire sidebarLayout into StateManager.persist() and
  loadPersisted()" to "Wire sidebarLayout into storePersistence.ts". The task now:
  - In `storePersistence.ts`'s `writePersisted()`: confirm `sidebarLayout` is already in
    the payload (it was added in the tanstack-store-migration); update its type annotation
    to `SidebarLayoutState | null`
  - In `hydrateFromLocalStorage()`: change the restore line from
    `sidebarLayout: persisted.sidebarLayout ?? null` to the clamped restoration described
    in the original TR.md §2.6 (with the `secondaryColumnWidth > 0` clamp)

- **Task 10 "Wire registry and secondary column into app.ts"**: Remove all `state.persist()`
  calls from the implementation instructions. Replace `state.setState(...)` instructions
  with `appStore.setState(s => ({ ...s, ... }))`. Remove the `state` import from the
  new imports list; confirm `appStore` is already imported in `app.ts`.

- **Sequencing note at top**: Update to note this spec's Task 1 now targets `src/store.ts`
  and `src/storePersistence.ts` (not `src/state.ts`); the `state.ts` file no longer exists.

**References:** `specs/tanstack-store-migration/FRS.md` §3.1, TR.md §2.1, §3
**Verify:** After updating both files, read them back to confirm no remaining references to
`StateManager`, `state.ts`, `state.getState()`, `state.setState()`, or `state.persist()`
exist in the sidebar-layout-preferences spec documents.
