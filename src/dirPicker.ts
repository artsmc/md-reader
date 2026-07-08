/**
 * dirPicker.ts - Directory picker with autocomplete and history.
 *
 * Manages directory selection history and autocomplete dropdown for the
 * root directory modal. Mirrors StateManager's localStorage pattern with
 * silent error handling.
 */

const HISTORY_KEY = 'md-reader-dir-history';
const MAX_RECENT = 10;
const DEBOUNCE_MS = 200;
const MAX_NEARBY = 20;
const PINS_KEY = 'md-reader-dir-pins';
const NEARBY_FAIL_THRESHOLD = 2;

/**
 * Owns directory selection history and autocomplete state for the root
 * directory picker modal.
 */
export class DirPickerManager {
  private _inputEl: HTMLInputElement;
  private _dropdownContainerEl: HTMLElement;
  private _modalEl: HTMLElement;
  private _dropdownEl: HTMLElement | null = null;
  private _debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private _activeIndex: number = -1;
  private _generation: number = 0;
  private _nearbyFailCount: number = 0;
  private _lastNearby: string[] = [];

  constructor(inputEl: HTMLInputElement, dropdownContainerEl: HTMLElement) {
    this._inputEl = inputEl;
    this._dropdownContainerEl = dropdownContainerEl;
    // Find the root-modal element (parent of root-input-wrap)
    const modal = dropdownContainerEl.closest<HTMLElement>('#root-modal');
    if (!modal) throw new Error('DirPickerManager: #root-modal not found');
    this._modalEl = modal;
  }

