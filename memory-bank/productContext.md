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
- Sidebar file tree with folder filter/hide
- Tabs with persisted state (open tabs, active tab, scroll position)
- Visual/Raw view toggle per file
- Mermaid diagram rendering with pan/zoom + lightbox
- Cross-file content search
- Copy-highlighted-text popover (visual & raw mode)
- Runtime root directory switcher with autocomplete (recent + nearby dirs)
