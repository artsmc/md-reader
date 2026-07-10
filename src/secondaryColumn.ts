/**
 * secondaryColumn.ts - Secondary column visibility, collapse toggle, and resize.
 *
 * Owns the #secondary-column DOM element's visibility, the #column-divider
 * resize interaction, and the collapse/expand toggle. Does NOT own section
 * placement (that is sectionRegistry's concern). Standalone leaf - no
 * imports from src/.
 */

const COLLAPSED_CLASS = 'secondary-collapsed';
const HIDDEN_CLASS = 'hidden';

/**
 * Owns the secondary column's visibility, width, and collapse state.
 */
export class SecondaryColumnManager {
  private _columnEl: HTMLElement;
  private _dividerEl: HTMLElement;
  /** Stored for Task 7 (resize divider drag), which calls it on drag commit. */
  onWidthChange: (px: number) => void;
  private _onCollapsedChange: (collapsed: boolean) => void;
  private _collapsed: boolean = false;
  private _savedWidth: number = 280;
  /** Stored for future wiring (e.g. focus management); not read yet. */
  collapseBtn: HTMLButtonElement;

  constructor(
    columnEl: HTMLElement,
    dividerEl: HTMLElement,
    onWidthChange: (px: number) => void,
    onCollapsedChange: (collapsed: boolean) => void,
  ) {
    this._columnEl = columnEl;
    this._dividerEl = dividerEl;
    this.onWidthChange = onWidthChange;
    this._onCollapsedChange = onCollapsedChange;

    const header = document.createElement('div');
    header.className = 'secondary-column-header';

    const collapseBtn = document.createElement('button');
    collapseBtn.id = 'secondary-column-collapse-btn';
    collapseBtn.type = 'button';
    collapseBtn.setAttribute('aria-label', 'Collapse secondary column');
    collapseBtn.textContent = '«';
    collapseBtn.addEventListener('click', () => this._toggleCollapse());

    header.appendChild(collapseBtn);
    this._columnEl.appendChild(header);
    this.collapseBtn = collapseBtn;
  }

  /**
   * Show the column at the given pixel width. If `collapsed` is true, do NOT set an
   * inline width - only add `.secondary-collapsed` and let CSS own the collapsed width.
   * Setting inline `style.width` unconditionally here would win specificity over the
   * `.secondary-collapsed` class's `width: 28px` rule, so a persisted
   * `secondaryColumnCollapsed: true` layout would incorrectly render full-width on reload.
   */
  show(widthPx: number, collapsed: boolean): void {
    this._columnEl.classList.remove(HIDDEN_CLASS);
    this._dividerEl.classList.remove(HIDDEN_CLASS);
    this._applyCollapsed(widthPx, collapsed);
  }

  /** Hide the column entirely (zero sections assigned). */
  hide(): void {
    this._columnEl.classList.add(HIDDEN_CLASS);
    this._dividerEl.classList.add(HIDDEN_CLASS);
    this._columnEl.style.width = '';
  }

  /** Update collapse state from external source (e.g. after reload). */
  setCollapsed(collapsed: boolean): void {
    this._applyCollapsed(this._savedWidth, collapsed);
  }

  /** Returns true if the column is visible (>=1 sections assigned). */
  isVisible(): boolean {
    return !this._columnEl.classList.contains(HIDDEN_CLASS);
  }

  private _applyCollapsed(widthPx: number, collapsed: boolean): void {
    this._collapsed = collapsed;
    if (collapsed) {
      this._columnEl.classList.add(COLLAPSED_CLASS);
      this._columnEl.style.width = '';
    } else {
      this._savedWidth = widthPx;
      this._columnEl.classList.remove(COLLAPSED_CLASS);
      this._columnEl.style.width = widthPx + 'px';
    }
  }

  private _toggleCollapse(): void {
    this._collapsed = !this._collapsed;
    if (this._collapsed) {
      this._savedWidth = this._columnEl.offsetWidth;
      this._columnEl.classList.add(COLLAPSED_CLASS);
      this._columnEl.style.width = '';
    } else {
      this._columnEl.classList.remove(COLLAPSED_CLASS);
      this._columnEl.style.width = this._savedWidth + 'px';
    }
    this._onCollapsedChange(this._collapsed);
  }
}
