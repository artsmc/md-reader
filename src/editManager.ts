/**
 * editManager.ts - In-place editing lifecycle (Phase 18): WYSIWYG (rendered
 * view, contenteditable + turndown) and raw-mode (CodeMirror 6, lazy-loaded
 * via editorRaw.ts) edit modes, save, and mtime-based conflict resolution.
 *
 * Dependency graph: imports store.ts, fileManager.ts, domHelpers.ts
 * (turndownService), editorRaw.ts. Never imports rendering.ts - re-rendering
 * after a "Reload" conflict choice is delegated to the `requestReload`
 * callback injected by app.ts, which already owns that pipeline.
 *
 * "Discard" in rendered mode restores a snapshot of #content's innerHTML
 * taken on entry, rather than re-rendering from raw markdown - simpler, and
 * avoids re-running Mermaid/Graphviz/D2 for content that never changed.
 *
 * At ~230 lines this exceeds CLAUDE.md's ~150-line SRP guideline even after
 * splitting out editorRaw.ts (CodeMirror mount/destroy) and editWysiwyg.ts
 * (contenteditable DOM manipulation) - the two genuinely separable, reusable
 * concerns. What remains is the orchestration itself (mode-entry branching,
 * save, conflict resolution, dirty tracking, toolbar sync): a single state
 * machine whose steps share too much mutable state (_active, _activeMode,
 * _pendingConflictContent, the current path) to split further without
 * threading that state back and forth through extra callbacks - trading
 * line count for indirection rather than genuinely reducing complexity.
 */
import { appStore } from './store';
import { FileManager } from './fileManager';
import { turndownService } from './domHelpers';
import { mountRawEditor, RawEditorHandle } from './editorRaw';
import { enterWysiwygEdit, exitWysiwygEdit, WysiwygSession } from './editWysiwyg';

/** Minimal surface EditManager needs from ViewModeManager - avoids a circular import. */
export interface ViewModeToggle {
  disableToggle(): void;
  enableToggle(): void;
}

/** Owns edit-mode entry/exit, save, dirty tracking, and conflict resolution for the active tab. */
export class EditManager {
  private _contentEl!: HTMLElement;
  private _btnEdit!: HTMLButtonElement;
  private _btnSave!: HTMLButtonElement;
  private _btnCancel!: HTMLButtonElement;
  private _conflictModal!: HTMLElement;
  private _viewModeToggle: ViewModeToggle | null = null;

  private _active = false;
  private _activeMode: 'rendered' | 'raw' | null = null;
  private _wysiwygSession: WysiwygSession | null = null;
  private _rawEditor: RawEditorHandle | null = null;
  private _pendingConflictContent: string | null = null;

  constructor(
    private readonly fileManager: FileManager,
    private readonly requestReload: (path: string) => Promise<void>,
  ) {}

  /** Injected separately from the constructor to avoid a circular import with viewModes.ts. */
  setViewModeToggle(toggle: ViewModeToggle): void {
    this._viewModeToggle = toggle;
  }

  init(): void {
    this._contentEl = document.getElementById('content') as HTMLElement;
    this._btnEdit = document.getElementById('btn-edit') as HTMLButtonElement;
    this._btnSave = document.getElementById('btn-save') as HTMLButtonElement;
    this._btnCancel = document.getElementById('btn-cancel') as HTMLButtonElement;
    this._conflictModal = document.getElementById('conflict-modal') as HTMLElement;

    this._btnEdit.addEventListener('click', () => {
      const path = appStore.state.currentPath;
      if (path && this.isEditableTab(path)) this.enterEditMode();
    });
    this._btnSave.addEventListener('click', () => void this.save());
    this._btnCancel.addEventListener('click', () => {
      const path = appStore.state.currentPath;
      if (path && this.isDirty(path) && !confirm('Discard unsaved changes?')) return;
      void this.exitEditMode({ discard: true });
    });

    document.getElementById('conflict-overwrite')?.addEventListener('click', () => void this._resolveConflict('overwrite'));
    document.getElementById('conflict-reload')?.addEventListener('click', () => void this._resolveConflict('reload'));
    document.getElementById('conflict-cancel')?.addEventListener('click', () => this._resolveConflict('cancel'));
  }

  isDirty(path: string): boolean {
    return appStore.state.dirtyPaths.has(path);
  }

  isEditMode(): boolean {
    return this._active;
  }

  isEditableTab(path: string): boolean {
    return !FileManager.isAdhocPath(path) && !/\.html?$/i.test(path);
  }

  /** Public wrapper over _markDirty() — used by a future AI-suggestion feature to mark a file dirty without going through the full contenteditable/CodeMirror edit-entry flow. */
  markDirtyForPath(path: string): void {
    this._markDirty(path);
  }

  /** Call whenever the active tab changes, so the Edit button greys out for ad-hoc/HTML tabs. */
  syncEditButtonState(path: string | null): void {
    this._btnEdit.disabled = !path || !this.isEditableTab(path);
    this._btnEdit.title = this._btnEdit.disabled ? 'Editing not available for this file type' : '';
  }

