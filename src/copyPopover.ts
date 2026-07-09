/**
 * copyPopover.ts - Selection popover + copy-to-clipboard orchestration.
 *
 * Extracted from public/app.js (lines 200-299). Tracks the current
 * window selection inside `#content`, positions a small popover above/below
 * it (or at the cursor on right-click), and copies the selection as
 * Markdown on click.
 *
 * NB: only StateManager (for viewMode) and domHelpers are needed here - the
 * FRS lists FileManager as a dependency, but nothing in the original
 * selection/copy logic touches file I/O, so it's intentionally left out.
 *
 * Dependency graph: imports state.ts and domHelpers.ts (fileManager.ts is an
 * allowed dependency per specs/FRS.md but is unused here, as explained
 * above). See state.ts header for the full graph.
 */
import type { StateManager } from './state';
import { copyToClipboard, getSelectionAsMarkdown } from './domHelpers';

const SELECTION_DEBOUNCE_MS = 150;
const COPIED_RESET_MS = 900;
const COPY_FAILED_RESET_MS = 1200;

/** DOM handles CopyPopoverManager needs; owned/queried by the caller (app.ts). */
export interface CopyPopoverElements {
  popoverEl: HTMLElement;
  buttonEl: HTMLElement;
  labelEl: HTMLElement;
  contentEl: HTMLElement;
  toolbarEl: HTMLElement;
  scrollEl: HTMLElement;
  /** Phase 19: optional "Suggest edit" button rendered alongside Copy Markdown. */
  suggestBtnEl?: HTMLElement;
}

/** Tracks text selection inside #content and offers a "Copy Markdown" popover. */
export class CopyPopoverManager {
  private selectionTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly state: StateManager,
    private readonly els: CopyPopoverElements,
    // Phase 19: injected by app.ts, mirrors the callback-injection pattern already
    // used by PaletteManager/BacklinksManager - copyPopover.ts stays decoupled from
    // suggestEdit.ts/editManager.ts rather than importing either directly.
    private readonly onSuggestEdit?: (snippet: string, range: Range, path: string) => void,
  ) {}

  /** Wires selectionchange/contextmenu/scroll/click-away/Escape listeners. Call once during app init. */
  init(): void {
    document.addEventListener('selectionchange', () => {
      if (this.selectionTimer) clearTimeout(this.selectionTimer);
      this.selectionTimer = setTimeout(() => this.showForSelection(), SELECTION_DEBOUNCE_MS);
    });

    // Right-click with an active selection shows the popover at the cursor instead of the
    // browser's native context menu. With no selection, the native menu is left alone.
    this.els.contentEl.addEventListener('contextmenu', (e) => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.toString().trim() === '') return;
      const range = sel.getRangeAt(0);
      if (!this.els.contentEl.contains(range.commonAncestorContainer)) return;

      e.preventDefault();
      this.resetLabel();
      this.position(e.clientX, e.clientY, { above: false });
    });

    // Keeps the mousedown that opens the popover (or right-clicks it) from collapsing the
    // text selection it's meant to act on.
    this.els.popoverEl.addEventListener('mousedown', (e) => e.preventDefault());
    this.els.buttonEl.addEventListener('click', () => void this.handleCopyClick());

    // Phase 19: "Suggest edit" - captures the live selection as markdown + a
    // cloned Range (survives the selection collapsing once the popover is
    // hidden below) and hands both to app.ts's injected callback.
    const onSuggestEdit = this.onSuggestEdit;
    if (this.els.suggestBtnEl && onSuggestEdit) {
      this.els.suggestBtnEl.addEventListener('click', () => {
        const { viewMode, currentPath } = this.state.getState();
        const markdown = getSelectionAsMarkdown(this.els.contentEl, viewMode);
        const sel = window.getSelection();
        if (!markdown || !sel || sel.rangeCount === 0 || !currentPath) return;
        const range = sel.getRangeAt(0).cloneRange();
        onSuggestEdit(markdown, range, currentPath);
        this.hide();
      });
    }

    this.els.scrollEl.addEventListener('scroll', () => this.hide(), { passive: true });
    document.addEventListener('mousedown', (e) => {
      if (e.target instanceof Node && this.els.popoverEl.contains(e.target)) return;
      this.hide();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.hide();
    });
  }

  hide(): void {
    this.els.popoverEl.classList.add('hidden');
  }

  private resetLabel(): void {
    this.els.buttonEl.classList.remove('copied');
    this.els.labelEl.textContent = 'Copy Markdown';
    // Phase 19: "Suggest edit" only makes sense against the rendered DOM
    // (applyAccept() inserts into a live Range in #content) - hidden, not
    // just disabled, in raw view (FRD US-01).
    if (this.els.suggestBtnEl) {
      this.els.suggestBtnEl.hidden = this.state.getState().viewMode !== 'rendered';
    }
  }

  /** Positions the popover, clamped to the viewport, above (x,y) or below it. */
  private position(x: number, y: number, { above }: { above: boolean }): void {
    this.els.popoverEl.classList.remove('hidden');
    const { width, height } = this.els.popoverEl.getBoundingClientRect();
    let left = above ? x - width / 2 : x;
    let top = above ? y - height - 8 : y + 8;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    top = Math.max(8, Math.min(top, window.innerHeight - height - 8));
    this.els.popoverEl.style.left = `${left}px`;
    this.els.popoverEl.style.top = `${top}px`;
  }

  /** Shows the popover above the current selection, flipping below when there isn't room. */
  private showForSelection(): void {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0 || sel.toString().trim() === '') {
      this.hide();
      return;
    }
    const range = sel.getRangeAt(0);
    if (!this.els.contentEl.contains(range.commonAncestorContainer)) {
      this.hide();
      return;
    }
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      this.hide();
      return;
    }
    this.resetLabel();

    this.els.popoverEl.classList.remove('hidden');
    const { height } = this.els.popoverEl.getBoundingClientRect();
    const safeTop = Math.max(8, this.els.toolbarEl.getBoundingClientRect().bottom + 4);
    const fitsAbove = rect.top - height - 8 >= safeTop;
    this.position(rect.left + rect.width / 2, fitsAbove ? rect.top : rect.bottom, { above: fitsAbove });
  }

  private async handleCopyClick(): Promise<void> {
    const { viewMode } = this.state.getState();
    const markdown = getSelectionAsMarkdown(this.els.contentEl, viewMode);
    if (!markdown) {
      this.hide();
      return;
    }
    try {
      await copyToClipboard(markdown);
      this.els.buttonEl.classList.add('copied');
      this.els.labelEl.textContent = 'Copied!';
      setTimeout(() => this.hide(), COPIED_RESET_MS);
    } catch {
      this.els.labelEl.textContent = 'Copy failed';
      setTimeout(() => this.resetLabel(), COPY_FAILED_RESET_MS);
    }
  }
}
