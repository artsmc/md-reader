# Task 1-2: store.ts and storePersistence.ts

## Task 1
- Installed `@tanstack/store` (v0.11.0).
- Created `src/store.ts` (75 lines) exporting `ViewMode`, `SidebarLayoutPlaceholder`,
  `AppState`, `PersistedState`, `STORAGE_KEY`, private `createDefaultState()`, and
  `appStore = new Store<AppState>(createDefaultState())`. Zero src/ imports.

## Task 2
- Created `src/storePersistence.ts` (81 lines) exporting `hydrateFromLocalStorage()` and
  `initPersistence()`, with private `writePersisted()` / `readPersisted()`. Imports only
  from `./store`.

## Deviation from literal spec snippet
`@tanstack/store` v0.11.0's `Store.subscribe()` returns a `Subscription` object
(`{ unsubscribe: () => void }`), not a bare unsubscribe function, contrary to the TR.md
§3.2 snippet which assigns the subscribe return value directly to a `() => void`-typed
return. Fixed by wrapping: `const subscription = appStore.subscribe(...); return () =>
subscription.unsubscribe();`. This satisfies the `initPersistence(): () => void` contract
without changing any documented behavior.

## Verification
- `npm run type-check` exits 0.
- `state.ts` untouched, still present, no consumer files touched.