  enterEditMode(): void {
    const { currentPath, viewMode } = appStore.state;
    if (!currentPath || this._active) return;

    this._active = true;
    this._activeMode = viewMode;
    appStore.setState((s) => ({ ...s, isEditing: true }));
    this._viewModeToggle?.disableToggle();
    this._toggleToolbar(true);

    if (viewMode === 'rendered') {
      this._wysiwygSession = enterWysiwygEdit(this._contentEl, () => this._markDirty(currentPath));
    } else {
      void this._enterRawEditMode(currentPath);
    }
  }

  private async _enterRawEditMode(path: string): Promise<void> {
    this._contentEl.querySelector('.raw-view')?.remove();
    const wrap = document.createElement('div');
    wrap.className = 'cm-editor-wrap';
    this._contentEl.appendChild(wrap);

    this._rawEditor = await mountRawEditor(wrap, this.fileManager.getContent(path) ?? '', {
      onDirty: () => this._markDirty(path),
      onSave: () => void this.save(),
    });
  }

  async exitEditMode(opts?: { discard?: boolean }): Promise<void> {
    if (!this._active) return;
    const path = appStore.state.currentPath;

    if (this._activeMode === 'rendered' && this._wysiwygSession) {
      exitWysiwygEdit(this._contentEl, this._wysiwygSession, opts?.discard ?? false);
      this._wysiwygSession = null;
    } else {
      this._rawEditor?.destroy();
      this._rawEditor = null;
      this._contentEl.querySelector('.cm-editor-wrap')?.remove();
      const pre = document.createElement('pre');
      pre.className = 'raw-view';
      pre.textContent = path ? this.fileManager.getContent(path) ?? '' : '';
      this._contentEl.appendChild(pre);
    }

    this._resetEditState(path);
  }

  /**
   * Resets edit-mode bookkeeping only - no #content DOM manipulation. Used
   * after a "Reload" conflict choice, where `requestReload` has already
   * fully replaced #content's children via the normal render pipeline;
   * running exitEditMode()'s DOM cleanup afterward would append a second,
   * duplicate `<pre class="raw-view">` (or no-op harmlessly for rendered
   * mode) on top of that fresh render.
   */
  private _resetEditState(path: string | null): void {
    if (path) this._clearDirty(path);
    this._active = false;
    this._activeMode = null;
    this._rawEditor = null;
    this._wysiwygSession = null;
    appStore.setState((s) => ({ ...s, isEditing: false }));
    this._viewModeToggle?.enableToggle();
    this._toggleToolbar(false);
  }

  async save(): Promise<void> {
    const path = appStore.state.currentPath;
    if (!path) return;

    const content = this._activeMode === 'rendered' ? turndownService.turndown(this._contentEl.innerHTML) : this._rawEditor?.getDoc() ?? '';

    this._btnSave.disabled = true;
    try {
      const res = await this._putFile(path, content, this.fileManager.getMtime(path));
      if (res.ok) {
        const data = (await res.json()) as { mtimeMs: number };
        this.fileManager.updateContent(path, content);
        this.fileManager.setMtime(path, data.mtimeMs);
        await this.exitEditMode();
      } else if (res.status === 409) {
        this._pendingConflictContent = content;
        this._conflictModal.classList.remove('hidden');
      } else {
        alert('Save failed. Please try again.');
      }
    } catch {
      alert('Save failed - network error.');
    } finally {
      this._btnSave.disabled = false;
    }
  }

  private async _resolveConflict(choice: 'overwrite' | 'reload' | 'cancel'): Promise<void> {
    this._conflictModal.classList.add('hidden');
    const path = appStore.state.currentPath;
    if (!path) return;

    if (choice === 'cancel') return;

    if (choice === 'overwrite' && this._pendingConflictContent !== null) {
      const res = await this._putFile(path, this._pendingConflictContent, undefined);
      if (res.ok) {
        const data = (await res.json()) as { mtimeMs: number };
        this.fileManager.updateContent(path, this._pendingConflictContent);
        this.fileManager.setMtime(path, data.mtimeMs);
        await this.exitEditMode();
      }
    } else if (choice === 'reload') {
      await this.requestReload(path);
      this._resetEditState(path);
    }
    this._pendingConflictContent = null;
  }

  private _putFile(path: string, content: string, expectedMtimeMs: number | undefined): Promise<Response> {
    return fetch('/api/file', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, content, expectedMtimeMs }),
    });
  }

  private _markDirty(path: string): void {
    appStore.setState((s) => ({ ...s, dirtyPaths: new Set([...s.dirtyPaths, path]) }));
    this._findTabEl(path)?.classList.add('is-dirty');
  }

  private _clearDirty(path: string): void {
    appStore.setState((s) => {
      const d = new Set(s.dirtyPaths);
      d.delete(path);
      return { ...s, dirtyPaths: d };
    });
    this._findTabEl(path)?.classList.remove('is-dirty');
  }

  private _findTabEl(path: string): HTMLElement | undefined {
    return Array.from(document.querySelectorAll<HTMLElement>('.tab')).find((t) => t.title === path);
  }

  private _toggleToolbar(editing: boolean): void {
    this._btnEdit.hidden = editing;
    this._btnSave.hidden = !editing;
    this._btnCancel.hidden = !editing;
  }
}
