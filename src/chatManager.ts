/**
 * chatManager.ts - Ask-your-docs chat panel (Phase 9).
 *
 * Imports only ChatHistoryManager from chatHistory.ts (Phase 12); otherwise
 * follows the standalone-manager pattern of dirPicker.ts / paletteManager.ts
 * / outlineManager.ts. Reads the active root straight from the
 * `md-reader-state` localStorage key StateManager owns - same cross-manager
 * read-only precedent as searchManager.ts's `md-reader-dir-pins` read -
 * rather than importing StateManager. `submit()`'s generation-counter guard
 * mirrors dirPicker.ts's `fetchNearby()` exactly (TR §8): increment before
 * the fetch, re-check after the fetch resolves AND again after `.json()`.
 */

import { animate } from 'motion';
import { ChatHistoryManager } from './chatHistory';
import { parseChatMarkdown } from './chatMarkdown';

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
  private _emptyStateEl!: HTMLElement;
  private _historyPanelEl!: HTMLElement;
  private _chatTabBtn!: HTMLButtonElement;
  private _histTabBtn!: HTMLButtonElement;
  private _formEl!: HTMLFormElement;
  private _chatHistory!: ChatHistoryManager;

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

    const tabToggle = document.createElement('div');
    tabToggle.className = 'chat-tab-toggle';
    const chatTabBtn = document.createElement('button');
    chatTabBtn.type = 'button';
    chatTabBtn.className = 'chat-tab-btn is-active';
    chatTabBtn.textContent = 'Chat';
    const histTabBtn = document.createElement('button');
    histTabBtn.type = 'button';
    histTabBtn.className = 'chat-tab-btn';
    histTabBtn.textContent = 'History';
    tabToggle.append(chatTabBtn, histTabBtn);
    this._panelEl.appendChild(tabToggle);
    this._chatTabBtn = chatTabBtn;
    this._histTabBtn = histTabBtn;

    this._messagesEl = document.createElement('div');
    this._messagesEl.id = 'chat-messages';

    this._emptyStateEl = document.createElement('div');
    this._emptyStateEl.className = 'chat-empty-state';
    const explainer = document.createElement('p');
    explainer.textContent = 'Ask a question about the docs in this project.';
    this._emptyStateEl.appendChild(explainer);

    const prompts = [
      'What does this project do?',
      'What are the main components?',
      'Where is the API documented?',
      'What changed in the latest phase?',
    ];
    for (const text of prompts) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chat-sample-prompt';
      btn.textContent = text;
      btn.addEventListener('click', () => void this.submit(text));
      this._emptyStateEl.appendChild(btn);
    }
    this._messagesEl.appendChild(this._emptyStateEl);

    // Relative-link interception: AI answers render via the isolated marked
    // instance (no data-doc-link wiring), so a relative `.md` link would
    // otherwise navigate the browser to a 404. Block navigation for any
    // non-http(s) anchor; external links pass through unchanged.
    this._messagesEl.addEventListener('click', (e) => {
      const a = (e.target as Element).closest<HTMLAnchorElement>('a[href]');
      if (a && !/^https?:\/\//.test(a.getAttribute('href') ?? '')) {
        e.preventDefault();
      }
    });

    this._panelEl.appendChild(this._messagesEl);

    this._historyPanelEl = document.createElement('div');
    this._historyPanelEl.id = 'chat-history-panel';
    this._historyPanelEl.classList.add('hidden');
    this._panelEl.appendChild(this._historyPanelEl);

    this._chatHistory = new ChatHistoryManager(this._historyPanelEl, (q, a, s) =>
      this.showHistoryEntry(q, a, s),
    );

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
    smartLabel.append(this._smartCheckboxEl, 'Smart model');

    const submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.id = 'chat-submit';
    submitBtn.textContent = 'Ask';

    form.append(this._inputEl, smartLabel, submitBtn);
    this._panelEl.appendChild(form);
    this._formEl = form;

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const question = this._inputEl?.value.trim() ?? '';
      if (!question) return;
      if (this._inputEl) this._inputEl.value = '';
      void this.submit(question);
    });

    chatTabBtn.addEventListener('click', () => {
      chatTabBtn.classList.add('is-active');
      histTabBtn.classList.remove('is-active');
      this._messagesEl!.classList.remove('hidden');
      form.classList.remove('hidden');
      this._historyPanelEl.classList.add('hidden');
    });
    histTabBtn.addEventListener('click', () => {
      histTabBtn.classList.add('is-active');
      chatTabBtn.classList.remove('is-active');
      this._messagesEl!.classList.add('hidden');
      form.classList.add('hidden');
      this._historyPanelEl.classList.remove('hidden');
      void this._chatHistory?.onActivate();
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
    if (this._messagesEl) this._messagesEl.replaceChildren(this._emptyStateEl);
    this._loadingEl = null;
  }

  /**
   * Replays a stored Q&A into the Chat view. Makes NO network call and does
   * NOT bump `_generation` - it renders already-generated data only.
   */
  public showHistoryEntry(question: string, answer: string, sources: string[]): void {
    this._chatTabBtn.classList.add('is-active');
    this._histTabBtn.classList.remove('is-active');
    this._messagesEl!.classList.remove('hidden');
    this._formEl.classList.remove('hidden');
    this._historyPanelEl.classList.add('hidden');

    this.appendMessage('chat-msg chat-msg--user').textContent = question;
    this.renderAnswer({ answer, sources });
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
    this._emptyStateEl?.remove();
    const el = document.createElement('div');
    el.className = className;
    this._messagesEl?.appendChild(el);
    if (this._messagesEl) this._messagesEl.scrollTop = this._messagesEl.scrollHeight;
    return el;
  }

  private renderAnswer(data: AskResponse): void {
    const el = this.appendMessage('chat-msg chat-msg--ai');
    el.innerHTML = parseChatMarkdown(data.answer ?? '');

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
