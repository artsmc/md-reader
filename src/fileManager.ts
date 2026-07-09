/**
 * fileManager.ts - File I/O and tab management.
 *
 * Extracted from public/app.js (lines 476-567). Owns the tab content cache
 * and per-tab scroll positions, and syncs open tabs / current file into
 * StateManager. DOM rendering and scroll restoration remain the caller's
 * responsibility - this module never touches the DOM.
 *
 * Dependency graph: imports state.ts only (see state.ts header for the full graph).
 */
import { StateManager } from './state';

/** A single fetched file's content and load time (see FRS FileHandle). */
export interface FileHandle {
  path: string;
  content: string | null;
  loadedAt: number;
}

/** Owns file content caching, per-tab scroll positions, and open-tab state. */
export class FileManager {
  private readonly tabContentCache = new Map<string, string | null>();
  private readonly tabScrollPositions = new Map<string, number>();
  /** Per-tab file mtimes (ms) from GET /api/file, for conflict detection (Phase 18). */
  private readonly tabMtimes = new Map<string, number>();

  constructor(private readonly stateManager: StateManager) {}

  /**
   * Returns true if `path` is a synthetic ad-hoc tab path (format
   * `adhoc:<numericId>/<filename>`, e.g. `adhoc:42/report.md`), as opposed
   * to a real root-relative path, which never starts with `adhoc:`.
   */
  static isAdhocPath(path: string): boolean {
    return path.startsWith('adhoc:');
  }

  /**
   * Opens `path`: saves the previously active tab's scroll position (if
   * supplied), fetches+caches its content when not already cached, adds it
   * to `openTabs` if new, and updates `currentPath`/`currentRaw` in state.
   * Returns the resolved content, or null if the file was never loaded or
   * failed to load.
   */
  async openFile(path: string, previousScrollTop = 0): Promise<string | null> {
    const { currentPath, openTabs } = this.stateManager.getState();
    if (currentPath && currentPath !== path) {
      this.tabScrollPositions.set(currentPath, previousScrollTop);
    }

    const content = path.toLowerCase().endsWith('.md') ? await this.fetchAndCache(path) : null;
    const nextTabs = openTabs.includes(path) ? openTabs : [...openTabs, path];

    this.stateManager.setState({
      openTabs: nextTabs,
      currentPath: path,
      currentRaw: content,
    });

    return content;
  }

  /**
   * Opens an ad-hoc tab for `path` (see `isAdhocPath`) with `content`
   * already in hand (e.g. from a `FileReader` read) - synchronous, no
   * fetch. Mirrors `openFile()`'s state-update logic: saves the previously
   * active tab's scroll position, caches `content` under `path` (shared
   * with the markdown content cache so `getContent()` retrieves either),
   * adds `path` to `openTabs` if new, and updates `currentPath`/`currentRaw`
   * in state.
   */
  openAdhocFile(path: string, content: string, previousScrollTop = 0): void {
    const { currentPath, openTabs } = this.stateManager.getState();
    if (currentPath && currentPath !== path) {
      this.tabScrollPositions.set(currentPath, previousScrollTop);
    }

    this.tabContentCache.set(path, content);
    const nextTabs = openTabs.includes(path) ? openTabs : [...openTabs, path];

    this.stateManager.setState({
      openTabs: nextTabs,
      currentPath: path,
      currentRaw: content,
    });
  }

  /**
   * Closes the tab for `path`: purges its cache entry and scroll position,
   * and removes it from `openTabs`. If it was the active tab, falls back to
   * a neighboring tab (or null if none remain); the caller is responsible
   * for rendering whatever `currentPath` becomes.
   */
  closeTab(path: string): void {
    const { openTabs, currentPath } = this.stateManager.getState();
    const idx = openTabs.indexOf(path);
    if (idx === -1) return;

    const nextTabs = openTabs.filter((tab) => tab !== path);
    this.tabContentCache.delete(path);
    this.tabScrollPositions.delete(path);
    this.tabMtimes.delete(path);

    if (currentPath !== path) {
      this.stateManager.setState({ openTabs: nextTabs });
      return;
    }

    const fallback = nextTabs[Math.min(idx, nextTabs.length - 1)] ?? null;
    this.stateManager.setState({
      openTabs: nextTabs,
      currentPath: fallback,
      currentRaw: fallback ? this.getContent(fallback) : null,
    });
  }

  /** Returns cached content for `path`, or null if never loaded / load failed. */
  getContent(path: string): string | null {
    return this.tabContentCache.get(path) ?? null;
  }

  /** Returns the current list of open tab paths. */
  getAllTabs(): string[] {
    return this.stateManager.getState().openTabs;
  }

  /** Returns the saved scroll position for `path`, defaulting to 0. */
  getScrollPosition(path: string): number {
    return this.tabScrollPositions.get(path) ?? 0;
  }

  /** Records `top` as the current scroll position for `path` (e.g. from a live scroll listener, not just on tab switch). */
  setScrollPosition(path: string, top: number): void {
    this.tabScrollPositions.set(path, top);
  }

  /** Returns every known scroll position, keyed by path - for persisting across reloads (see state.ts's scrollPositions). */
  getAllScrollPositions(): Record<string, number> {
    return Object.fromEntries(this.tabScrollPositions);
  }

  /** Returns the last-known file mtime (ms) for `path`, or undefined if never fetched (Phase 18 conflict detection). */
  getMtime(path: string): number | undefined {
    return this.tabMtimes.get(path);
  }

  /** Records `ms` as the current file mtime for `path` (e.g. after a successful PUT /api/file). */
  setMtime(path: string, ms: number): void {
    this.tabMtimes.set(path, ms);
  }

  /** Overwrites the cached content for `path` (e.g. after a successful PUT /api/file save). */
  updateContent(path: string, content: string): void {
    this.tabContentCache.set(path, content);
  }

  /**
   * Clears all cached file content and scroll positions, except for ad-hoc
   * entries (see `isAdhocPath`), which must survive root switches since
   * ad-hoc content isn't re-fetchable from a root-relative API. Call this
   * when switching to a different root directory so stale paths are not
   * served from the old tree.
   */
  clearAll(): void {
    for (const key of this.tabContentCache.keys()) {
      if (!FileManager.isAdhocPath(key)) this.tabContentCache.delete(key);
    }
    for (const key of this.tabScrollPositions.keys()) {
      if (!FileManager.isAdhocPath(key)) this.tabScrollPositions.delete(key);
    }
    for (const key of this.tabMtimes.keys()) {
      if (!FileManager.isAdhocPath(key)) this.tabMtimes.delete(key);
    }
  }

  /**
   * Returns cached content for `path`, fetching from `/api/file` and caching
   * the result on a miss. Any fetch/parse failure (bad status or network
   * error) is swallowed and cached as null so callers can render a
   * "could not load" state instead of throwing.
   */
  private async fetchAndCache(path: string): Promise<string | null> {
    if (this.tabContentCache.has(path)) {
      return this.getContent(path);
    }

    let content: string | null;
    try {
      const res = await fetch('/api/file?path=' + encodeURIComponent(path));
      if (res.ok) {
        const data = (await res.json()) as { content: string; mtimeMs: number };
        content = data.content;
        // Defensive: mtimeMs only present once the A1 backend change lands (TR.md §1.1).
        if (typeof data.mtimeMs === 'number') this.tabMtimes.set(path, data.mtimeMs);
      } else {
        content = null;
      }
    } catch {
      content = null;
    }

    this.tabContentCache.set(path, content);
    return content;
  }
}
