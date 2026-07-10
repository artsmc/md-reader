# TanStack Store Migration: Technical Requirements

**Feature:** `tanstack-store-migration`
**Date:** 2026-07-10
**References:** FRD.md (read first), FRS.md (functional spec), GS.md (test scenarios)

---

## 1. Package Installation

```bash
npm install @tanstack/store
```

Install only the core package. No framework adapters (React, Vue, Solid, etc.) and no
companion packages.

**TanStack Store core API surface used in this migration:**

| API | Description |
|---|---|
| `new Store<TState>(initialState)` | Creates a reactive store holding `TState` |
| `store.state` | Read current state snapshot (synchronous, no getter call needed) |
| `store.setState(updater: (prev: T) => T)` | Functional immutable update; notifies subscribers |
| `store.subscribe(listener: () => void)` | Registers a listener called after every state change; returns an unsubscribe function |

`derive()` is available but not required in this migration — no computed values are
introduced in this pass. Add them in future iterations as derived state needs emerge.

---

## 2. New Module: `src/store.ts`

**Responsibility:** Defines and exports the application state shape (`AppState`), the
default state factory, and the singleton `appStore` instance. Analogous to `state.ts`
today, but the class and manual persistence logic are removed. This is the new foundational
leaf dependency.

**Imports:** `@tanstack/store` only. Zero imports from other `src/` files.

**Estimated size:** ~90–110 lines.

### 2.1 AppState interface

```typescript
import { Store } from '@tanstack/store';

export type ViewMode = 'raw' | 'rendered';

/**
 * Placeholder for sidebar-layout-preferences feature.
 * When that spec lands, replace this type with `SidebarLayoutState`
 * imported from `./sectionRegistry`.
 */
export type SidebarLayoutPlaceholder = Record<string, unknown>;

export interface AppState {
  currentPath: string | null;
  currentRaw: string | null;
  viewMode: ViewMode;
  expandedPaths: Set<string>;
  hiddenFolders: Set<string>;
  openTabs: string[];
  search: string;
  scrollPositions: Record<string, number>;
  rootDir: string;
  /** Transient — not persisted. True while an edit session is active. */
  isEditing: boolean;
  /** Transient — not persisted. Paths with unsaved edits. */
  dirtyPaths: Set<string>;
  /** Persisted placeholder for sidebar-layout-preferences. null until that feature is implemented. */
  sidebarLayout: SidebarLayoutPlaceholder | null;
}
```

### 2.2 Default state factory

```typescript
function createDefaultState(): AppState {
  return {
    currentPath: null,
    currentRaw: null,
    viewMode: 'rendered',
    expandedPaths: new Set<string>(),
    hiddenFolders: new Set<string>(),
    openTabs: [],
    search: '',
    scrollPositions: {},
    rootDir: '',
    isEditing: false,
    dirtyPaths: new Set<string>(),
    sidebarLayout: null,
  };
}
```

### 2.3 Store export

```typescript
export const appStore = new Store<AppState>(createDefaultState());
```

This singleton is imported directly by every consumer module. There is exactly one
instance for the lifetime of the application, matching the behavior of the old
`StateManager` instance created in `app.ts`.

### 2.4 PersistedState type

Co-locate the persistence shape in `store.ts` since `storePersistence.ts` imports from
`store.ts` anyway:

```typescript
/** Shape written to / read from localStorage. Sets become arrays. */
export interface PersistedState {
  expandedPaths?: string[];
  hiddenFolders?: string[];
  openTabs?: string[];
  currentPath?: string | null;
  viewMode?: ViewMode;
  search?: string;
  scrollPositions?: Record<string, number>;
  rootDir?: string;
  sidebarLayout?: SidebarLayoutPlaceholder | null;
}

export const STORAGE_KEY = 'md-reader-state';
```

---

## 3. New Module: `src/storePersistence.ts`

**Responsibility:** Owns all interaction with `localStorage`. Provides hydration (read on
startup) and automatic write-on-change (subscribe to the store). This module replaces the
`persist()` and `loadPersisted()` methods of `StateManager`, and all the explicit
`state.persist()` calls scattered across consumer modules are removed.

