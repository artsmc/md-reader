/**
 * copyPopover.ts - Selection tracking for the merged selection action menu.
 *
 * Historically owned the two-button "#copy-popover" bubble (Copy Markdown +
 * "AI edits"); everything now lives in suggestMenu.ts's single menu, so this
 * manager just watches for text selections inside #content, captures them
 * (markdown + cloned Range + current path), and hands them to app.ts's
 * injected callbacks. It owns no DOM of its own anymore.
 *
 * Dependency graph: imports state.ts and domHelpers.ts (unchanged). See
 * state.ts header for the full graph.
 */
import type { StateManager } from './state';
import { getSelectionAsMarkdown } from './domHelpers';

const SELECTION_DEBOUNCE_MS = 150;

/** DOM handles the selection watcher needs; owned/queried by the caller (app.ts). */
export interface CopyPopoverElements {
  contentEl: HTMLElement;
  scrollEl: HTMLElement;
}

/** Injected by app.ts - keeps this module decoupled from suggestMenu.ts
 *  (the same callback-injection pattern PaletteManager/BacklinksManager use). */
export interface CopyPopoverCallbacks {
  /** A non-empty selection inside #content settled: open/refresh the menu. */
  onSelection: (markdown: string, range: Range, path: string | null) => void;
  /** The selection collapsed, left #content, or the content scrolled. */
  onSelectionCleared: () => void;
}

/** Tracks text selection inside #content and feeds the selection action menu. */
export class CopyPopoverManager {
  private selectionTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly state: StateManager,
    private readonly els: CopyPopoverElements,
    private readonly callbacks: CopyPopoverCallbacks,
  ) {}

  /** Wires selectionchange/scroll listeners. Call once during app init. */
  init(): void {
    document.addEventListener('selectionchange', () => {
      if (this.selectionTimer) clearTimeout(this.selectionTimer);
      this.selectionTimer = setTimeout(() => this.handleSelection(), SELECTION_DEBOUNCE_MS);
    });
    this.els.scrollEl.addEventListener('scroll', () => this.callbacks.onSelectionCleared(), {
      passive: true,
    });
  }

  private handleSelection(): void {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0 || sel.toString().trim() === '') {
      this.callbacks.onSelectionCleared();
      return;
    }
    const range = sel.getRangeAt(0);
    if (!this.els.contentEl.contains(range.commonAncestorContainer)) {
      this.callbacks.onSelectionCleared();
      return;
    }
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      this.callbacks.onSelectionCleared();
      return;
    }
    const { viewMode, currentPath } = this.state.getState();
    const markdown = getSelectionAsMarkdown(this.els.contentEl, viewMode);
    if (!markdown) {
      this.callbacks.onSelectionCleared();
      return;
    }
    // Clone the range so it survives the live selection collapsing once the
    // user interacts with the menu (typing a custom instruction, etc.).
    this.callbacks.onSelection(markdown, range.cloneRange(), currentPath);
  }
}
