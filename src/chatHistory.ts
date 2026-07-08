/**
 * chatHistory.ts - Chat panel History tab (Phase 12).
 *
 * Standalone module, no src imports (mirrors dirPicker.ts / paletteManager.ts
 * / outlineManager.ts). Owns the History-tab fetch/render logic: fetches past
 * single-turn Q&A results for the active root from /api/ask-history, renders a
 * clickable list, and clears the current root's ask history via DELETE. Reads
 * the active root straight from the `md-reader-state` localStorage key rather
 * than importing StateManager - the same read-only cross-manager precedent as
 * searchManager.ts's `md-reader-dir-pins` read, and an intentional duplicate of
 * chatManager.ts's own getCurrentRoot() (per CLAUDE.md convention).
 */

const STATE_KEY = 'md-reader-state';

interface HistoryEntry {
  id: number;
  root: string;
  createdAt: number;
  question: string;
  answer: string;
  sources: string[];
  model: string;
}

export class ChatHistoryManager {
  private readonly _containerEl: HTMLElement;
  private readonly _onRestore: (q: string, a: string, sources: string[]) => void;

  constructor(
    containerEl: HTMLElement,
    onRestore: (q: string, a: string, sources: string[]) => void,
  ) {
    this._containerEl = containerEl;
    this._onRestore = onRestore;
  }

  /** Called whenever the History tab is activated. Fetches and re-renders. */
  public async onActivate(): Promise<void> {
    const root = this._getCurrentRoot();
    this._containerEl.replaceChildren();
    if (!root) {
      this._renderEmpty();
      return;
    }

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'chat-history-clear-btn';
    clearBtn.textContent = 'Clear history';
    clearBtn.addEventListener('click', () => void this._clearHistory(root));
    this._containerEl.appendChild(clearBtn);

    try {
      const res = await fetch(`/api/ask-history?root=${encodeURIComponent(root)}&limit=50`);
      if (!res.ok) {
        this._renderEmpty();
        return;
      }
      const { history } = (await res.json()) as { history: HistoryEntry[] };
      if (!history.length) {
        this._renderEmpty();
        return;
      }
      for (const entry of history) this._renderEntry(entry);
    } catch {
      this._renderEmpty();
    }
  }

  private _renderEntry(entry: HistoryEntry): void {
    const item = document.createElement('div');
    item.className = 'chat-history-item';

    const preview = document.createElement('span');
    preview.className = 'chat-history-question';
    preview.textContent = entry.question;

    const ts = document.createElement('span');
    ts.className = 'chat-history-ts';
    ts.textContent = this._formatRelativeTime(entry.createdAt);

    item.append(preview, ts);
    item.addEventListener('click', () =>
      this._onRestore(entry.question, entry.answer, entry.sources),
    );
    this._containerEl.appendChild(item);
  }

  private _renderEmpty(): void {
    const el = document.createElement('div');
    el.className = 'chat-history-empty';
    el.textContent = 'No questions asked yet in this project.';
    this._containerEl.appendChild(el);
  }

  private async _clearHistory(root: string): Promise<void> {
    try {
      await fetch(`/api/ask-history?root=${encodeURIComponent(root)}`, {
        method: 'DELETE',
      });
    } catch {
      /* swallow */
    }
    this._containerEl.replaceChildren();
    this._renderEmpty();
  }

  /** Duplicates chatManager.ts's getCurrentRoot() - intentional per CLAUDE.md convention. */
  private _getCurrentRoot(): string {
    try {
      const raw = localStorage.getItem(STATE_KEY);
      if (!raw) return '';
      const parsed = JSON.parse(raw) as { rootDir?: string };
      return typeof parsed.rootDir === 'string' ? parsed.rootDir : '';
    } catch {
      return '';
    }
  }

  private _formatRelativeTime(ms: number): string {
    const diff = Date.now() - ms;
    if (diff < 60_000) return 'just now';
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
    return new Date(ms).toLocaleDateString();
  }
}
