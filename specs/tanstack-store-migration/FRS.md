# TanStack Store Migration: Functional Requirement Specification

**Feature:** `tanstack-store-migration`
**Date:** 2026-07-10
**References:** FRD.md (read first), TR.md (implementation detail), GS.md (test scenarios)

---

## 1. Current StateManager API (Baseline for Migration)

The following documents the actual public API of `src/state.ts` as it exists today. Every
consumer's migration must account for all items in this section.

### 1.1 AppState interface fields

| Field | Type | Persisted | Notes |
|---|---|---|---|
| `currentPath` | `string \| null` | Yes | Active open file path |
| `currentRaw` | `string \| null` | No | Raw markdown of active file; rebuilt on reload |
| `viewMode` | `'raw' \| 'rendered'` | Yes | Current render mode |
| `expandedPaths` | `Set<string>` | Yes (as array) | Expanded tree nodes |
| `hiddenFolders` | `Set<string>` | Yes (as array) | Hidden sidebar folders |
| `openTabs` | `string[]` | Yes | Tab bar order |
| `search` | `string` | Yes | Search field value |
| `scrollPositions` | `Record<string, number>` | Yes | Per-path scroll offsets |
| `rootDir` | `string` | Yes | Active root directory; `''` = server default |
| `isEditing` | `boolean` | No (transient) | Edit mode active flag |
| `dirtyPaths` | `Set<string>` | No (transient) | Paths with unsaved edits |

### 1.2 StateManager public methods

| Method | Signature | Description |
|---|---|---|
| `getState()` | `() => AppState` | Returns current in-memory state snapshot |
| `setState()` | `(delta: Partial<AppState>) => AppState` | Shallow-merges delta and returns new state |
| `persist()` | `() => void` | Writes persisted fields to localStorage (silent on error) |
| `loadPersisted()` | `() => AppState` | Reads from localStorage, hydrates state, returns it |

### 1.3 PersistedState shape (what is written to localStorage)

Key: `md-reader-state`. JSON-serialized object with these optional fields:
`expandedPaths` (string[]), `hiddenFolders` (string[]), `openTabs` (string[]),
`currentPath` (string | null), `viewMode` ('raw' | 'rendered'), `search` (string),
`scrollPositions` (Record<string, number>), `rootDir` (string).

---

## 2. Consumer Module Inventory

The following seven modules import from `./state`. Each is catalogued with its specific
state reads and writes so the per-file migration task can be sized accurately.

### 2.1 `src/fileManager.ts`

**State reads:**
- `getState().currentPath` — to save scroll position of the tab being left (in `openFile`, `openAdhocFile`, `closeTab`)
- `getState().openTabs` — to check if path is already open; to compute fallback on close

**State writes:**
- `setState({ openTabs, currentPath, currentRaw })` — after opening or closing a tab