**Imports:** `./store` only (within `src/`). Zero other `src/` imports.

**Estimated size:** ~60–75 lines.

### 3.1 hydrateFromLocalStorage()

Called once at app startup, before any consumer reads state. Reads from localStorage,
merges the persisted values over the default state, and calls `appStore.setState()` to
adopt the hydrated values.

```typescript
export function hydrateFromLocalStorage(): void {
  const persisted = readPersisted();  // private helper, see §3.3

  appStore.setState(() => ({
    currentPath: persisted.currentPath ?? null,
    currentRaw: null,                 // always rebuilt from network on load
    viewMode: persisted.viewMode === 'raw' ? 'raw' : 'rendered',
    expandedPaths: new Set(persisted.expandedPaths ?? []),
    hiddenFolders: new Set(persisted.hiddenFolders ?? []),
    openTabs: Array.isArray(persisted.openTabs) ? [...persisted.openTabs] : [],
    search: persisted.search ?? '',
    scrollPositions: { ...persisted.scrollPositions },
    rootDir: persisted.rootDir ?? '',
    isEditing: false,                 // transient; always reset on load
    dirtyPaths: new Set<string>(),    // transient; always reset on load
    sidebarLayout: persisted.sidebarLayout ?? null,
  }));
}
```

### 3.2 initPersistence()

Called once at app startup, after `hydrateFromLocalStorage()`. Subscribes to the store and
writes the persisted subset of state to localStorage on every state change.

```typescript
export function initPersistence(): () => void {
  const unsubscribe = appStore.subscribe(() => {
    writePersisted(appStore.state);
  });
  return unsubscribe;  // returned for cleanup if ever needed, but not called in practice
}
```

### 3.3 Private helpers

```typescript
function writePersisted(state: AppState): void {
  try {
    const payload: PersistedState = {
      expandedPaths: Array.from(state.expandedPaths),
      hiddenFolders: Array.from(state.hiddenFolders),
      openTabs: state.openTabs,
      currentPath: state.currentPath,
      viewMode: state.viewMode,
      search: state.search,
      scrollPositions: state.scrollPositions,
      rootDir: state.rootDir,
      sidebarLayout: state.sidebarLayout,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // localStorage unavailable (private mode, quota, etc.) — ignore.
  }
}

function readPersisted(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PersistedState) : {};
  } catch {
    return {};
  }
}
```

Both helpers use the "silent-catch + empty-fallback" pattern established throughout this
codebase. Do not change this to throw or log warnings.

### 3.4 Persistence write frequency

The subscribe listener fires synchronously after every `appStore.setState()` call. This
means writes happen more frequently than the old explicit-`persist()` pattern (which was
only called at deliberate save points). In practice the difference is negligible for a
single-user local tool: localStorage writes are fast, and the serialized state is small
(<4KB). If write frequency becomes a concern in a future iteration, add debouncing inside
`initPersistence()`. Do not add it speculatively now.

---

## 4. Consumer Module Migration Guide

All seven consumer modules follow the same transformation pattern. The differences are in
which fields they read and whether they write. No application logic changes — only the
state API calls are updated.

### 4.1 Constructor signature changes

Every module that accepted `StateManager` as a constructor argument is updated to remove
that argument. `app.ts` is updated to omit the `state` argument when constructing each
manager.

**Before:**
```typescript
constructor(private readonly state: StateManager, ...) {}
```

**After:**
```typescript
constructor(...) {}
// Uses appStore imported at the top of the module
```

For modules where the import was type-only (`import type { StateManager } from './state'`),
the import is simply removed (or replaced with `import { appStore } from './store'`).

### 4.2 fileManager.ts

**Import change:**
```typescript
// Remove: import { StateManager } from './state';
import { appStore } from './store';
```

**Read changes:**
```typescript
// Before:
const { currentPath, openTabs } = this.stateManager.getState();

// After:
const { currentPath, openTabs } = appStore.state;
```

