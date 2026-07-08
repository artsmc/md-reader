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

interface SearchResponse {
  results: SearchResult[];
  truncated: boolean;
}

/** DOM handles SearchManager needs; owned/queried by the caller (app.ts). */
export interface SearchManagerElements {
  treeEl: HTMLElement;
  contentMatchesEl: HTMLElement;
}

/** Invoked when a content-match result is clicked and the file should open. */
export type NavigateToFile = (path: string) => void | Promise<void>;

const MIN_QUERY_LENGTH = 2;
const CONTENT_SEARCH_DEBOUNCE_MS = 300;

/** Coordinates the sidebar name filter and the debounced content search panel. */
export class SearchManager {
  private contentSearchTimer: ReturnType<typeof setTimeout> | null = null;
  private contentSearchAbort: AbortController | null = null;

  constructor(
    private readonly state: StateManager,
    private readonly els: SearchManagerElements,
    private readonly onNavigate: NavigateToFile,
  ) {}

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
    if (this.contentSearchAbort) this.contentSearchAbort.abort();

    if (query.length < MIN_QUERY_LENGTH) {
      this.renderResults([], false);
      return [];
    }

    const abort = new AbortController();
    this.contentSearchAbort = abort;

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
        void this.onNavigate(r.path);
      });
      contentMatchesEl.appendChild(item);
    }

    contentMatchesEl.classList.remove('hidden');
  }
}
