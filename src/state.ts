/**
 * state.ts - Global application state & localStorage persistence.
 *
 * Extracted from public/app.js (lines 22-57). No imports from other src
 * modules - this is a leaf dependency that every other module may depend on.
 *
 * Module dependency graph (verified acyclic via `npm run type-check`; see
 * specs/FRS.md "Module Dependencies" for the originating spec):
 *
 *   domHelpers.ts   (root - no src imports)
 *   state.ts        (root - no src imports)
 *   fileManager.ts  -> state
 *   rendering.ts    -> state, domHelpers
 *   viewModes.ts    -> state, rendering
 *   searchManager.ts -> state, domHelpers
 *   copyPopover.ts  -> state, domHelpers
 *   app.ts (future) -> all of the above; no module imports from app.ts
 *
 * No circular imports exist between these modules.
 */

const STORAGE_KEY = 'md-reader-state';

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
}

/** Partial update accepted by `StateManager.setState`. */
export type StateDeltas = Partial<AppState>;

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
  };
}

/** Owns the in-memory AppState and its localStorage persistence. */
export class StateManager {
  private state: AppState = createDefaultState();

  /** Returns the current in-memory state. */
  getState(): AppState {
    return this.state;
  }

  /** Merges `delta` into the current state and returns the new state. */
  setState(delta: StateDeltas): AppState {
    this.state = { ...this.state, ...delta };
    return this.state;
  }

  /**
   * Reads persisted state from localStorage (if any), merges it over the
   * defaults, and adopts it as the current state. Returns the resulting
   * state. Falls back to defaults on missing/corrupt data.
   */
  loadPersisted(): AppState {
    const persisted = this.readPersisted();

    this.state = {
      currentPath: persisted.currentPath ?? null,
      currentRaw: null,
      viewMode: persisted.viewMode === 'raw' ? 'raw' : 'rendered',
      expandedPaths: new Set(persisted.expandedPaths ?? []),
      hiddenFolders: new Set(persisted.hiddenFolders ?? []),
      openTabs: Array.isArray(persisted.openTabs) ? [...persisted.openTabs] : [],
      search: persisted.search ?? '',
      scrollPositions: { ...persisted.scrollPositions },
      rootDir: persisted.rootDir ?? '',
      isEditing: false,
      dirtyPaths: new Set<string>(),
    };

    return this.state;
  }

  /**
   * Writes the current state to localStorage. Errors (quota exceeded,
   * private-mode restrictions, etc.) are swallowed - state simply won't
   * survive a reload.
   */
  persist(): void {
    try {
      const payload: PersistedState = {
        expandedPaths: Array.from(this.state.expandedPaths),
        hiddenFolders: Array.from(this.state.hiddenFolders),
        openTabs: this.state.openTabs,
        currentPath: this.state.currentPath,
        viewMode: this.state.viewMode,
        search: this.state.search,
        scrollPositions: this.state.scrollPositions,
        rootDir: this.state.rootDir,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // localStorage unavailable (private mode, quota, etc.) - ignore.
    }
  }

  private readPersisted(): PersistedState {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as PersistedState) : {};
    } catch {
      return {};
    }
  }
}
