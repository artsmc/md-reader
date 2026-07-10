# Task 3 — Migrate fileManager.ts — Completed

**Date:** 2026-07-10
**Agent:** Claude Haiku 4.5
**Status:** ✅ Complete

---

## Summary

Migrated `src/fileManager.ts` from `StateManager` (old API) to `appStore` (TanStack Store API). All state reads and writes now go through the reactive store singleton.

---

## Changes Applied

### Import Migration
- **Removed:** `import { StateManager } from './state'`
- **Added:** `import { appStore } from './store'`

### Constructor and Fields
- **Removed:** `StateManager` constructor parameter
- **Removed:** `private readonly stateManager: StateManager` field
- **Result:** Constructor now has zero parameters: `constructor() {}`

### State Reads (3 locations)
All reads replaced with direct `appStore.state` access:
- `openFile()` line 46: `const { currentPath, openTabs } = appStore.state`
- `openAdhocFile()` line 73: `const { currentPath, openTabs } = appStore.state`
- `closeTab()` line 95: `const { openTabs, currentPath } = appStore.state`
- `getAllTabs()` line 124: `return appStore.state.openTabs`

### State Writes (4 locations)
All writes replaced with `appStore.setState(s => ({ ...s, ... }))` pattern:
1. **`openFile()`** (lines 54-58): 
   ```typescript
   appStore.setState(s => ({
     ...s,
     openTabs: nextTabs,
     currentPath: path,
     currentRaw: content,
   }));
   ```

2. **`openAdhocFile()`** (lines 81-85):
   ```typescript
   appStore.setState(s => ({
     ...s,
     openTabs: nextTabs,
     currentPath: path,
     currentRaw: content,
   }));
   ```

3. **`closeTab()` (branch: currentPath !== path)** (line 105):
   ```typescript
   appStore.setState(s => ({ ...s, openTabs: nextTabs }));
   ```

4. **`closeTab()` (branch: fallback to next tab)** (lines 110-114):
   ```typescript
   appStore.setState(s => ({
     ...s,
     openTabs: nextTabs,
     currentPath: fallback,
     currentRaw: fallback ? this.getContent(fallback) : null,
   }));
   ```

---

## Verification

✅ **Type check:** `npm run type-check 2>&1 | grep fileManager.ts` returns no output (zero errors in this file)
✅ **Import verified:** File now imports from `'./store'`, not `'./state'`
✅ **Constructor signature:** `FileManager` now instantiable with zero arguments (`new FileManager()`)
✅ **Commit:** `b799ed3` — single file staged, message format correct with Co-Authored-By trailer

---

## Diff Summary
- **Lines changed:** 18 insertions, 15 deletions
- **Files modified:** 1 (src/fileManager.ts)
- **Breaking changes for consumers:** YES — `FileManager` constructor no longer accepts a `StateManager` argument. All call sites (`src/app.ts`) must remove the argument.

---

## Notes for Next Tasks

- `src/app.ts` still calls `new FileManager(state)` with the old signature. This will fail at runtime once this change goes live — Task 9 (app.ts migration) will fix all constructor calls.
- The `npm run type-check` output will still show errors in other files (e.g., app.ts) due to the cascading signature change, but those are expected and outside the scope of Task 3.
- Module graph remains acyclic: `fileManager.ts → store.ts` (leaf).
