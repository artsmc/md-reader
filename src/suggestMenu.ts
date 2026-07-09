/**
 * suggestMenu.ts - The single selection action menu for #content selections.
 * Started as the Phase 20 AI action menu; the old two-button #copy-popover
 * was merged in, so "Copy Markdown" is now the first row and the AI rows
 * (presets + custom instruction) hide in raw view. Owns the menu's DOM,
 * positioning, item clicks, copy feedback, and custom-input submission.
 * Preset data lives in suggestPresets.ts. All wiring is injected by app.ts;
 * Escape defers to app.ts's priority chain (mirrors paletteManager/dirPicker).
 */
import { PRESETS, SECTIONS } from "./suggestPresets";
import type { SuggestMode } from "./suggestPresets";

export type { SuggestMode } from "./suggestPresets";

/** Fired on menu interactions; captured per open() by app.ts. */
export interface SuggestMenuCallbacks {
  onSelect: (instruction: string, mode: SuggestMode) => void;
  /** Copies the captured selection as markdown; rejects on clipboard failure. */
  onCopy: () => Promise<void>;
  /** False in raw view (or with no open file): only Copy Markdown is shown. */
  showAiActions: boolean;
}

/** Positioning constants (px): flip-above threshold and viewport inset. */
const FLIP_THRESHOLD = 280;
const EDGE_INSET = 8;
/** Copy feedback timings, carried over from the old #copy-popover. */
const COPIED_RESET_MS = 900;
const COPY_FAILED_RESET_MS = 1200;

/** Clipboard icon for the Copy Markdown row (same SVG the old popover used). */
const COPY_ICON =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';

/** Owns the selection action menu overlay: lazy DOM, positioning, copy + AI submission. */
export class SuggestMenuManager {
  private menuEl: HTMLElement | null = null;
  private inputEl: HTMLInputElement | null = null;
  private copyBtnEl: HTMLButtonElement | null = null;
  private copyLabelEl: HTMLElement | null = null;
  private aiWrapEl: HTMLElement | null = null;
  private _open = false;
  private _outsideClick: ((e: MouseEvent) => void) | null = null;
  private _currentCallbacks: SuggestMenuCallbacks | null = null;
  private _copyTimer: ReturnType<typeof setTimeout> | null = null;

  /** True while the menu is visible (for app.ts's Escape priority chain). */
  public isOpen(): boolean {
    return this._open;
  }

  /** True when focus is inside the menu (the custom-instruction input): the
   *  selection collapses when the input takes focus, and app.ts must not treat
   *  that collapse as "close the menu". */
  public hasFocus(): boolean {
    return this._open && !!this.menuEl && this.menuEl.contains(document.activeElement);
  }

  /** Opens (or refreshes) the menu anchored near `range`. Selection-driven, so
   *  it can re-fire while already open (e.g. the user extends the selection). */
  public open(range: Range, callbacks: SuggestMenuCallbacks): void {
    this._currentCallbacks = callbacks;
    const menu = this._ensureMenu();
    this._resetCopyLabel();
    if (this.inputEl) this.inputEl.value = ""; // defensive; close() also clears
    if (this.aiWrapEl) this.aiWrapEl.hidden = !callbacks.showAiActions;
    menu.classList.remove("hidden");
    this._open = true;
    this._position(range);
    if (this._outsideClick) document.removeEventListener("mousedown", this._outsideClick);
    this._outsideClick = (e: MouseEvent) => {
      if (e.target instanceof Node && !menu.contains(e.target)) this.close();
    };
    document.addEventListener("mousedown", this._outsideClick);
  }

  /** Hides the menu, removes the outside-click listener, clears the input. */
  public close(): void {
    if (this.menuEl) this.menuEl.classList.add("hidden");
    this._open = false;
    if (this._outsideClick) {
      document.removeEventListener("mousedown", this._outsideClick);
      this._outsideClick = null;
    }
    if (this.inputEl) this.inputEl.value = "";
    this._resetCopyLabel();
  }

