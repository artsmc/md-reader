/**
 * searchManager.ts - Sidebar tree filter & cross-file content search.
 *
 * Extracted from public/app.js (lines 701-801). Owns the #content-matches
 * panel and the debounced /api/search round trip; the tree-filter recursion
 * itself lives in domHelpers.filterList so it can be shared with the folder
 * visibility panel.
 *
 * Dependency graph: imports state.ts and domHelpers.ts (rendering.ts is an
 * allowed dependency per specs/FRS.md but is unused here). See state.ts
 * header for the full graph.
 */
import type { StateManager } from './state';
import { expandAncestors, filterList } from './domHelpers';

export interface SearchResult {
  path: string;
  snippet: string;
}

/** A search result tagged with the root it was found under (multi-root mode). */
export interface MultiSearchResult extends SearchResult {
  root: string;
}

interface SearchResponse {
  results: SearchResult[];
  truncated: boolean;
}

interface MultiSearchResponse {
  query: string;
  results: MultiSearchResult[];
  truncated: boolean;
}

/** DOM handles SearchManager needs; owned/queried by the caller (app.ts). */
export interface SearchManagerElements {
  treeEl: HTMLElement;
  contentMatchesEl: HTMLElement;
}

/**
 * Invoked when a content-match result is clicked and the file should open.
 * `root` is present for multi-root results and lets the caller switch root
 * first if the result came from a different one than is currently active.
 */
export type NavigateToFile = (path: string, root?: string) => void | Promise<void>;

/** Which endpoint the content-search panel targets. */
type SearchScope = 'project' | 'pinned-recent';

const MIN_QUERY_LENGTH = 2;
const CONTENT_SEARCH_DEBOUNCE_MS = 300;
const DIR_PINS_KEY = 'md-reader-dir-pins';
const DIR_HISTORY_KEY = 'md-reader-dir-history';

/** Coordinates the sidebar name filter and the debounced content search panel. */
export class SearchManager {
  private contentSearchTimer: ReturnType<typeof setTimeout> | null = null;
  private contentSearchAbort: AbortController | null = null;
  /** Defaults to "This project" every time the search UI is (re)created; never persisted. */
  private scope: SearchScope = 'project';
  private lastQuery = '';

  constructor(
    private readonly state: StateManager,
    private readonly els: SearchManagerElements,
    private readonly onNavigate: NavigateToFile,
  ) {
    this.initScopeToggle();
  }

  /**
   * Builds the "This project" / "Pinned + Recent" toggle and inserts it
   * immediately before the content-matches panel. Purely additive UI - does
   * not touch the existing search input or its wiring.
   */
  private initScopeToggle(): void {
    const { contentMatchesEl } = this.els;
    const parent = contentMatchesEl.parentElement;
    if (!parent) return;

    const toggle = document.createElement('div');
    toggle.className = 'search-scope-toggle';

    const projectBtn = document.createElement('button');
    projectBtn.type = 'button';
    projectBtn.className = 'search-scope-btn is-active';
    projectBtn.textContent = 'This project';

    const pinnedBtn = document.createElement('button');
    pinnedBtn.type = 'button';
    pinnedBtn.className = 'search-scope-btn';
    pinnedBtn.textContent = 'Pinned + Recent';

    const setScope = (scope: SearchScope): void => {
      if (this.scope === scope) return;
      this.scope = scope;
      projectBtn.classList.toggle('is-active', scope === 'project');
      pinnedBtn.classList.toggle('is-active', scope === 'pinned-recent');
      void this.searchContent(this.lastQuery);
    };

    projectBtn.addEventListener('click', () => setScope('project'));
    pinnedBtn.addEventListener('click', () => setScope('pinned-recent'));

    toggle.appendChild(projectBtn);
    toggle.appendChild(pinnedBtn);
    parent.insertBefore(toggle, contentMatchesEl);
  }

  /**
   * Reads pinned + recent directories from localStorage (same keys/pattern
   * DirPickerManager uses: silent-catch on parse failure, Array.isArray
   * guard, [] fallback) and returns the deduplicated union, pins first, in
   * the order they were stored - this order also drives result-group order.
   */
  private readCombinedRoots(): string[] {
    const readList = (key: string): string[] => {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        // localStorage unavailable (private mode, quota, etc.) - ignore
        return [];
      }
    };