  /**
   * Injects dropdown element into modalInnerEl and attaches all event listeners.
   * Wires focus, input, keydown, and document click handlers.
   */
  public init(): void {
    // Create and inject dropdown element
    this._dropdownEl = document.createElement('div');
    this._dropdownEl.id = 'root-dir-dropdown';
    this._dropdownEl.className = 'hidden';
    this._dropdownContainerEl.appendChild(this._dropdownEl);

    // Focus: show recent directories
    this._inputEl.addEventListener('focus', () => {
      this.showRecent();
    });

    // Input: debounced fetchNearby or showRecent
    this._inputEl.addEventListener('input', () => {
      if (this._debounceTimer) clearTimeout(this._debounceTimer);

      const value = this._inputEl.value.trim();
      if (value === '') {
        this.showRecent();
      } else {
        this._debounceTimer = setTimeout(() => {
          void this.fetchNearby(value);
        }, DEBOUNCE_MS);
      }
    });

    // Keydown: arrow keys, Enter, Escape
    this._inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const items = this._dropdownEl?.querySelectorAll('.dir-suggestion');
        if (items && items.length > 0) {
          this._activeIndex = (this._activeIndex + 1) % items.length;
          this.updateActiveHighlight(items);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const items = this._dropdownEl?.querySelectorAll('.dir-suggestion');
        if (items && items.length > 0) {
          this._activeIndex = (this._activeIndex - 1 + items.length) % items.length;
          this.updateActiveHighlight(items);
        }
      } else if (e.key === 'Enter') {
        if (this._activeIndex >= 0 && this.isDropdownOpen()) {
          const items = this._dropdownEl?.querySelectorAll('.dir-suggestion');
          if (items) {
            const item = items[this._activeIndex] as HTMLElement | undefined;
            if (item && item.dataset.path) {
              this._inputEl.value = item.dataset.path;
              this.closeDropdown();
              e.preventDefault();
            }
          }
        }
      }
      // Escape is handled by app.ts via Escape handler coordination
    });

    // Document click (capture phase): close dropdown on click-outside modal
    document.addEventListener(
      'click',
      (e) => {
        if (
          this.isDropdownOpen() &&
          e.target instanceof Node &&
          !this._modalEl.contains(e.target)
        ) {
          this.closeDropdown();
        }
      },
      true, // capture phase
    );
  }

  /**
   * Renders the dropdown with recent and nearby directories.
   * Clears and rebuilds dropdown innerHTML. Only renders sections with content.
   * Resets activeIndex to -1.
   */
  private renderDropdown(
    pinned: string[],
    recent: string[],
    nearby: string[],
    nearbyError?: boolean,
  ): void {
    if (!this._dropdownEl) return;

    this._dropdownEl.innerHTML = '';
    this._activeIndex = -1;

    const recentFiltered = recent.filter((p) => !pinned.includes(p));

    // Builds a suggestion row with a label and a pin toggle button, plus a
    // remove button when category is 'recent'. Shared across all three
    // categories so pin/remove wiring stays consistent.
    const makeRow = (
      dir: string,
      category: 'pinned' | 'recent' | 'nearby',
      isPinned: boolean,
    ): HTMLElement => {
      const row = document.createElement('div');
      row.className = `dir-suggestion dir-suggestion--${category}`;
      row.dataset.path = dir;

      const label = document.createElement('span');
      label.className = 'dir-suggestion-label';
      label.textContent = dir;
      row.appendChild(label);

      const pinBtn = document.createElement('button');
      pinBtn.className = isPinned ? 'dir-suggestion-pin is-pinned' : 'dir-suggestion-pin';
      pinBtn.tabIndex = -1;
      pinBtn.setAttribute('aria-label', isPinned ? 'Unpin' : 'Pin');
      pinBtn.textContent = isPinned ? '★' : '☆';
      pinBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const currentPins = this.readPins();
        const nowPinned = currentPins.includes(dir);
        const nextPins = nowPinned
          ? currentPins.filter((p) => p !== dir)
          : [dir, ...currentPins];
        this.writePins(nextPins);
        this.renderDropdown(this.readPins(), this.readHistory(), this._lastNearby);
      });
      row.appendChild(pinBtn);

      if (category === 'recent') {
        const removeBtn = document.createElement('button');
        removeBtn.className = 'dir-suggestion-remove';
        removeBtn.tabIndex = -1;
        removeBtn.setAttribute('aria-label', 'Remove from history');
        removeBtn.textContent = '×';
        removeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.writeHistory(this.readHistory().filter((h) => h !== dir));
          this.renderDropdown(this.readPins(), this.readHistory(), this._lastNearby);
        });
        row.appendChild(removeBtn);
      }

      row.addEventListener('click', () => {
        this._inputEl.value = dir;
        this.closeDropdown();
      });

      return row;
    };

    // Render Pinned section (first, above Recent and Nearby)
    if (pinned.length > 0) {
      const pinnedGroup = document.createElement('div');
      pinnedGroup.className = 'dir-suggestion-group dir-suggestion-group--pinned';
      pinnedGroup.textContent = 'Pinned';
      this._dropdownEl.appendChild(pinnedGroup);

      for (const dir of pinned) {
        this._dropdownEl.appendChild(makeRow(dir, 'pinned', true));
      }
    }

    // Render Recent section
    if (recentFiltered.length > 0) {
      const recentGroup = document.createElement('div');
      recentGroup.className = 'dir-suggestion-group dir-suggestion-group--recent';
      recentGroup.textContent = 'Recent';
      this._dropdownEl.appendChild(recentGroup);

      for (const dir of recentFiltered) {
        this._dropdownEl.appendChild(makeRow(dir, 'recent', false));
      }
    }

    // Render Nearby section (error state takes precedence over rows)
    if (nearbyError) {
      const nearbyGroup = document.createElement('div');
      nearbyGroup.className = 'dir-suggestion-group dir-suggestion-group--nearby';
      nearbyGroup.textContent = 'Nearby';
      this._dropdownEl.appendChild(nearbyGroup);

      const errorEl = document.createElement('div');
      errorEl.className = 'dir-suggestion-error';
      errorEl.textContent = 'Could not load suggestions';
      this._dropdownEl.appendChild(errorEl);
    } else if (nearby.length > 0) {
      const nearbyGroup = document.createElement('div');
      nearbyGroup.className = 'dir-suggestion-group dir-suggestion-group--nearby';
      nearbyGroup.textContent = 'Nearby';
      this._dropdownEl.appendChild(nearbyGroup);

      for (const dir of nearby) {
        this._dropdownEl.appendChild(makeRow(dir, 'nearby', false));
      }
    }

    // Show dropdown if it has content
    if (pinned.length > 0 || recent.length > 0 || nearby.length > 0 || nearbyError) {
      this._dropdownEl.classList.remove('hidden');
    } else {
      this._dropdownEl.classList.add('hidden');
    }
  }

  /**
   * Shows recent directories from localStorage.
   * Reads history, renders dropdown with recent dirs only, toggles .hidden class.
   */
  private showRecent(): void {
    const recent = this.readHistory();
    this.renderDropdown(this.readPins(), recent, []);
  }

  /**
   * Fetches nearby directories from the server for the given path.
   * Increments generation counter before fetch to prevent stale renders.
   * On success, renders merged dropdown (recent + nearby).
   * On error, closes dropdown silently.
   */
  private async fetchNearby(path: string): Promise<void> {
    // Increment generation counter before fetch
    this._generation++;
    const generation = this._generation;

    try {
      const url = new URL('/api/nearby-dirs', window.location.origin);
      url.searchParams.set('path', path);

      const res = await fetch(url.toString());

      // Discard response if counter changed (prevent stale renders) - must
      // run before any fail-count/render logic below.
      if (generation !== this._generation) return;

      if (!res.ok) {
        this._nearbyFailCount++;
        if (this._nearbyFailCount < NEARBY_FAIL_THRESHOLD) {
          this.closeDropdown(); // silent, preserves current behavior for first failure
        } else {
          this.renderDropdown(this.readPins(), this.readHistory(), [], true);
        }
        return;
      }

      const data = (await res.json()) as { dirs?: string[] };
      const nearby = data.dirs ?? [];

      // Discard response if counter changed (prevent stale renders)
      if (generation !== this._generation) return;

      // Only render if the modal is still open (guards against a stale
      // response resolving after the user already closed the modal)
      if (this._modalEl.classList.contains('hidden')) return;

      const recent = this.readHistory();
      this._nearbyFailCount = 0;
      this._lastNearby = nearby.slice(0, MAX_NEARBY);
      this.renderDropdown(this.readPins(), recent, this._lastNearby);
    } catch {
      // Discard response if counter changed (prevent stale renders) - must
      // run before any fail-count/render logic below.
      if (generation !== this._generation) return;

      this._nearbyFailCount++;
      if (this._nearbyFailCount < NEARBY_FAIL_THRESHOLD) {
        this.closeDropdown(); // silent, preserves current behavior for first failure
      } else {
        this.renderDropdown(this.readPins(), this.readHistory(), [], true);
      }
    }
  }

  /**
   * Updates the active highlight on the given list of suggestion buttons.
   */
  private updateActiveHighlight(items: NodeListOf<Element>): void {
    items.forEach((item, idx) => {
      if (idx === this._activeIndex) {
        item.classList.add('active');
      } else {
        item.classList.remove('active');
      }
    });
  }

  /**
   * Records a directory selection in history. Prepends the directory to the
   * history list, removes duplicates, caps at MAX_RECENT, and writes to
   * localStorage.
   */
  public recordSelection(dir: string): void {
    const history = this.readHistory();

    // Prepend the new directory
    const updated = [dir, ...history.filter((h) => h !== dir)];

    // Cap at MAX_RECENT
    const capped = updated.slice(0, MAX_RECENT);

    this.writeHistory(capped);
  }

  /** Returns true when the suggestion dropdown is currently visible. */
  public isDropdownOpen(): boolean {
    return this._dropdownEl !== null && !this._dropdownEl.classList.contains('hidden');
  }

  /** Hides the dropdown and resets keyboard highlight index. */
  public closeDropdown(): void {
    if (this._dropdownEl) {
      this._dropdownEl.classList.add('hidden');
    }
    this._activeIndex = -1;
  }

  /**
   * Clears any pending debounce timer and closes the dropdown.
   * Call this when the modal is shown (reset) or hidden.
   */
  public reset(): void {
    if (this._debounceTimer) {
      clearTimeout(this._debounceTimer);
      this._debounceTimer = null;
    }
    this.closeDropdown();
  }

  /**
   * Reads the directory history from localStorage. Falls back to an empty
   * array on missing or corrupt data. Errors are silently caught.
   */
  private readHistory(): string[] {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      // localStorage unavailable (private mode, quota, etc.) - ignore
      return [];
    }
  }

  /**
   * Writes the directory history to localStorage. Errors (quota exceeded,
   * private-mode restrictions, etc.) are swallowed - history simply won't
   * survive a reload.
   */
  private writeHistory(dirs: string[]): void {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(dirs));
    } catch {
      // localStorage unavailable (private mode, quota, etc.) - ignore
    }
  }

  /**
   * Reads the pinned directory list from localStorage. Falls back to an
   * empty array on missing or corrupt data. Errors are silently caught.
   */
  private readPins(): string[] {
    try {
      const raw = localStorage.getItem(PINS_KEY);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      // localStorage unavailable (private mode, quota, etc.) - ignore
      return [];
    }
  }

  /**
   * Writes the pinned directory list to localStorage. Errors (quota
   * exceeded, private-mode restrictions, etc.) are swallowed.
   */
  private writePins(pins: string[]): void {
    try {
      localStorage.setItem(PINS_KEY, JSON.stringify(pins));
    } catch {
      // localStorage unavailable (private mode, quota, etc.) - ignore
    }
  }
}
