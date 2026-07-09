# Product Context

## User Problems
- Markdown documentation is scattered across many project directories
  (`applications/`, `piee/`, `tools/`, etc.) with no single place to browse
  it with rendered diagrams
- Switching which project's docs you're reading previously required
  restarting the server with a different `MD_READER_ROOT` env var
- Recalling or discovering sibling/related directories by typing a full
  path from memory is error-prone

## Solution Approach
A lightweight Express + Vite app that serves a chosen root directory as a
browsable markdown tree, with a client-side SPA shell (vanilla TypeScript,
no framework) handling tabs, view-mode switching, and search. Root
directory is now switchable at runtime via a modal with autocomplete.

## User Experience Goals
- Near-instant tab switching and search (everything client-cached per tab)
- Root switching feels like a lightweight command-palette action, not a
  page navigation
- Visual mode should look like a polished reading view; Raw mode should
  look like a code editor view
- Never lose scroll position or open tabs across a reload

## Key Features
- Sidebar file tree with folder filter/hide; backlinks panel ("what links
  here") sibling to the heading outline/TOC panel
- Tabs with persisted state (open tabs, active tab, scroll position),
  including ad-hoc drag-and-drop files from outside the active root
- Visual/Raw view toggle per file; in-place editing in both modes
  (WYSIWYG in Visual, CodeMirror 6 in Raw) with mtime-based conflict
  detection on save
- Mermaid/Graphviz/D2 diagram rendering with pan/zoom + shared lightbox
- HTML mini-browser (sandboxed iframe) and full-screen presentation mode
  for both markdown slide decks and HTML decks
- Cross-file and cross-root content search; fuzzy quick-open (Ctrl/Cmd+P)
- Copy-highlighted-text popover (visual & raw mode), plus an AI action
  menu on the same selection (rewrite/grammar/tone presets or a custom
  instruction) with Accept/Reject before anything touches the document
- Ask-your-docs AI chat panel with onboarding and question history
- Runtime root directory switcher with autocomplete (recent + nearby dirs)
- Local activity logging (SQLite); PWA installability