**Calls persist:** No (persistence is caller's responsibility at the `app.ts` level for tab operations)

**Note:** `fileManager.ts` receives `StateManager` as a constructor argument.

### 2.2 `src/rendering.ts`

**State reads:**
- `getState().currentPath` — accessed via a lazy closure inside the `marked` link renderer to annotate copy-as-markdown links with their file path

**State writes:** None

**Calls persist:** No

**Note:** `rendering.ts` receives `StateManager` as a constructor argument. The import is `import type { StateManager, ViewMode } from './state'` — a type-only import.

### 2.3 `src/viewModes.ts`

**State reads:**
- `getState().viewMode` — to initialize toggle button state
- `getState().isEditing` — to guard against mode switches during active edit
- `getState().currentRaw` — to re-render content when mode changes

**State writes:**
- `setState({ viewMode: mode })`

**Calls persist:** Yes — `this.state.persist()` after setting `viewMode`

### 2.4 `src/searchManager.ts`

**State reads:**
- `getState().hiddenFolders` — used by tree-filter logic when searching
- `getState().expandedPaths` — expanded when search result is selected

**State writes:**
- Mutates `expandedPaths` Set directly via `state.persist()` after expanding

**Calls persist:** Yes — after updating `expandedPaths`

**Note:** `searchManager.ts` receives `StateManager` via constructor. Import is `import type { StateManager } from './state'`.

### 2.5 `src/copyPopover.ts`

**State reads:**
- `getState().viewMode` — to determine whether to show AI actions in the selection menu
- `getState().currentPath` — to associate selected text with the active file

**State writes:** None

**Calls persist:** No

**Note:** Import is `import type { StateManager } from './state'`. Minimal consumer — effectively reads two fields.

### 2.6 `src/editManager.ts`

**State reads:**
- `getState().currentPath` — multiple callsites throughout save/cancel/conflict logic
- `getState().dirtyPaths` — `.has(path)` check in `isDirty()`
- `getState().viewMode` — to determine which edit submode to enter
- `getState().isEditing` — guards (implicit, checked by viewModes.ts)

**State writes:**
- `setState({ isEditing: true })` — on entering edit mode
- `setState({ isEditing: false })` — on exiting edit mode
- `getState().dirtyPaths.add(path)` — **direct Set mutation** (critical migration point)
- `getState().dirtyPaths.delete(path)` — **direct Set mutation** (critical migration point)

**Calls persist:** No (transient fields; never persisted)

**Critical note:** `editManager.ts` mutates the `dirtyPaths` Set in place via
`getState().dirtyPaths.add(path)`. With TanStack Store this pattern does not trigger
any subscriber notifications. The migration must replace direct Set mutation with an
immutable `setState` update that produces a new Set.

### 2.7 `src/app.ts`

The heaviest consumer. Reads and writes occur throughout the ~1750-line module.

**State reads (partial list of field accesses):**
- `rootDir`, `currentPath`, `currentRaw`, `viewMode`, `openTabs`, `expandedPaths`,
  `hiddenFolders`, `search`, `scrollPositions`, `dirtyPaths` — all fields except
  `isEditing` and `sidebarLayout` are read at some callsite in `app.ts`

**State writes:**
- `setState({ currentRaw })` — after fetching new file content
- `setState({ scrollPositions })` — on scroll commit
- `setState({ search })` — on search input
- `setState({ openTabs, currentPath, currentRaw })` — on tab/root changes
- `setState({ rootDir })` — on root directory switch
- `setState({ rootDir: '' })` — on root reset
- Mutation of `hiddenFolders` Set via `getState().hiddenFolders.clear()` and indirect
  mutations — **same direct mutation pitfall as editManager**
- Mutation of `expandedPaths` Set via spread/direct access

**Calls persist:** Yes — `state.persist()` at scroll commit, root change, and tab operations

**Calls loadPersisted:** Yes — once at startup: `state.loadPersisted()`

---

## 3. New State Layer Specification

### 3.1 New AppState interface (src/store.ts)

The new `AppState` is identical to the current one with two additions:

1. `sidebarLayout` field is added as a persisted placeholder (see §3.3).
2. The `PersistedState` interface is co-located in `store.ts`.

```
AppState {
  currentPath: string | null
  currentRaw: string | null
  viewMode: 'raw' | 'rendered'
  expandedPaths: Set<string>
  hiddenFolders: Set<string>
  openTabs: string[]
  search: string
  scrollPositions: Record<string, number>
  rootDir: string
  isEditing: boolean
  dirtyPaths: Set<string>
  sidebarLayout: SidebarLayoutPlaceholder | null   // placeholder for sidebar-layout-preferences
}
```

`SidebarLayoutPlaceholder` is defined in `store.ts` as `Record<string, unknown>` with a
JSDoc comment directing implementors to replace it with `SidebarLayoutState` from
`sectionRegistry.ts` when the sidebar-layout feature lands. This reserves the schema
field without pre-building the feature.

### 3.2 Read API migration mapping

| Old (StateManager) | New (TanStack Store) |
|---|---|
| `state.getState()` | `appStore.state` |
| `state.getState().someField` | `appStore.state.someField` |

### 3.3 Write API migration mapping

| Old (StateManager) | New (TanStack Store) |
|---|---|
| `state.setState({ field: value })` | `appStore.setState(s => ({ ...s, field: value }))` |
| `state.getState().dirtyPaths.add(p)` | `appStore.setState(s => ({ ...s, dirtyPaths: new Set([...s.dirtyPaths, p]) }))` |
| `state.getState().dirtyPaths.delete(p)` | `appStore.setState(s => { const d = new Set(s.dirtyPaths); d.delete(p); return { ...s, dirtyPaths: d }; })` |
| `state.getState().hiddenFolders.clear()` | `appStore.setState(s => ({ ...s, hiddenFolders: new Set() }))` |
| `state.persist()` | **Removed** — persistence is automatic via the store subscription |
| `state.loadPersisted()` | `hydrateFromLocalStorage()` from `storePersistence.ts` |

### 3.4 Persistence behavior

The new persistence layer must exactly preserve the current behavior:

- **Storage key:** `md-reader-state` (unchanged)
- **Serialized fields:** same set as today — `expandedPaths` (array), `hiddenFolders` (array),
  `openTabs`, `currentPath`, `viewMode`, `search`, `scrollPositions`, `rootDir`, plus the
  new `sidebarLayout` field (serialized as-is; null if not set)
- **Excluded from serialization:** `currentRaw`, `isEditing`, `dirtyPaths`
- **Set round-trip:** `expandedPaths` and `hiddenFolders` are stored as `string[]` in
  localStorage; on hydration they are reconstructed as `new Set(array)`
- **Error handling:** both read and write are wrapped in `try/catch`; errors are silently
  swallowed (same "silent-catch + empty-fallback" pattern used throughout this codebase)
- **Write trigger:** the persistence subscriber fires on every store state change; it
  serializes only the persisted fields and calls `localStorage.setItem`
- **Hydration:** called once at startup before any module reads state; merges persisted
  values over the default state

### 3.5 Constructor injection vs. direct import

The current pattern passes `StateManager` as a constructor argument to each module. After
migration, all modules import `appStore` directly from `./store`. Constructor signatures
that accepted `StateManager` are updated to remove that parameter. `app.ts` is updated
accordingly when constructing each manager.

This is a deliberate choice: the store is a module-level singleton (analogous to how
`state.ts` was always instantiated exactly once in `app.ts` and passed everywhere). Direct
import eliminates boilerplate without sacrificing any meaningful encapsulation, given this
project has no test suite.

---

## 4. Module Graph Impact

The new dependency graph (additions shown):

```
domHelpers.ts       (no src imports - unchanged)
store.ts            (no src imports - new leaf, replaces state.ts)
storePersistence.ts → store.ts (new)
fileManager.ts      → store.ts (was → state.ts)
rendering.ts        → store.ts, domHelpers.ts, beautifulMermaid.ts
viewModes.ts        → store.ts, rendering.ts
searchManager.ts    → store.ts, domHelpers.ts
copyPopover.ts      → store.ts, domHelpers.ts
editManager.ts      → store.ts, fileManager.ts, domHelpers.ts, editorRaw.ts
app.ts              → store.ts, storePersistence.ts, + all other modules (unchanged)
```

`state.ts` is deleted. No module may import from `app.ts` (acyclicity rule unchanged).

---

## 5. Per-Module Migration Summary

| Module | Effort | Key changes |
|---|---|---|
| `fileManager.ts` | Small | Remove constructor arg; replace `getState()`/`setState()` calls |
| `rendering.ts` | Small | Remove constructor arg; replace one `getState().currentPath` closure |
| `viewModes.ts` | Small | Remove constructor arg; replace reads/writes; remove `persist()` call |
| `searchManager.ts` | Small | Remove constructor arg; replace reads; remove `persist()` call |
| `copyPopover.ts` | Small | Remove constructor arg; replace two field reads |
| `editManager.ts` | Medium | Remove constructor arg; replace reads/writes; fix Set mutations for `dirtyPaths` |
| `app.ts` | Large | Remove `StateManager` import/instantiation; replace all `getState()`/`setState()`/`persist()` calls throughout; call `hydrateFromLocalStorage()` at startup |

---

## 6. Verification Checklist

After migration is complete, verify all of the following manually in a browser:

- [ ] Page loads without console errors
- [ ] Opening a file opens it in the tab bar and renders it
- [ ] Switching raw/rendered mode persists after reload
- [ ] Expanding/collapsing sidebar tree nodes persists after reload
- [ ] Hiding/showing folders via the folder filter persists after reload
- [ ] Search input value persists after reload
- [ ] Scroll position is restored when switching tabs
- [ ] Root directory change works and persists
- [ ] Edit mode entry and exit work without console errors
- [ ] Dirty path tracking (unsaved indicator on tabs) works correctly
- [ ] `JSON.parse(localStorage.getItem('md-reader-state'))` contains the expected fields
- [ ] `localStorage.getItem('md-reader-state')` does NOT contain `currentRaw`, `isEditing`, or `dirtyPaths`
- [ ] No remaining `from './state'` imports: `grep -r "from './state'" src/` returns nothing
