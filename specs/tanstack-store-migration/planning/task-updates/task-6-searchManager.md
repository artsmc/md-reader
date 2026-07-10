# Task 6 Completion Report — searchManager.ts Migration

**Date:** 2026-07-10  
**Commit:** 042d561  
**Status:** COMPLETED

## Summary

Migrated `src/searchManager.ts` from StateManager to appStore. All type-check requirements met, critical Set mutation pattern correctly converted to immutable setState.

## Changes Made

### Imports
- Removed: `import type { StateManager } from './state'`
- Added: `import { appStore } from './store'`
- Updated doc comments: references from `state.ts` to `store.ts`

### Constructor (lines 66–69)
Removed `StateManager` parameter:
```typescript
// Before:
constructor(
  private readonly state: StateManager,
  private readonly els: SearchManagerElements,
  private readonly onNavigate: NavigateToFile,
)

// After:
constructor(
  private readonly els: SearchManagerElements,
  private readonly onNavigate: NavigateToFile,
)
```

### State Reads
- **Line 189:** `this.state.getState().hiddenFolders` → `appStore.state.hiddenFolders`

### Critical Mutation Pattern (lines 256–262)
Converted direct Set mutation + persist() to immutable setState:
```typescript
// Before:
const { expandedPaths } = this.state.getState();
expandAncestors(r.path, expandedPaths);
this.state.persist();

// After:
const expandedPaths = new Set(appStore.state.expandedPaths);
expandAncestors(r.path, expandedPaths);
appStore.setState(s => ({ ...s, expandedPaths }));
```

This pattern is critical because `expandAncestors()` mutates the Set in place (via `.add()`). TanStack Store does not fire notifications on in-place mutations, so we must:
1. Clone the store's Set before calling expandAncestors
2. Pass the cloned Set to expandAncestors (which mutates it in place)
3. Commit the mutated clone back via setState (which triggers subscribers and persistence)

## Verification

✓ `npm run type-check 2>&1 | grep searchManager.ts` returns no output  
✓ `src/searchManager.ts` no longer imports from `'./state'`  
✓ `src/searchManager.ts` imports `appStore` from `'./store'`  
✓ Commit created with exactly `src/searchManager.ts` staged  
✓ Commit message follows convention with Co-Authored-By trailer

## Notes

All three state access patterns in the file have been migrated:
1. Constructor parameter removed (2 parameters remaining)
2. `hiddenFolders` read in `searchContent()` method (line 189)
3. `expandedPaths` mutation in `buildResultItem()` click handler (lines 257–259)

The file is now ready for app.ts integration during Task 9. No downstream changes needed — other modules do not import from searchManager.ts.
