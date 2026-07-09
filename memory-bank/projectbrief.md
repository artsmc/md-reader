# Project Brief

## Project Name
md-reader

## Core Purpose
A local, single-user markdown browser for `/home/artsmc/applications` (and any
directory the user points it at) with Mermaid diagram rendering, a fast
sidebar file tree, and a raw/rendered dual view.

## Key Objectives
- Browse and read markdown files across nested project directories without
  leaving the terminal-adjacent workflow
- Render Mermaid/Graphviz/D2 diagrams inline with pan/zoom support
- Let the user switch which root directory is being browsed at runtime,
  without restarting the server
- Keep the codebase small, modular, and dependency-light (no frontend
  framework, no bundler lock-in beyond Vite)
- Edit markdown in place (WYSIWYG or raw/CodeMirror) with conflict-safe
  saving, and accelerate edits with an AI action menu (preset rewrites,
  tone changes, or custom instructions) — added Phases 18–20

## Scope
**In scope:**
- Serving and rendering `.md` files from a configurable root directory
- Sidebar tree navigation, tabs, search across file contents, backlinks
  ("what links here")
- Visual (rendered) and Raw (markdown source) view modes
- In-place editing of tree-based `.md` files (WYSIWYG + CodeMirror), with
  mtime-based conflict detection on save
- AI-assisted editing: ask-your-docs Q&A chat panel, and an AI action menu
  for rewriting/improving selected passages — both backed by an isolated
  `ai-service/` subprocess, degrading gracefully if it isn't running
- Copy-to-clipboard for highlighted text/markdown
- Runtime root-directory switching with an autocomplete directory picker
- PWA installability (offline app-shell caching via service worker)

**Out of scope:**
- Multi-user / remote deployment (this is a localhost, single-user tool)
- Editing ad-hoc (drag-and-drop) files or `.html`/`.htm` files — only
  tree-based `.md` files are editable
- Authentication or access control

## Success Criteria
- Opening any `.md` file under the root renders correctly, including
  Mermaid diagrams and relative asset links
- Switching root directories updates the tree without a page reload and
  persists across restarts
- `npm run lint`, `npm run type-check`, and `npm run build` stay clean as
  features are added
