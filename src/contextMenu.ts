/**
 * contextMenu.ts - Generic floating popup menu for arbitrary right-click
 * action lists. Standalone (no src imports); reuses the .suggest-menu /
 * .suggest-menu-item classes for visual consistency with the selection
 * action menu. tabContextMenu.ts and folderContextMenu.ts both build on this
 * rather than duplicating the DOM/positioning/outside-click boilerplate.
 */

export interface ContextMenuItem {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

const EDGE_INSET = 8;

/** Owns a single floating menu's DOM, positioning, and item clicks. */
export class ContextMenuManager {
  private menuEl: HTMLElement | null = null;
  private _open = false;
  private _outsideClick: ((e: MouseEvent) => void) | null = null;
  private readonly _domId: string;

  constructor(domId: string) {
    this._domId = domId;
  }

  /** True while the menu is visible (for app.ts's Escape priority chain). */
  public isOpen(): boolean {
    return this._open;
  }

  /** Opens the menu anchored at the given viewport coordinates, rebuilding its items. */
  public open(x: number, y: number, items: ContextMenuItem[]): void {
    const menu = this._ensureMenu();
    menu.replaceChildren();
    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'suggest-menu-item';
      btn.textContent = item.label;
      btn.disabled = !!item.disabled;
      btn.addEventListener('click', () => {
        item.onClick();
        this.close();
      });
      menu.appendChild(btn);
    }

    menu.classList.remove('hidden');
    this._open = true;
    this._position(x, y);

    if (this._outsideClick) document.removeEventListener('mousedown', this._outsideClick);
    this._outsideClick = (e: MouseEvent) => {
      if (e.target instanceof Node && !menu.contains(e.target)) this.close();
    };
    document.addEventListener('mousedown', this._outsideClick);
  }

  /** Hides the menu and removes the outside-click listener. */
  public close(): void {
    if (this.menuEl) this.menuEl.classList.add('hidden');
    this._open = false;
    if (this._outsideClick) {
      document.removeEventListener('mousedown', this._outsideClick);
      this._outsideClick = null;
    }
  }

  private _ensureMenu(): HTMLElement {
    if (this.menuEl) return this.menuEl;
    const menu = document.createElement('div');
    menu.className = 'suggest-menu hidden';
    menu.id = this._domId;
    // Same guard as .suggest-menu: a mousedown on the menu shouldn't be
    // treated as an outside click by anything else listening on mousedown.
    menu.addEventListener('mousedown', (e) => e.preventDefault());
    document.body.appendChild(menu);
    this.menuEl = menu;
    return menu;
  }

  /** Positions the menu at (x, y), clamped to viewport. */
  private _position(x: number, y: number): void {
    const menu = this.menuEl;
    if (!menu) return;
    const menuRect = menu.getBoundingClientRect();
    const maxLeft = window.innerWidth - menuRect.width - EDGE_INSET;
    const maxTop = window.innerHeight - menuRect.height - EDGE_INSET;
    menu.style.left = `${Math.max(EDGE_INSET, Math.min(x, maxLeft))}px`;
    menu.style.top = `${Math.max(EDGE_INSET, Math.min(y, maxTop))}px`;
  }
}
