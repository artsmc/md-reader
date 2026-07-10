# Task 9 — Migrate src/app.ts to appStore — completion notes

## Import block
- Removed `import { StateManager } from './state'`.
- Added `import { appStore } from './store'` and
  `import { hydrateFromLocalStorage, initPersistence } from './storePersistence'`.

## Instantiation
- Removed `const state = new StateManager(); state.loadPersisted();`.
- Replaced with `hydrateFromLocalStorage(); initPersistence();` at the same call site
  (right before `const fileManager = new FileManager();`).

## Manager constructor calls updated
- `new FileManager()` (was `new FileManager(state)`)
- `new RenderingEngine()` (was `new RenderingEngine(state)`)
- `new ViewModeManager(renderingEngine)` (was `new ViewModeManager(state, renderingEngine)`)
- `new SearchManager({ treeEl, contentMatchesEl }, navigateToFile)` (was
  `new SearchManager(state, { treeEl, contentMatchesEl }, navigateToFile)`)
- `new CopyPopoverManager({ contentEl, scrollEl: mainEl }, { ... })` (was
  `new CopyPopoverManager(state, { contentEl, scrollEl: mainEl }, { ... })`)
- `new EditManager(fileManager, reloadFileFromDisk)` (was
  `new EditManager(state, fileManager, reloadFileFromDisk)`)

## Reads / writes
- All `state.getState()` occurrences converted to `appStore.state` via a global
  substitution (`sed 's/state\.getState()/appStore.state/g'`), verified safe because every
  occurrence was a plain property read or destructure.
- Every `state.setState({...})` call site converted individually to
  `appStore.setState(s => ({ ...s, ... }))`, preserving all field values passed.
- All `state.persist()` calls removed (persistence is now automatic via
  `storePersistence.ts`'s subscription, wired once via `initPersistence()`).

## persistState() helper (migrated first, per task-list instructions)
Before:
```ts
function persistState(): void {
  state.setState({ scrollPositions: fileManager.getAllScrollPositions() });
  state.persist();
}
```
After:
```ts
function persistState(): void {
  appStore.setState((s) => ({ ...s, scrollPositions: fileManager.getAllScrollPositions() }));
}
```

## The 6 Set-mutation sites

1. **Tree node expand/collapse click handler** (`renderTree`'s per-dir-node `label`
   click listener) — wrapped the add/delete pair in a setState updater that clones
   `s.expandedPaths` first:
   ```ts
   appStore.setState((s) => {
     const expandedPaths = new Set(s.expandedPaths);
     if (wasCollapsed) expandedPaths.add(node.path);
     else expandedPaths.delete(node.path);
     return { ...s, expandedPaths };
   });
   ```

2. **Folder-filter checkbox `change` handler** (`renderFolderFilterPanel`) — same pattern,
   cloning `s.hiddenFolders`.

3. **`filter-select-all` click handler** — replaced `appStore.state.hiddenFolders.clear()`
   (an in-place mutation of the live store Set) with
   `appStore.setState((s) => ({ ...s, hiddenFolders: new Set<string>() }))`.

4. **`filter-select-none` click handler** — cloned `s.hiddenFolders` inside the updater and
   looped `lastTreeJson.tree` to add every dir path. Hit one wrinkle not spelled out
   verbatim in the task-list: TS's null-narrowing of `lastTreeJson` (a `let`, captured by
   the nested arrow) doesn't survive across the closure boundary, so `for (const node of
   lastTreeJson.tree)` inside the updater raised `TS18047 'lastTreeJson' is possibly
   'null'`. Fixed by hoisting `const tree = lastTreeJson.tree;` right after the existing
   `if (!lastTreeJson) return;` guard, then iterating `tree` inside the updater instead of
   `lastTreeJson.tree` directly. This is a mechanical consequence of the closure, not a
   logic change — flagging in case a different agent hits the identical TS18047 elsewhere.

5. **`navigateToFile`'s auto-unhide + `expandAncestors` call** — split into two
   independent updates: `hiddenFolders.delete(topLevel)` wrapped in its own setState (clone
   + delete + return), followed by `const expandedPaths = new Set(appStore.state.expandedPaths);
   expandAncestors(path, expandedPaths); appStore.setState((s) => ({ ...s, expandedPaths }));`
   — exactly matching the task-list's before/after.

6. **`toolbarPathEl` "reveal in folder tree" click handler** — same clone-before-mutate
   pattern for its `expandAncestors` call:
   ```ts
   const { currentPath } = appStore.state;
   if (!currentPath) return;
   const expandedPaths = new Set(appStore.state.expandedPaths);
   expandAncestors(currentPath, expandedPaths);
   appStore.setState((s) => ({ ...s, expandedPaths }));
   persistState();
   ```

All 6 sites keep their original non-state side effects (`persistState()`,
`applyTreeFilters()`, `reapplySearchAndActive()`, `renderFolderFilterPanel()`) in the same
order as before — only the Set-mutation shape changed.

## Other setState call sites migrated (outside the "6 mutation sites" list, but still
required by the "state writes — apply uniformly" instruction)
- `reloadFileFromDisk`'s `currentRaw` update.
- `resetStateForRootChange`'s big multi-field reset (rootDir/openTabs/currentPath/
  currentRaw/search/expandedPaths/hiddenFolders/scrollPositions/dirtyPaths).
- Search input handler's `search` field update.
- `rehydrateAdhocTabs`'s three setState branches (valid ad-hoc restore, 404 fallback,
  tree-based passthrough).
- `init()`'s two `rootDir: ''` resets (POST-`/api/root` failure and network-error catch).

## Verification
- `npm run type-check` — zero errors reported for `src/app.ts` (confirmed by
  `npm run type-check 2>&1 | grep app.ts` returning empty after the `lastTreeJson`/`tree`
  fix above). Other `src/*.ts` files may still show errors from not-yet-migrated
  consumer constructors — out of scope per task instructions.
- `npm run lint` — clean for `src/app.ts`.
- Grep confirms: no `from './state'` import remains in `app.ts`; no bare `state.` token
  remains outside comments and `appStore.state`; all 4 literal `.add(`/`.delete(`/`.clear(`
  call sites on expandedPaths/hiddenFolders are inside `appStore.setState` updater
  callbacks operating on cloned Sets; both `expandAncestors(...)` call sites clone
  `appStore.state.expandedPaths` into a local `Set` before calling, then commit the clone
  via `appStore.setState`.

## Ambiguity / risk notes
- No consumer constructor signature had to be guessed — all six were given explicitly in
  the task-list's "Update all manager constructor calls" bullet list and used verbatim.
- The one genuine surprise was the TS18047 closure-narrowing issue in mutation site 4,
  not called out in the task-list's before/after snippet (which doesn't hit it because it
  never actually compiled it against strict TS). Resolved locally with a one-line hoist;
  does not change behavior.
- `git status` before commit showed only `src/app.ts` modified in `src/` (plus this
  untracked planning file, which is not staged) — no other consumer files were touched.
