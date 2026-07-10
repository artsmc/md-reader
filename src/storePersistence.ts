/**
 * storePersistence.ts - localStorage persistence for appStore.
 *
 * Replaces StateManager.persist()/loadPersisted() from state.ts. Owns all
 * interaction with localStorage: hydration on startup and automatic
 * write-on-change via subscription.
 *
 * See specs/tanstack-store-migration/TR.md §3 for the originating spec.
 */

import { appStore, STORAGE_KEY } from './store';
import type { AppState, PersistedState } from './store';
import { defaultSidebarLayout } from './sectionRegistry';

/**
 * Reads persisted state from localStorage (if any), merges it over the
 * defaults, and adopts it as the current store state. Call once at app
 * startup, before any consumer reads state.
 */
export function hydrateFromLocalStorage(): void {
  const persisted = readPersisted();

  appStore.setState(() => ({
    currentPath: persisted.currentPath ?? null,
    currentRaw: null, // always rebuilt from network on load
    viewMode: persisted.viewMode === 'raw' ? 'raw' : 'rendered',
    expandedPaths: new Set(persisted.expandedPaths ?? []),
    hiddenFolders: new Set(persisted.hiddenFolders ?? []),
    openTabs: Array.isArray(persisted.openTabs) ? [...persisted.openTabs] : [],
    search: persisted.search ?? '',
    scrollPositions: { ...persisted.scrollPositions },
    rootDir: persisted.rootDir ?? '',
    isEditing: false, // transient; always reset on load
    dirtyPaths: new Set<string>(), // transient; always reset on load
    sidebarLayout: persisted.sidebarLayout
      ? {
          ...persisted.sidebarLayout,
          secondaryColumnWidth: persisted.sidebarLayout.secondaryColumnWidth > 0
            ? persisted.sidebarLayout.secondaryColumnWidth
            : 280,
        }
      : defaultSidebarLayout(),
  }));
}

/**
 * Subscribes to the store and writes the persisted subset of state to
 * localStorage on every state change. Call once at app startup, after
 * `hydrateFromLocalStorage()`. Returns the unsubscribe function.
 */
export function initPersistence(): () => void {
  const subscription = appStore.subscribe(() => {
    writePersisted(appStore.state);
  });
  return () => subscription.unsubscribe(); // returned for cleanup if ever needed, but not called in practice
}

/**
 * Writes the current state to localStorage. Errors (quota exceeded,
 * private-mode restrictions, etc.) are swallowed - state simply won't
 * survive a reload.
 */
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
    // localStorage unavailable (private mode, quota, etc.) - ignore.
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