**Write changes:**
```typescript
// Before:
this.stateManager.setState({ openTabs: nextTabs, currentPath: path, currentRaw: content });

// After:
appStore.setState(s => ({ ...s, openTabs: nextTabs, currentPath: path, currentRaw: content }));
```

### 4.3 rendering.ts

**Import change:**
```typescript
// Before: import type { StateManager, ViewMode } from './state';
import { appStore } from './store';
import type { ViewMode } from './store';
```

**Read change (the single state access in rendering.ts):**
```typescript
// Before:
const currentPath = (): string | null => this.stateManager.getState().currentPath;

// After:
const currentPath = (): string | null => appStore.state.currentPath;
```

Remove `stateManager` constructor parameter.

### 4.4 viewModes.ts

**Import change:**
```typescript
// Remove: import { StateManager } from './state';
import { appStore } from './store';
import type { ViewMode } from './store';
```

**Read changes:**
```typescript
// Before: this.state.getState().viewMode
// After: appStore.state.viewMode

// Before: this.state.getState().isEditing
// After: appStore.state.isEditing

// Before: this.state.getState().currentRaw
// After: appStore.state.currentRaw
```

**Write changes:**
```typescript
// Before:
this.state.setState({ viewMode: mode });
this.state.persist();

// After:
appStore.setState(s => ({ ...s, viewMode: mode }));
// persist() removed — automatic via subscription
```

### 4.5 searchManager.ts

**Import change:**
```typescript
// Before: import type { StateManager } from './state';
import { appStore } from './store';
```

**Read changes:**
```typescript
// Before: const { hiddenFolders } = this.state.getState();
// After: const { hiddenFolders } = appStore.state;

// Before: const { expandedPaths } = this.state.getState();
// After: const { expandedPaths } = appStore.state;
```

**Write changes (expandedPaths expansion on search result click):**
```typescript
// Before:
// state.getState().expandedPaths.add(ancestorPath); state.persist();
// After:
appStore.setState(s => ({ ...s, expandedPaths: new Set([...s.expandedPaths, ancestorPath]) }));
// persist() removed
```

### 4.6 copyPopover.ts

**Import change:**
```typescript
// Before: import type { StateManager } from './state';
import { appStore } from './store';
```

**Read changes:**
```typescript
// Before: const { viewMode, currentPath } = this.state.getState();
// After: const { viewMode, currentPath } = appStore.state;
```

Remove `state: StateManager` constructor parameter (or the type-only reference to it).

### 4.7 editManager.ts

This module has the most critical migration detail: the direct `Set` mutations.

**Import change:**
```typescript
// Remove: import { StateManager } from './state';
import { appStore } from './store';
```

**Read changes:**
```typescript
// Before: this.state.getState().currentPath
// After: appStore.state.currentPath

// Before: this.state.getState().dirtyPaths.has(path)
// After: appStore.state.dirtyPaths.has(path)

// Before: const { currentPath, viewMode } = this.state.getState();
// After: const { currentPath, viewMode } = appStore.state;
```

**Write changes — critical Set mutation fixes:**
```typescript
// Before:
this.state.getState().dirtyPaths.add(path);

// After:
appStore.setState(s => ({ ...s, dirtyPaths: new Set([...s.dirtyPaths, path]) }));

// Before:
this.state.getState().dirtyPaths.delete(path);

// After:
appStore.setState(s => {
  const next = new Set(s.dirtyPaths);
  next.delete(path);
  return { ...s, dirtyPaths: next };
});
```

**isEditing write changes:**
```typescript
// Before:
this.state.setState({ isEditing: true });
// After:
appStore.setState(s => ({ ...s, isEditing: true }));
```

### 4.8 app.ts

`app.ts` has the largest surface area (~50 individual `getState()`/`setState()` callsites).
Apply the same pattern uniformly:

**Import changes:**
```typescript
// Remove: import { StateManager } from './state';
import { appStore } from './store';
import { hydrateFromLocalStorage, initPersistence } from './storePersistence';
```