  /** Builds the menu DOM once; handlers read _currentCallbacks at click-time. */
  private _ensureMenu(): HTMLElement {
    if (this.menuEl) return this.menuEl;
    const menu = this._el("div", "suggest-menu hidden");
    menu.id = "suggest-menu";
    // Keep the mousedown that clicks a menu item from collapsing the text
    // selection it acts on (the old #copy-popover had the same guard). The
    // custom input is exempt - it needs focus; hasFocus() covers its collapse.
    menu.addEventListener("mousedown", (e) => {
      if (e.target instanceof HTMLElement && e.target.closest(".suggest-menu-input")) return;
      e.preventDefault();
    });
    const copyBtn = this._el("button", "suggest-menu-item suggest-menu-copy");
    copyBtn.type = "button";
    copyBtn.innerHTML = COPY_ICON;
    const copyLabel = this._el("span", "suggest-menu-copy-label", "Copy Markdown");
    copyBtn.appendChild(copyLabel);
    copyBtn.addEventListener("click", () => void this._handleCopy());
    menu.appendChild(copyBtn);
    // Everything below the copy row is AI-only and hides as one unit (raw view).
    const aiWrap = this._el("div", "suggest-menu-ai");
    SECTIONS.forEach((section) => {
      aiWrap.appendChild(this._el("div", "suggest-menu-divider"));
      if (section.label) aiWrap.appendChild(this._el("div", "suggest-menu-section", section.label));
      for (const [action, text] of section.items) {
        const btn = this._el("button", "suggest-menu-item", text);
        btn.type = "button";
        btn.dataset.action = action;
        btn.dataset.instruction = PRESETS[action].instruction;
        btn.addEventListener("click", () => this._submit(PRESETS[action].instruction, PRESETS[action].mode));
        aiWrap.appendChild(btn);
      }
    });
    aiWrap.appendChild(this._el("div", "suggest-menu-divider"));
    const custom = this._el("div", "suggest-menu-custom");
    const input = this._el("input", "suggest-menu-input");
    input.type = "text";
    input.placeholder = "Custom instruction…";
    input.maxLength = 500;
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      this._submit(input.value, "replace");
    });
    const send = this._el("button", "suggest-menu-send", "↵");
    send.type = "button";
    send.setAttribute("aria-label", "Send");
    send.addEventListener("click", () => this._submit(input.value, "replace"));
    custom.appendChild(input);
    custom.appendChild(send);
    aiWrap.appendChild(custom);
    menu.appendChild(aiWrap);
    document.body.appendChild(menu);
    this.menuEl = menu;
    this.inputEl = input;
    this.copyBtnEl = copyBtn;
    this.copyLabelEl = copyLabel;
    this.aiWrapEl = aiWrap;
    return menu;
  }

  private _el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    cls: string,
    text?: string,
  ): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  /** Positions the menu below (or above) the selection, clamped to viewport. */
  private _position(range: Range): void {
    const menu = this.menuEl;
    if (!menu) return;
    const rect = range.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const flipUp = window.innerHeight - rect.bottom < FLIP_THRESHOLD;
    const top = flipUp ? rect.top - menuRect.height : rect.bottom;
    const maxLeft = window.innerWidth - menuRect.width - EDGE_INSET;
    const left = Math.max(EDGE_INSET, Math.min(rect.left, maxLeft));
    menu.style.top = `${Math.max(EDGE_INSET, top)}px`;
    menu.style.left = `${left}px`;
  }

  private _submit(instruction: string, mode: SuggestMode): void {
    const trimmed = instruction.trim();
    if (!trimmed || !this._currentCallbacks) return; // FRD US-03: empty = no-op
    this._currentCallbacks.onSelect(trimmed, mode);
    this.close();
  }

  private async _handleCopy(): Promise<void> {
    const cb = this._currentCallbacks;
    if (!cb || !this.copyBtnEl || !this.copyLabelEl) return;
    if (this._copyTimer) clearTimeout(this._copyTimer);
    try {
      await cb.onCopy();
      this.copyBtnEl.classList.add("copied");
      this.copyLabelEl.textContent = "Copied!";
      this._copyTimer = setTimeout(() => this.close(), COPIED_RESET_MS);
    } catch {
      this.copyLabelEl.textContent = "Copy failed";
      this._copyTimer = setTimeout(() => this._resetCopyLabel(), COPY_FAILED_RESET_MS);
    }
  }

  private _resetCopyLabel(): void {
    if (this._copyTimer) {
      clearTimeout(this._copyTimer);
      this._copyTimer = null;
    }
    if (this.copyBtnEl) this.copyBtnEl.classList.remove("copied");
    if (this.copyLabelEl) this.copyLabelEl.textContent = "Copy Markdown";
  }
}
