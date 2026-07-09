/**
 * tabContextMenu.ts - Right-click context menu for tab-bar tabs.
 *
 * Offers Close Tab / Close Other Tabs / Close Tabs to the Left / Close Tabs
 * to the Right. Built on contextMenu.ts's generic popup; app.ts wires the
 * actual close behavior in via callbacks computed from the clicked tab's
 * position in the tab list.
 */
import { ContextMenuManager } from './contextMenu';

export interface TabContextMenuActions {
  onCloseTab: () => void;
  onCloseOthers: () => void;
  onCloseLeft: () => void;
  onCloseRight: () => void;
  /** True when there is no tab to the left/right, or no other tab at all. */
  disableOthers: boolean;
  disableLeft: boolean;
  disableRight: boolean;
}

/** Thin domain wrapper around ContextMenuManager for the tab bar's menu. */
export class TabContextMenuManager {
  private readonly menu = new ContextMenuManager('tab-context-menu');

  /** True while the menu is visible (for app.ts's Escape priority chain). */
  public isOpen(): boolean {
    return this.menu.isOpen();
  }

  /** Opens the menu anchored at the given viewport coordinates (from a contextmenu event). */
  public open(x: number, y: number, actions: TabContextMenuActions): void {
    this.menu.open(x, y, [
      { label: 'Close Tab', onClick: actions.onCloseTab },
      { label: 'Close Other Tabs', onClick: actions.onCloseOthers, disabled: actions.disableOthers },
      { label: 'Close Tabs to the Left', onClick: actions.onCloseLeft, disabled: actions.disableLeft },
      { label: 'Close Tabs to the Right', onClick: actions.onCloseRight, disabled: actions.disableRight },
    ]);
  }

  /** Hides the menu. */
  public close(): void {
    this.menu.close();
  }
}