**Remove StateManager instantiation:**
```typescript
// Remove: const state = new StateManager();
// Remove: state.loadPersisted();
```

**Add at startup (replace loadPersisted call):**
```typescript
hydrateFromLocalStorage();
initPersistence();
```

**Read pattern (apply everywhere):**
```typescript
// Before: state.getState().someField
// After: appStore.state.someField

// Before: const { field1, field2 } = state.getState();
// After: const { field1, field2 } = appStore.state;
```

**Write pattern (apply everywhere):**
```typescript
// Before: state.setState({ field: value });
// After: appStore.setState(s => ({ ...s, field: value }));

// Before: state.setState({ field: value }); state.persist();
// After: appStore.setState(s => ({ ...s, field: value }));
// (persist is automatic; remove the state.persist() call)
```

**hiddenFolders.clear() fix:**
```typescript
// Before: state.getState().hiddenFolders.clear(); state.persist();
// After: appStore.setState(s => ({ ...s, hiddenFolders: new Set<string>() }));
```

**Constructor calls to remove the state argument:**
```typescript
// Before: new FileManager(state)
// After: new FileManager()

// Before: new RenderingEngine(state)
// After: new RenderingEngine()

// Before: new ViewModeManager(state, renderingEngine)
// After: new ViewModeManager(renderingEngine)

// Before: new SearchManager(state, domHelpers...)
// After: new SearchManager(domHelpers...)

// Before: new CopyPopoverManager(state, ...)
// After: new CopyPopoverManager(...)

// Before: new EditManager(state, fileManager, requestReload)
// After: new EditManager(fileManager, requestReload)
```

---

## 5. Module Size Compliance

Both new modules must stay within the ~150-line SRP budget per `CLAUDE.md`:

| Module | Projected lines | Status |
|---|---|---|
| `src/store.ts` | ~100 | Within budget |
| `src/storePersistence.ts` | ~70 | Within budget |

No existing module's line count should increase meaningfully — removing the constructor
parameter and replacing API calls is net-neutral to slightly shrinking in most cases.

---

## 6. Sequencing Notes

The acyclic graph constraint means consumers can be migrated in any order as long as
`store.ts` and `storePersistence.ts` are created first (they have no src/ dependencies).
Recommended order matches graph depth (leaves migrated before their dependents):

1. Create `store.ts` and `storePersistence.ts`
2. Migrate `fileManager.ts` (only imports store)
3. Migrate `rendering.ts` (only imports store, domHelpers, beautifulMermaid)
4. Migrate `viewModes.ts` (imports store, rendering)
5. Migrate `searchManager.ts` (imports store, domHelpers)
6. Migrate `copyPopover.ts` (imports store, domHelpers)
7. Migrate `editManager.ts` (imports store, fileManager, domHelpers, editorRaw)
8. Migrate `app.ts` (imports all)

After step 8: run `grep -r "from './state'" src/` — must produce no output. Then delete
`src/state.ts`. Run the full quality gate.

---

## 7. Backend Scope

Zero changes to `server.js` or any backend file. This migration is entirely in the
TypeScript frontend (`src/`).

---

## 8. Risk Register

| Risk | Mitigation |
|---|---|
| Direct `Set` mutation in `editManager.ts` and `app.ts` bypasses TanStack Store reactivity | FRS.md §2.6/§2.7 explicitly enumerates each mutation site; TR §4.7/§4.8 provides the correct immutable replacement pattern |
| Persistence writes more frequently than before (every setState vs. deliberate persist() calls) | Acceptable for a local single-user tool; localStorage writes on small JSON are imperceptible |
| A stale `from './state'` import left in one file breaks the build after state.ts is deleted | task-list.md includes an explicit grep-and-verify task before deletion |
| The acyclic graph is violated if storePersistence.ts imports from a manager | storePersistence.ts must only import from `./store` within src/; enforce via type-check |
| sidebar-layout-preferences spec implements against the old StateManager API | The final task of this migration retargets that spec; it must not be implemented before this migration lands |
