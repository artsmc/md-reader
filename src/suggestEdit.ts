/**
 * suggestEdit.ts - AI snippet-suggestion panel (Phase 19). Standalone module
 * (no src/ imports, like paletteManager.ts): owns a fixed-position overlay that
 * requests an AI rewrite of a selected markdown snippet, previews it, and
 * applies it into the live rendered DOM on Accept. All app dependencies are
 * injected by app.ts. `marked` is an ambient UMD global (types.d.ts) accessed
 * via `marked.parse(...) as string` (the rendering.ts cast); never imported.
 */

const CONTEXT_CAP = 8000;

/** Whether a suggestion replaces the selection in place, or is inserted after it (Phase 22). Defined locally (not imported from suggestMenu.ts) to keep this module standalone. */
type SuggestMode = "replace" | "continue";

/** Dependencies injected by app.ts. enterEditMode is synchronous + idempotent. */
export interface SuggestEditCallbacks {
  enterEditMode: () => void;
  markDirty: () => void;
  getCurrentPath: () => string | null;
  getFileContent: (path: string) => string | undefined;
}

/** A single action button: [label, cssClass, click handler]. */
type ActionSpec = [string, string, () => void];

export class SuggestEditManager {
  private panelEl: HTMLElement | null = null;
  private loadingEl: HTMLElement | null = null;
  private resultEl: HTMLElement | null = null;
  private errorEl: HTMLElement | null = null;
  private actionsEl: HTMLElement | null = null;
  private _open = false;

  constructor(private readonly callbacks: SuggestEditCallbacks) {}

  /** Whether the panel is visible - consulted by app.ts's Escape chain. */
  public isOpen(): boolean {
    return this._open;
  }

  /**
   * Requests a rewrite of `snippet`, showing a loading state immediately.
   * `range` is a pre-cloned Range (survives selection collapse); `capturedPath`
   * is the tab path at trigger time, re-checked on Accept. No click-away handler
   * is wired, so a click while loading never cancels the request (FRD US-01).
   */
  public async trigger(
    snippet: string,
    range: Range,
    capturedPath: string,
    instruction: string,
    mode: SuggestMode,
  ): Promise<void> {
    const panel = this._ensurePanel();
    this._showLoading();
    panel.classList.remove('hidden');
    this._open = true;
    const context = (this.callbacks.getFileContent(capturedPath) ?? '').slice(0, CONTEXT_CAP);
    try {
      const res = await fetch('/api/suggest-edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snippet, context, model: 'cheap', instruction }),
      });
      if (!res.ok) {
        let code = '';
        try {
          code = ((await res.json()) as { error?: string }).error ?? '';
        } catch {
          /* non-JSON error body - fall back to status-based mapping */
        }
        this._showNotice(this._errorMessage(res.status, code));
        return;
      }
      const data = (await res.json()) as { suggestion?: string };
      this._showResult(data.suggestion ?? '', range, capturedPath, mode);
    } catch {
      this._showNotice('Request timed out'); // no response: unreachable / dropped / timeout
    }
  }

  /** Applies `suggestion` into the captured range, guarding against a tab switch. */
  private applyAccept(suggestion: string, range: Range, capturedPath: string, mode: SuggestMode): void {
    if (this.callbacks.getCurrentPath() !== capturedPath) {
      this._showNotice('Tab changed — cannot apply suggestion');
      return;
    }
    this.callbacks.enterEditMode();
    const tmp = document.createElement('div');
    tmp.innerHTML = marked.parse(suggestion) as string;
    const frag = document.createDocumentFragment();
    while (tmp.firstChild) frag.appendChild(tmp.firstChild);
    if (mode === 'replace') {
      range.deleteContents();
      range.insertNode(frag);
    } else {
      // Insert as a sibling AFTER the enclosing block, not at the raw collapsed
      // point — that point is still inside the block (e.g. a <p>), so
      // range.insertNode() there would nest the new block element inside it.
      const endNode = range.endContainer;
      const endEl = endNode.nodeType === Node.TEXT_NODE ? endNode.parentElement : (endNode as Element);
      const block = endEl?.closest('p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th, pre');
      if (block?.parentNode) {
        block.parentNode.insertBefore(frag, block.nextSibling);
      } else {
        range.collapse(false);
        range.insertNode(frag);
      }
    }
    this.callbacks.markDirty();
    this.closePanel();
  }

  /** Hides the panel and resets it to a clean loading-state shell for next time. */
  public closePanel(): void {
    if (this.panelEl) {
      this.panelEl.classList.add('hidden');
      this._showLoading();
    }
    this._open = false;
  }

  private _errorMessage(status: number, code: string): string {
    if (code === 'proxy_error') return 'Request timed out'; // server timeout (FRD US-05)
    if (status === 503) return 'AI service unavailable'; // service down (FRD US-04)
    return 'Something went wrong';
  }

  private _showLoading(): void {
    this._setState(true, false, false);
    this._setActions();
  }

  private _showResult(suggestion: string, range: Range, capturedPath: string, mode: SuggestMode): void {
    this._setState(false, true, false);
    this.resultEl!.textContent = suggestion;
    this._setActions(
      ['Accept', 'suggest-accept', () => this.applyAccept(suggestion, range, capturedPath, mode)],
      ['Reject', 'suggest-reject', () => this.closePanel()],
    );
  }

  /** Error / tab-change state: a message plus a single Dismiss button. */
  private _showNotice(message: string): void {
    this._setState(false, false, true);
    this.errorEl!.textContent = message;
    this._setActions(['Dismiss', 'suggest-reject', () => this.closePanel()]);
  }

  /** Toggles the three body regions + the CSS `is-loading` modifier in one shot. */
  private _setState(loading: boolean, result: boolean, error: boolean): void {
    this.panelEl!.classList.toggle('is-loading', loading);
    this.loadingEl!.hidden = !loading;
    this.resultEl!.hidden = !result;
    this.errorEl!.hidden = !error;
  }

  private _setActions(...specs: ActionSpec[]): void {
    this.actionsEl!.innerHTML = '';
    this.actionsEl!.hidden = specs.length === 0;
    for (const [label, cls, fn] of specs) {
      const btn = this._button(label, cls);
      btn.addEventListener('click', fn);
      this.actionsEl!.appendChild(btn);
    }
  }

  private _button(label: string, className: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.textContent = label;
    return btn;
  }

  private _region(tag: string, className: string, text?: string): HTMLElement {
    const el = document.createElement(tag);
    el.className = className;
    if (text) el.textContent = text;
    return el;
  }

  /** Builds the panel DOM once (hidden), reusing it on later triggers. */
  private _ensurePanel(): HTMLElement {
    if (this.panelEl) return this.panelEl;
    const panel = document.createElement('div');
    panel.id = 'suggest-panel';
    panel.className = 'suggest-panel hidden';
    const close = this._button('×', 'suggest-close');
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => this.closePanel());
    this.loadingEl = this._region('div', 'suggest-loading', 'Generating…');
    this.resultEl = this._region('pre', 'suggest-result');
    this.errorEl = this._region('div', 'suggest-error');
    this.actionsEl = this._region('div', 'suggest-actions');
    panel.append(close, this.loadingEl, this.resultEl, this.errorEl, this.actionsEl);
    document.body.appendChild(panel);
    this.panelEl = panel;
    return panel;
  }
}
