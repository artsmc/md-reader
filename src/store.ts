/**
 * store.ts - Global application state via @tanstack/store.
 *
 * Replaces state.ts's StateManager class with a singleton Store<AppState>.
 * No imports from other src modules - this is a leaf dependency that every
 * other module may depend on.
 *
 * See specs/tanstack-store-migration/TR.md §2 for the originating spec.
 */

import { Store } from '@tanstack/store';
import { SidebarLayoutState, defaultSidebarLayout } from './sectionRegistry';

export type ViewMode = 'raw' | 'rendered';

/** In-memory application state shape. */
export interface AppState {
  currentPath: string | null;
  currentRaw: string | null;
  viewMode: ViewMode;
  expandedPaths: Set<string>;
  hiddenFolders: Set<string>;
  openTabs: string[];
  search: string;
  /** Per-tab scroll offsets, keyed by path - mirrors FileManager's in-memory map (see fileManager.ts). */
  scrollPositions: Record<string, number>;
  /** Active root directory. Empty string means "use server default". */
  rootDir: string;
  /** True while an edit session is active (Phase 18). Transient - NOT persisted. */
  isEditing: boolean;
  /** Paths with unsaved edits (Phase 18). Transient - NOT persisted (never serialized to localStorage). */
  dirtyPaths: Set<string>;
  /** Persisted sidebar section layout (sidebar-layout-preferences). */
  sidebarLayout: SidebarLayoutState | null;
}

/** Shape written to / read from localStorage (Sets become arrays). */
export interface PersistedState {
  expandedPaths?: string[];
  hiddenFolders?: string[];
  openTabs?: string[];
  currentPath?: string | null;
  viewMode?: ViewMode;
  search?: string;
  scrollPositions?: Record<string, number>;
  rootDir?: string;
  sidebarLayout?: SidebarLayoutState | null;
}

export const STORAGE_KEY = 'md-reader-state';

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
    sidebarLayout: defaultSidebarLayout(),
  };
}

export const appStore = new Store<AppState>(createDefaultState());
