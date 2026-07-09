/**
 * editorRaw.ts - CodeMirror 6 mount/destroy for raw-mode editing (Phase 18).
 *
 * Split out of editManager.ts to keep that file under the ~150-line SRP
 * limit (CLAUDE.md). No `src/` imports of its own - a standalone leaf that
 * only receives callbacks/primitives from editManager.ts, matching
 * outlineManager.ts/backlinksManager.ts's "standalone leaf" convention.
 *
 * All @codemirror/* packages are dynamically imported here, never at module
 * load time - mirrors the D2/Graphviz lazy-import pattern in rendering.ts.
 * Vite code-splits these into their own chunk; users who never enter raw
 * edit mode never download them.
 */

export interface RawEditorHandle {
  getDoc(): string;
  destroy(): void;
}

export interface RawEditorCallbacks {
  onDirty: () => void;
  onSave: () => void;
}

/** Mounts a themed, markdown-aware CodeMirror 6 EditorView into `container`. */
export async function mountRawEditor(
  container: HTMLElement,
  initialDoc: string,
  callbacks: RawEditorCallbacks,
): Promise<RawEditorHandle> {
  const [{ EditorState }, { EditorView, keymap }, { markdown }, { syntaxHighlighting, defaultHighlightStyle }, { defaultKeymap, history, historyKeymap }] =
    await Promise.all([
      import('@codemirror/state'),
      import('@codemirror/view'),
      import('@codemirror/lang-markdown'),
      import('@codemirror/language'),
      import('@codemirror/commands'),
    ]);

  const theme = EditorView.theme({
    '&': { backgroundColor: 'var(--bg)', color: 'var(--text)', height: '100%' },
    '.cm-content': { caretColor: 'var(--accent)' },
    '.cm-gutters': { backgroundColor: 'var(--bg-panel)', borderRight: '1px solid var(--border)' },
    '.cm-activeLineGutter': { backgroundColor: 'var(--bg)' },
    '.cm-selectionBackground': { backgroundColor: 'rgba(90, 169, 230, 0.2)' },
    '&.cm-focused .cm-selectionBackground': { backgroundColor: 'rgba(90, 169, 230, 0.35)' },
    '.cm-cursor': { borderLeftColor: 'var(--accent)' },
  });

  const editorState = EditorState.create({
    doc: initialDoc,
    extensions: [
      history(),
      markdown(),
      syntaxHighlighting(defaultHighlightStyle),
      theme,
      keymap.of([
        { key: 'Mod-s', run: () => { callbacks.onSave(); return true; } },
        ...defaultKeymap,
        ...historyKeymap,
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) callbacks.onDirty();
      }),
    ],
  });

  const view = new EditorView({ state: editorState, parent: container });

  return {
    getDoc: () => view.state.doc.toString(),
    destroy: () => view.destroy(),
  };
}
