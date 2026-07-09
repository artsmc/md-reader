/**
 * editWysiwyg.ts - contenteditable WYSIWYG edit-mode DOM logic (Phase 18).
 *
 * Split out of editManager.ts to keep that file under the ~150-line SRP
 * limit (CLAUDE.md). No `src/` imports of its own - a standalone leaf,
 * mirroring editorRaw.ts's shape. Marks rendered diagram wrappers, code
 * blocks, and images as non-editable islands so `turndownService`'s custom
 * rules (which depend on their exact DOM structure) can never be corrupted
 * by in-place typing.
 */

const ISLAND_SELECTORS = '.mermaid-wrap, .graphviz-wrap, .d2-wrap, pre, img';

export interface WysiwygSession {
  originalHTML: string;
  inputListener: () => void;
}

/** Makes `contentEl` editable, islands its diagram/code/image children, and returns state needed to exit cleanly. */
export function enterWysiwygEdit(contentEl: HTMLElement, onDirty: () => void): WysiwygSession {
  const originalHTML = contentEl.innerHTML;
  contentEl.contentEditable = 'true';
  contentEl.classList.add('edit-mode');
  contentEl.querySelectorAll<HTMLElement>(ISLAND_SELECTORS).forEach((el) => {
    el.contentEditable = 'false';
  });

  const inputListener = () => onDirty();
  contentEl.addEventListener('input', inputListener);

  return { originalHTML, inputListener };
}

/** Reverses `enterWysiwygEdit()`; restores `session.originalHTML` if `discard` is true. */
export function exitWysiwygEdit(contentEl: HTMLElement, session: WysiwygSession, discard: boolean): void {
  contentEl.removeEventListener('input', session.inputListener);
  contentEl.removeAttribute('contenteditable');
  contentEl.classList.remove('edit-mode');
  contentEl.querySelectorAll<HTMLElement>('[contenteditable="false"]').forEach((el) => el.removeAttribute('contenteditable'));
  if (discard) contentEl.innerHTML = session.originalHTML;
}
