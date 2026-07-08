/**
 * backlinksManager.ts - Backlinks panel (Phase 17).
 *
 * Lists the .md files that link TO the currently active file. Fetches
 * /api/backlinks?path=<path> and renders a clickable list; clicking an entry
 * navigates to that file via the injected `onNavigate` callback.
 *
 * No imports from other src modules - this is a self-contained leaf, like
 * outlineManager.ts and state.ts.
 *
 * `update()` is called on every tab activation. If the user switches tabs (or
 * roots) faster than a request resolves, a stale late-arriving response must
 * NOT overwrite the panel with the wrong file's backlinks. The generation
 * counter guards against that - it mirrors chatManager.ts's submit() and
 * dirPicker.ts's fetchNearby() exactly (three checkpoints: after fetch(),
 * after .json(), and in the catch branch). clear() also bumps the counter so
 * an in-flight fetch from a since-cleared panel can never render.
 */

/** One file that links to the active file; `path` is root-relative, `name` is the basename. */
export interface BacklinkEntry {
  path: string;
  name: string;
}

interface BacklinksResponse {
  backlinks: BacklinkEntry[];
}

/** Fetches and renders the list of files linking to the active file as a clickable panel. */
export class BacklinksManager {
  private readonly panelEl: HTMLElement;
  private readonly onNavigate: (path: string) => void;
  private _generation = 0;

  constructor(panelEl: HTMLElement, onNavigate: (path: string) => void) {
    this.panelEl = panelEl;
    this.onNavigate = onNavigate;
  }

  /**
   * Fetches /api/backlinks?path=<path>, shows "Loading…", then renders the
   * results. Guarded by the generation counter (see module doc comment):
   * silently discards the response if a newer update()/clear() ran while the
   * request was in flight.
   */
  async update(path: string): Promise<void> {
    this._generation++;
    const generation = this._generation;

    this.renderLoading();

    let data: BacklinksResponse | null;
    try {
      const res = await fetch('/api/backlinks?path=' + encodeURIComponent(path));
      if (generation !== this._generation) return; // superseded while fetch was in flight
      data = res.ok ? ((await res.json()) as BacklinksResponse) : null;
      if (generation !== this._generation) return; // superseded while .json() was parsing
    } catch {
      data = null;
      if (generation !== this._generation) return;
    }

    this.render(data?.backlinks ?? []);
  }

  /** Empties the panel; bumps the generation counter so any in-flight fetch's result is discarded. */
  clear(): void {
    this._generation++;
    this.panelEl.innerHTML = '';
  }

  show(): void {
    this.panelEl.classList.remove('hidden');
  }

  hide(): void {
    this.panelEl.classList.add('hidden');
  }

  private renderLoading(): void {
    this.renderEmptyState('Loading…');
  }

  /** Renders the backlink list, or the empty state when there are none. */
  private render(entries: BacklinkEntry[]): void {
    this.panelEl.innerHTML = '';

    if (entries.length === 0) {
      this.renderEmptyState('No backlinks found.');
      return;
    }

    const list = document.createElement('ul');
    list.className = 'backlinks-list';

    for (const entry of entries) {
      const item = document.createElement('li');
      item.className = 'backlinks-item';

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'backlinks-entry';
      button.title = entry.path;
      button.textContent = entry.name;
      button.addEventListener('click', () => {
        this.onNavigate(entry.path);
      });
      item.appendChild(button);

      list.appendChild(item);
    }

    this.panelEl.appendChild(list);
  }

  private renderEmptyState(text: string): void {
    this.panelEl.innerHTML = '';
    const empty = document.createElement('div');
    empty.className = 'backlinks-empty';
    empty.textContent = text;
    this.panelEl.appendChild(empty);
  }
}
