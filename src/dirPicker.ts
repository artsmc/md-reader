/**
 * dirPicker.ts - Directory picker with autocomplete and history.
 *
 * Manages directory selection history and autocomplete dropdown for the
 * root directory modal. Mirrors StateManager's localStorage pattern with
 * silent error handling.
 */

const HISTORY_KEY = 'md-reader-dir-history';
const MAX_RECENT = 10;
const _DEBOUNCE_MS = 200;
const _MAX_NEARBY = 20;

/**
 * Owns directory selection history and autocomplete state for the root
 * directory picker modal.
 */
export class DirPickerManager {
  private _inputEl: HTMLInputElement;
  private _modalInnerEl: HTMLElement;

  constructor(inputEl: HTMLInputElement, modalInnerEl: HTMLElement) {
    this._inputEl = inputEl;
    this._modalInnerEl = modalInnerEl;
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

  /** Initializes the directory picker UI (stub). */
  public init(): void {
    // TODO: Wire up input change handlers with DEBOUNCE_MS delay, display dropdown with MAX_NEARBY results
    void _DEBOUNCE_MS;
    void _MAX_NEARBY;
    void this._inputEl;
    void this._modalInnerEl;
  }

  /** Checks if the autocomplete dropdown is currently open (stub). */
  public isDropdownOpen(): boolean {
    // TODO: Check dropdown visibility state
    return false;
  }

  /** Closes the autocomplete dropdown (stub). */
  public closeDropdown(): void {
    // TODO: Hide dropdown, clear focus
  }

  /** Resets the picker to its initial state (stub). */
  public reset(): void {
    // TODO: Clear input, close dropdown, reset internal state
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
}