    const pins = readList(DIR_PINS_KEY);
    const history = readList(DIR_HISTORY_KEY);
    const seen = new Set<string>();
    const combined: string[] = [];
    for (const dir of [...pins, ...history]) {
      if (!seen.has(dir)) {
        seen.add(dir);
        combined.push(dir);
      }
    }
    return combined;
  }

  /** Recursively shows/hides tree nodes by name match, expanding directories that match. */
  filterTree(query: string): void {
    const listEl = this.els.treeEl.querySelector<HTMLElement>(':scope > .tree-list');
    if (listEl) filterList(listEl, query.trim().toLowerCase());
  }

  /** Debounces 300ms after the caller stops typing, then runs {@link searchContent}. */
  scheduleContentSearch(query: string): void {
    if (this.contentSearchTimer) clearTimeout(this.contentSearchTimer);
    this.contentSearchTimer = setTimeout(() => {
      void this.searchContent(query.trim());
    }, CONTENT_SEARCH_DEBOUNCE_MS);
  }

  /**
   * Fetches `/api/search`, drops results already surfaced by the tree's
   * name filter or living in a hidden folder, renders the remainder into
   * `#content-matches`, and returns them.
   */
  async searchContent(query: string): Promise<SearchResult[]> {
    this.lastQuery = query;
    if (this.contentSearchAbort) this.contentSearchAbort.abort();

    if (query.length < MIN_QUERY_LENGTH) {
      this.renderResults([], false);
      return [];
    }

    const abort = new AbortController();
    this.contentSearchAbort = abort;

    if (this.scope === 'pinned-recent') {
      return this.searchContentMultiRoot(query, abort);
    }

    let data: SearchResponse;
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, { signal: abort.signal });
      if (!res.ok) return [];
      data = (await res.json()) as SearchResponse;
    } catch {
      return [];
    }

    const qLower = query.toLowerCase();
    const { hiddenFolders } = this.state.getState();
    const nameMatchedPaths = new Set(
      Array.from(this.els.treeEl.querySelectorAll<HTMLElement>('.tree-file .tree-label'))
        .filter((label) => (label.textContent ?? '').toLowerCase().includes(qLower))
        .map((label) => label.dataset.path),
    );
    const results = data.results.filter(
      (r) => !nameMatchedPaths.has(r.path) && !hiddenFolders.has(r.path.split('/')[0]),
    );

    this.renderResults(results, data.truncated);
    return results;
  }

  /**
   * "Pinned + Recent" scope: fans out to /api/search-multi across the
   * deduplicated pins+history roots and renders results grouped by root.
   * Does not touch the tree-name-match/hidden-folder filtering that the
   * single-root path applies - that filtering is keyed to the currently
   * open project tree and doesn't make sense across arbitrary roots.
   */
  private async searchContentMultiRoot(
    query: string,
    abort: AbortController,
  ): Promise<SearchResult[]> {
    const roots = this.readCombinedRoots();
    if (roots.length === 0) {
      this.renderResults([], false);
      return [];
    }

    let data: MultiSearchResponse;
    try {
      const url = new URL('/api/search-multi', window.location.origin);
      url.searchParams.set('q', query);
      url.searchParams.set('roots', roots.join(','));
      const res = await fetch(url.toString(), { signal: abort.signal });
      if (!res.ok) return [];
      data = (await res.json()) as MultiSearchResponse;
    } catch {
      return [];
    }

    this.renderGroupedResults(data.results, data.truncated, roots);
    return data.results;
  }

  /** Narrows a shared-path SearchResult to MultiSearchResult when it carries a root tag. */
  private static hasRoot(r: SearchResult): r is MultiSearchResult {
    return 'root' in r;
  }

  /** Builds a single clickable content-match row, shared by both render paths. */
  private buildResultItem(r: SearchResult): HTMLElement {
    const item = document.createElement('div');
    item.className = 'content-match-item';

    const pathEl = document.createElement('div');
    pathEl.className = 'content-match-path';
    pathEl.textContent = r.path;

    const snippetEl = document.createElement('div');
    snippetEl.className = 'content-match-snippet';
    snippetEl.textContent = r.snippet;

    item.appendChild(pathEl);
    item.appendChild(snippetEl);
    item.addEventListener('click', () => {
      const { expandedPaths } = this.state.getState();
      expandAncestors(r.path, expandedPaths);
      this.state.persist();
      const root = SearchManager.hasRoot(r) ? r.root : undefined;
      void this.onNavigate(r.path, root);
    });
    return item;
  }

  private renderResults(results: SearchResult[], truncated: boolean): void {
    const { contentMatchesEl } = this.els;
    contentMatchesEl.innerHTML = '';

    if (results.length === 0) {
      contentMatchesEl.classList.add('hidden');
      return;
    }

    const heading = document.createElement('div');
    heading.className = 'content-matches-heading';
    heading.textContent = `Content matches (${results.length}${truncated ? '+' : ''})`;
    contentMatchesEl.appendChild(heading);

    for (const r of results) {
      contentMatchesEl.appendChild(this.buildResultItem(r));
    }

    contentMatchesEl.classList.remove('hidden');
  }

  /**
   * Renders "Pinned + Recent" results grouped under a header per root,
   * ordered per `rootOrder` (the deduplicated pins+history order the roots
   * were sent in) so groups appear in a stable, predictable sequence.
   */
  private renderGroupedResults(
    results: MultiSearchResult[],
    truncated: boolean,
    rootOrder: string[],
  ): void {
    const { contentMatchesEl } = this.els;
    contentMatchesEl.innerHTML = '';

    if (results.length === 0) {
      contentMatchesEl.classList.add('hidden');
      return;
    }

    const heading = document.createElement('div');
    heading.className = 'content-matches-heading';
    heading.textContent = `Content matches (${results.length}${truncated ? '+' : ''})`;
    contentMatchesEl.appendChild(heading);

    const byRoot = new Map<string, MultiSearchResult[]>();
    for (const r of results) {
      const bucket = byRoot.get(r.root);
      if (bucket) bucket.push(r);
      else byRoot.set(r.root, [r]);
    }

    // Order groups per rootOrder (pins+history order), then any leftover
    // roots the response mentioned but weren't in that list.
    const orderedRoots = [
      ...rootOrder.filter((root) => byRoot.has(root)),
      ...Array.from(byRoot.keys()).filter((root) => !rootOrder.includes(root)),
    ];

    for (const root of orderedRoots) {
      const groupHeader = document.createElement('div');
      groupHeader.className = 'content-matches-group';
      groupHeader.textContent = root;
      groupHeader.title = root;
      contentMatchesEl.appendChild(groupHeader);

      for (const r of byRoot.get(root) ?? []) {
        contentMatchesEl.appendChild(this.buildResultItem(r));
      }
    }

    contentMatchesEl.classList.remove('hidden');
  }
}
