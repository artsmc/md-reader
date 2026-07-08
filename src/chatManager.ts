/**
 * chatManager.ts - Ask-your-docs chat panel (Phase 9).
 *
 * Standalone module, no src imports (mirrors dirPicker.ts / paletteManager.ts
 * / outlineManager.ts). Reads the active root straight from the
 * `md-reader-state` localStorage key StateManager owns - same cross-manager
 * read-only precedent as searchManager.ts's `md-reader-dir-pins` read -
 * rather than importing StateManager. `submit()`'s generation-counter guard
 * mirrors dirPicker.ts's `fetchNearby()` exactly (TR §8): increment before
 * the fetch, re-check after the fetch resolves AND again after `.json()`.
 */

import { animate } from 'motion';

const STATE_KEY = 'md-reader-state';
const ANIMATION_DURATION = 0.2;
const ANIMATION_EASE = 'easeOut';

interface AskResponse {
  answer?: string;
  sources?: string[];
}

/** Owns the ask-your-docs chat panel: its DOM, submit flow, and open/close state. */
export class ChatManager {
  private _panelEl: HTMLElement;
  private _toggleBtnEl: HTMLElement;
  private _messagesEl: HTMLElement | null = null;
  private _inputEl: HTMLInputElement | null = null;
  private _smartCheckboxEl: HTMLInputElement | null = null;
  private _loadingEl: HTMLElement | null = null;
  private _generation = 0;

  constructor(panelEl: HTMLElement, toggleBtnEl: HTMLElement) {
    this._panelEl = panelEl;
    this._toggleBtnEl = toggleBtnEl;
  }

  /** Injects the panel DOM and attaches every event listener, including the toolbar toggle. */
  public init(): void {
    const header = document.createElement('div');
    header.className = 'chat-header';

    const title = document.createElement('span');
    title.className = 'chat-title';
    title.textContent = 'Ask your docs';
    header.appendChild(title);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'chat-close';
    closeBtn.title = 'Close';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => this.close());
    header.appendChild(closeBtn);

    this._panelEl.appendChild(header);

    this._messagesEl = document.createElement('div');
    this._messagesEl.id = 'chat-messages';
    this._panelEl.appendChild(this._messagesEl);

    const form = document.createElement('form');
    form.id = 'chat-input-row';

    this._inputEl = document.createElement('input');
    this._inputEl.type = 'text';
    this._inputEl.id = 'chat-input';
    this._inputEl.placeholder = 'Ask a question about these docs...';
    this._inputEl.autocomplete = 'off';

    const smartLabel = document.createElement('label');
    smartLabel.id = 'chat-smart-label';
    this._smartCheckboxEl = document.createElement('input');
    this._smartCheckboxEl.type = 'checkbox';
    this._smartCheckboxEl.id = 'chat-smart-toggle';
    smartLabel.append(this._smartCheckboxEl, document.createTextNode('Smart model'));

    const submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.id = 'chat-submit';
    submitBtn.textContent = 'Ask';

    form.append(this._inputEl, smartLabel, submitBtn);
    this._panelEl.appendChild(form);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const question = this._inputEl?.value.trim() ?? '';
      if (!question) return;
      if (this._inputEl) this._inputEl.value = '';
      void this.submit(question);
    });

    this._toggleBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.isOpen()) this.close();
      else this.open();
    });
  }

  /** Increments the generation counter (discarding any in-flight request) and clears the panel. */
  public reset(): void {
    this._generation++;
    if (this._messagesEl) this._messagesEl.replaceChildren();
    this._loadingEl = null;
  }

  public isOpen(): boolean {
    return !this._panelEl.classList.contains('hidden');
  }

  public open(): void {
    this._panelEl.classList.remove('hidden');
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // No animation ran, but a PRIOR animated close may have left this
      // panel's transform/opacity committed at its off-screen end state -
      // clear them so it actually renders at its normal resting position
      // instead of "open" (hidden class removed) yet invisible.
      this._panelEl.style.transform = '';
      this._panelEl.style.opacity = '';
      this._inputEl?.focus();
      return;
    }
    animate(
      this._panelEl,
      { transform: ['translateX(100%)', 'translateX(0%)'], opacity: [0, 1] },
      { duration: ANIMATION_DURATION, ease: ANIMATION_EASE },
    );
    this._inputEl?.focus();
  }

  public close(): void {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this._panelEl.classList.add('hidden');
      this._panelEl.style.transform = '';
      this._panelEl.style.opacity = '';
      return;
    }
    animate(
      this._panelEl,
      { transform: ['translateX(0%)', 'translateX(100%)'], opacity: [1, 0] },
      { duration: ANIMATION_DURATION, ease: ANIMATION_EASE },
    ).then(() => {
      this._panelEl.classList.add('hidden');
    });
  }

  /** Reads the current root from the StateManager-owned localStorage key. Silent-catch, empty fallback. */
  private getCurrentRoot(): string {
    try {
      const raw = localStorage.getItem(STATE_KEY);
      if (!raw) return '';
      const parsed = JSON.parse(raw) as { rootDir?: string };
      return typeof parsed.rootDir === 'string' ? parsed.rootDir : '';
    } catch {
      return '';
    }
  }

  private appendMessage(className: string): HTMLElement {
    const el = document.createElement('div');
    el.className = className;
    this._messagesEl?.appendChild(el);
    if (this._messagesEl) this._messagesEl.scrollTop = this._messagesEl.scrollHeight;
    return el;
  }

  private renderAnswer(data: AskResponse): void {
    const el = this.appendMessage('chat-msg chat-msg--ai');
    el.appendChild(document.createTextNode(data.answer ?? ''));

    const sources = data.sources ?? [];
    if (sources.length > 0) {
      const sourcesEl = document.createElement('div');
      sourcesEl.className = 'chat-sources';
      sourcesEl.textContent = 'Sources: ' + sources.join(', ');
      el.appendChild(sourcesEl);
    }
  }

  private renderError(message: string): void {
    this.appendMessage('chat-msg chat-msg--error').textContent = message;
  }

  /**
   * Submits `question` to /api/ask, guarded by the generation counter
   * (see module doc comment). Silently discards the response if `reset()`
   * (root switch) ran while the request was in flight.
   */
  private async submit(question: string): Promise<void> {
    this._generation++;
    const generation = this._generation;

    this.appendMessage('chat-msg chat-msg--user').textContent = question;
    this._loadingEl = this.appendMessage('chat-msg chat-msg--loading');
    this._loadingEl.textContent = 'Thinking...';

    const model = this._smartCheckboxEl?.checked ? 'smart' : 'cheap';

    try {
      const res = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, root: this.getCurrentRoot(), model }),
      });

      if (generation !== this._generation) return;

      if (!res.ok) {
        this._loadingEl?.remove();
        if (res.status === 503) this.renderError('AI service unavailable');
        else if (res.status === 502) this.renderError('AI backend unreachable');
        else this.renderError('Request failed');
        return;
      }

      const data = (await res.json()) as AskResponse;

      if (generation !== this._generation) return;

      this._loadingEl?.remove();
      this.renderAnswer(data);
    } catch {
      if (generation !== this._generation) return;
      this._loadingEl?.remove();
      this.renderError('Request failed');
    }
  }
}
