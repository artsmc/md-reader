/**
 * suggestMenu.ts - AI action menu for rendered-view text selections (Phase 20).
 * Standalone (zero src/ imports): owns the menu's DOM, positioning, item
 * clicks, and custom-input submission. Fires callbacks.onSelect(instruction);
 * all wiring is injected by app.ts. Escape defers to app.ts's priority chain
 * (mirrors paletteManager / dirPicker).
 */

/** Whether a suggestion replaces the selection in place, or is inserted after it (Phase 22). */
export type SuggestMode = "replace" | "continue";

/** Fired when a preset item or a custom instruction is submitted. */
export interface SuggestMenuCallbacks {
  onSelect: (instruction: string, mode: SuggestMode) => void;
}

/** Positioning constants (px): flip-above threshold and viewport inset. */
const FLIP_THRESHOLD = 280;
const EDGE_INSET = 8;

/** Preset instructions + insertion mode, keyed by each button's data-action (TR.md §5, Phase 22 TR.md §3.1). */
const PRESETS: Record<string, { instruction: string; mode: SuggestMode }> = {
  continue: {
    instruction:
      "Continue writing from where this text ends. Write 1–3 more sentences in the same voice, tone, and style, picking up naturally where the selection leaves off. Output ONLY the new continuation — do not repeat or rephrase any part of the original text.",
    mode: "continue",
  },
  rewrite: { instruction: "Rewrite this for clarity and flow.", mode: "replace" },
  grammar: {
    instruction:
      "Fix grammar, spelling, and punctuation only. Do not change meaning, tone, or structure — make the minimum changes needed.",
    mode: "replace",
  },
  shorter: { instruction: "Condense this text. Preserve all key meaning but use fewer words.", mode: "replace" },
  descriptive: {
    instruction: "Make this more vivid and specific. Add concrete sensory or contextual detail.",
    mode: "replace",
  },
  detailed: { instruction: "Expand this with more thorough explanation and supporting context.", mode: "replace" },
  friendly: { instruction: "Rewrite in a casual, warm, and approachable tone.", mode: "replace" },
  professional: { instruction: "Rewrite in a formal, polished, and professional tone.", mode: "replace" },
};

/** Ordered menu sections as [actionKey, label] pairs; null label = ungrouped. */
const SECTIONS: { label: string | null; items: [string, string][] }[] = [
  {
    label: null,
    items: [
      ["continue", "Continue writing"],
      ["rewrite", "Rewrite"],
      ["grammar", "Check grammar"],
    ],
  },
  {
    label: "MAKE IT",
    items: [
      ["shorter", "Shorter"],
      ["descriptive", "Descriptive"],
      ["detailed", "Detailed"],
    ],
  },
  {
    label: "CHANGE TONE TO",
    items: [
      ["friendly", "Friendly"],
      ["professional", "Professional"],
    ],
  },
];

/** Owns the AI action menu overlay: lazy DOM, positioning, and submission. */
export class SuggestMenuManager {
  private menuEl: HTMLElement | null = null;
  private inputEl: HTMLInputElement | null = null;
  private _open = false;
  private _outsideClick: ((e: MouseEvent) => void) | null = null;
  private _currentCallbacks: SuggestMenuCallbacks | null = null;

  /** True while the menu is visible (for app.ts's Escape priority chain). */
  public isOpen(): boolean {
    return this._open;
  }

  /** Opens the menu anchored near `range`; fires callbacks.onSelect on pick. */
  public open(range: Range, callbacks: SuggestMenuCallbacks): void {
    this._currentCallbacks = callbacks;
    const menu = this._ensureMenu();
    if (this.inputEl) this.inputEl.value = ""; // defensive; close() also clears
    menu.classList.remove("hidden");
    this._open = true;
    this._position(range);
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
  }

  /** Builds the menu DOM once; handlers read _currentCallbacks at click-time. */
  private _ensureMenu(): HTMLElement {
    if (this.menuEl) return this.menuEl;
    const menu = this._el("div", "suggest-menu hidden");
    menu.id = "suggest-menu";
    SECTIONS.forEach((section, i) => {
      if (i > 0) menu.appendChild(this._el("div", "suggest-menu-divider"));
      if (section.label) menu.appendChild(this._el("div", "suggest-menu-section", section.label));
      for (const [action, text] of section.items) {
        const btn = this._el("button", "suggest-menu-item", text);
        btn.type = "button";
        btn.dataset.action = action;
        btn.dataset.instruction = PRESETS[action].instruction;
        btn.addEventListener("click", () => this._submit(PRESETS[action].instruction, PRESETS[action].mode));
        menu.appendChild(btn);
      }
    });
    menu.appendChild(this._el("div", "suggest-menu-divider"));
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
    menu.appendChild(custom);
    document.body.appendChild(menu);
    this.menuEl = menu;
    this.inputEl = input;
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
}
