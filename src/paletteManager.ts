/**
 * paletteManager.ts - Fuzzy quick-open file palette (Ctrl+P / Cmd+P).
 *
 * Owns a full-screen-centered overlay (separate DOM subtree from
 * dirPicker.ts's root-modal dropdown, but structurally consistent with it:
 * same activeIndex wrap-around keyboard nav, same click-outside-close via a
 * capture-phase document listener). Fetches the flat file list from
 * /api/all-files, fuzzy-filters it client-side, and opens the chosen file
 * via the onOpenFile callback (shape matches searchManager.ts's
 * NavigateToFile).
 */

const MAX_RESULTS = 20;

/** A single /api/all-files entry. */
interface FileEntry {
  path: string;
  name: string;
}

/** A fuzzy-matched file entry with its computed score. */
interface ScoredFile {
  entry: FileEntry;
  score: number;
}

/**
 * Returns a match score for `candidate` against `query`, or null when the
 * query is not a subsequence of the candidate (case-insensitive).
 *
 * Scoring rewards consecutive-character runs and matches that start right
 * after a `/`, `-`, or `_` word boundary, and penalizes a wide total match
 * span (i.e. rewards tighter matches).
 */
function fuzzyScore(candidate: string, query: string): number | null {
  if (query === '') return 0;

  const c = candidate.toLowerCase();
  const q = query.toLowerCase();

  let ci = 0;
  let qi = 0;
  let firstMatchIdx = -1;
  let lastMatchIdx = -1;
  let consecutiveRun = 0;
  let score = 0;

  while (ci < c.length && qi < q.length) {
    if (c[ci] === q[qi]) {
      if (firstMatchIdx === -1) firstMatchIdx = ci;
      lastMatchIdx = ci;

      // Consecutive-run bonus: matching right after the previous match.
      if (qi > 0 && ci > 0 && c[ci - 1] === q[qi - 1]) {
        consecutiveRun++;
        score += 5 * consecutiveRun;
      } else {
        consecutiveRun = 0;
      }

      // Word-boundary bonus: match starts right after /, -, or _.
      if (ci > 0 && /[/\-_]/.test(c[ci - 1])) {
        score += 10;
      }

      score += 1; // base credit per matched character
      qi++;
    }
    ci++;
  }

  // Not every query character was found in order - no match.
  if (qi < q.length) return null;

  // Penalize a wide total match span (tighter matches rank higher).
  const span = lastMatchIdx - firstMatchIdx + 1;
  score -= span * 0.5;

  return score;
}

