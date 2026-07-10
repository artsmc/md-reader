# System Changes — tanstack-store-migration

Single-app change (md-reader frontend, `src/`). No cross-app impact — this repo
has no sibling API/Web/Mastra apps; it is a standalone local tool.

## Created

| File | Impact | Notes |
|---|---|---|
| `src/store.ts` | HIGH | New foundational module — `AppState`, `PersistedState`, `appStore` (TanStack `Store<AppState>`). Zero `src/` imports. |
| `src/storePersistence.ts` | HIGH | New foundational module — `hydrateFromLocalStorage()`, `initPersistence()`. Imports only `./store`. |

## Modified

| File | Impact | Notes |
|---|---|---|
| `package.json` / `package-lock.json` | MEDIUM | `npm install @tanstack/store` — first new runtime dependency added under the repo's "no new deps unless explicitly authorized" rule (explicitly authorized for this feature). |
| `src/fileManager.ts` | MEDIUM | Drop `StateManager` constructor arg, migrate to `appStore`. |
| `src/rendering.ts` | MEDIUM | Same. |
| `src/viewModes.ts` | MEDIUM | Same. |
| `src/searchManager.ts` | MEDIUM | Same. |
| `src/copyPopover.ts` | MEDIUM | Same. |
| `src/editManager.ts` | MEDIUM | Same, plus immutable `dirtyPaths` Set-mutation fix. |
| `src/app.ts` | HIGH | Largest surface: all manager constructor calls, all state reads/writes, `persistState()` helper, and 6 direct Set-mutation sites (`expandedPaths`/`hiddenFolders`, including 2 `expandAncestors` call sites that mutate their Set argument in place). |

## Deleted

| File | Impact | Notes |
|---|---|---|
| `src/state.ts` | HIGH | Deleted only after Task 10 confirms zero remaining imports. |

## Documentation (already committed ahead of execution)

`specs/sidebar-layout-preferences/TR.md` and `task-list.md` were retargeted from
the old `StateManager` API to the new store API during spec authoring — no
further doc changes expected from this execution run; Task 12 is a
verification-only spot-check.

## Cross-app impacts

None — single-app repo, no API/Web/Mastra/Microsandbox boundary to cross.