/** Filters + ranks `files` against `query`, capped at MAX_RESULTS. */
function fuzzyFilter(files: FileEntry[], query: string): FileEntry[] {
  if (query.trim() === '') return files.slice(0, MAX_RESULTS);

  const scored: ScoredFile[] = [];
  for (const entry of files) {
    const score = fuzzyScore(entry.path, query);
    if (score !== null) scored.push({ entry, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, MAX_RESULTS).map((s) => s.entry);
}

/** Invoked when a palette result is chosen (Enter or click). */
export type OpenFile = (path: string) => void | Promise<void>;

/**
 * Owns the fuzzy quick-open overlay: Ctrl+P/Cmd+P trigger, text input,
 * ranked result list, and keyboard/click selection.
 */
export class PaletteManager {
  private readonly containerEl: HTMLElement;
  private readonly onOpenFile: OpenFile;

  private overlayEl: HTMLElement | null = null;
  private inputEl: HTMLInputElement | null = null;
  private resultsEl: HTMLElement | null = null;

  private files: FileEntry[] = [];
  private filtered: FileEntry[] = [];
  private activeIndex: number = -1;

  constructor(containerEl: HTMLElement, onOpenFile: OpenFile) {
    this.containerEl = containerEl;
    this.onOpenFile = onOpenFile;
  }

  /** Builds the overlay DOM (hidden) and wires the global Ctrl+P/Cmd+P trigger. */
  public init(): void {
    this.overlayEl = document.createElement('div');
    this.overlayEl.id = 'palette-overlay';
    this.overlayEl.className = 'palette-overlay hidden';

    const panel = document.createElement('div');
    panel.className = 'palette-panel';

    this.inputEl = document.createElement('input');
    this.inputEl.type = 'text';
    this.inputEl.className = 'palette-input';
    this.inputEl.placeholder = 'Go to file…';
    panel.appendChild(this.inputEl);

    this.resultsEl = document.createElement('div');
    this.resultsEl.className = 'palette-results';
    panel.appendChild(this.resultsEl);

    this.overlayEl.appendChild(panel);
    this.containerEl.appendChild(this.overlayEl);

    this.inputEl.addEventListener('input', () => {
      this.renderResults(this.inputEl?.value ?? '');
    });

    this.inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (this.filtered.length > 0) {
          this.activeIndex = (this.activeIndex + 1) % this.filtered.length;
          this.updateActiveHighlight();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (this.filtered.length > 0) {
          this.activeIndex = (this.activeIndex - 1 + this.filtered.length) % this.filtered.length;
          this.updateActiveHighlight();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this.openActive();
      }
      // Escape is handled by app.ts via Escape handler coordination (mirrors
      // dirPicker.ts) so that closing the palette can't also leak through to
      // close an unrelated overlay (root modal / lightbox) via the shared
      // document-level Escape listener.
    });

    // Click-outside-close (capture phase), mirroring dirPicker.ts.
    document.addEventListener(
      'click',
      (e) => {
        if (this.isOpen() && e.target instanceof Node && !panel.contains(e.target)) {
          this.close();
        }
      },
      true, // capture phase
    );

    // Global Ctrl+P / Cmd+P trigger - must preventDefault or the browser's
    // native print dialog opens instead.
    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        void this.open();
      }
    });
  }

  /**
   * Opens the palette: fetches the current root's flat file list (always
   * refetches - the list is small and this keeps root-switch handling
   * simple/correct for v1), resets input/selection, and shows the overlay.
   */
  public async open(): Promise<void> {
    if (!this.overlayEl || !this.inputEl) return;

    try {
      const res = await fetch('/api/all-files');
      if (res.ok) {
        const data = (await res.json()) as { files?: FileEntry[] };
        this.files = data.files ?? [];
      } else {
        this.files = [];
      }
    } catch {
      this.files = [];
    }

    this.inputEl.value = '';
    this.overlayEl.classList.remove('hidden');
    this.renderResults('');
    this.inputEl.focus();
  }

  /** Hides the overlay and resets keyboard highlight/filter state. */
  public close(): void {
    if (this.overlayEl) {
      this.overlayEl.classList.add('hidden');
    }
    this.activeIndex = -1;
    this.filtered = [];
  }

  /** Returns true when the palette overlay is currently visible. */
  public isOpen(): boolean {
    return this.overlayEl !== null && !this.overlayEl.classList.contains('hidden');
  }

  /** Re-runs the fuzzy filter for `query` and re-renders the results list. */
  private renderResults(query: string): void {
    if (!this.resultsEl) return;

    this.filtered = fuzzyFilter(this.files, query);
    this.activeIndex = this.filtered.length > 0 ? 0 : -1;

    this.resultsEl.innerHTML = '';
    for (const entry of this.filtered) {
      const row = document.createElement('div');
      row.className = 'palette-result';
      row.dataset.path = entry.path;

      const name = document.createElement('span');
      name.className = 'palette-result-name';
      name.textContent = entry.name;
      row.appendChild(name);

      const path = document.createElement('span');
      path.className = 'palette-result-path';
      path.textContent = entry.path;
      row.appendChild(path);

      row.addEventListener('click', () => {
        void this.onOpenFile(entry.path);
        this.close();
      });

      this.resultsEl.appendChild(row);
    }

    this.updateActiveHighlight();
  }

  /** Applies the `.active` class to the currently highlighted result row. */
  private updateActiveHighlight(): void {
    if (!this.resultsEl) return;
    const items = this.resultsEl.querySelectorAll('.palette-result');
    items.forEach((item, idx) => {
      if (idx === this.activeIndex) {
        item.classList.add('active');
      } else {
        item.classList.remove('active');
      }
    });
  }

  /** Opens the currently highlighted result, if any, then closes the palette. */
  private openActive(): void {
    if (this.activeIndex < 0 || this.activeIndex >= this.filtered.length) return;
    const entry = this.filtered[this.activeIndex];
    void this.onOpenFile(entry.path);
    this.close();
  }
}
