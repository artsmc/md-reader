# Phase 18 — In-Place Editing: Feature Requirement Document

**Date:** 2026-07-08
**Status:** Approved for implementation
**Feature identifier:** `in-place-editing`

---

## 1. Business Objective

md-reader is the daily navigation interface into large markdown corpora (`specs/`, `memory-bank/`, planning documents, CLAUDE.md files). Users constantly make small, targeted edits — marking tasks complete, updating decisions, fixing typos, amending spec details — but currently must switch to a separate editor to do so. Every such switch breaks reading context and adds friction to a workflow that is primarily one of _reading with occasional editing_.

The goal of this phase is to make md-reader a competent primary edit surface for `.md` files: users should be able to open a file, read it, make an edit, and save — without leaving the browser tab.

---

## 2. Target Users

md-reader is a **single-user local tool** — no authentication, no multi-tenancy. All requirements in this document target that one user running the tool locally. Security requirements around path traversal still apply (see Section 7) because the server is a long-running process and the write endpoint is the first mutation capability this tool has ever had.

---

## 3. User Stories & Acceptance Criteria

### US-01 — WYSIWYG Editing in Visual (Rendered) View

> As a user reading a rendered markdown file, I want to click an **Edit** button to enter WYSIWYG edit mode in the current view so I can make prose edits directly in the rendered HTML — and then click **Save** to persist them to disk.

**Acceptance criteria:**
- Clicking Edit in rendered mode makes `#content` `contenteditable`.
- The user can type, delete, and rearrange prose text.
- Clicking Save converts the edited DOM back to markdown (via the existing `turndownService`) and writes it to disk via the new write endpoint.
- On successful save, the in-memory cache is updated and the dirty indicator clears.
- Rendered diagram nodes (`.mermaid-wrap`, `.graphviz-wrap`, `.d2-wrap`) behave as atomic, non-editable islands — the cursor cannot enter their interior.
- Code blocks (`<pre><code>`) are similarly non-editable islands.

### US-02 — Syntax-Highlighted Editing in Raw View

> As a user in raw view, I want the read-only `<pre>` block to be replaced by a **syntax-highlighted source editor** so I can edit the raw markdown with code-editor UX (cursor positioning, Ctrl+S to save, keyboard shortcuts).

**Acceptance criteria:**
- Clicking Edit in raw mode replaces the read-only `<pre>` with a CodeMirror 6 editor instance.
- The editor is pre-populated with the current file's markdown source.
- The editor is themed to match the app's dark colour scheme (using existing CSS custom properties).
- Ctrl+S (or Cmd+S on macOS) triggers a save without leaving the editor.
- Clicking Save also triggers a save.
- On successful save, the in-memory cache is updated.

### US-03 — Unsaved-Changes Warning on Tab Close

> As a user with unsaved edits, I want a confirmation prompt before my tab is closed or I navigate to another file, so I cannot accidentally discard changes.

**Acceptance criteria:**
- Closing a tab with unsaved edits shows a browser-native `confirm()` dialog (or equivalent inline modal) before the tab is removed.
- Navigating to another file (tree click, palette, in-doc link) while dirty prompts the same warning.
- If the user confirms discard, edit mode exits without saving and navigation proceeds.
- If the user cancels, the tab and current file are preserved and nothing changes.

### US-04 — Concurrent Edit Conflict Detection

> As a user saving a file that another process has modified since I loaded it, I want to be informed of the conflict and given a choice between overwriting or reloading, so I never silently clobber an out-of-band change.

**Acceptance criteria:**
- The save request includes the `mtimeMs` recorded when the file was last loaded.
- The server compares that value to the file's current on-disk `mtimeMs`.
- If they differ, the server returns `409 Conflict` with the current disk content and current `mtimeMs`.
- The client shows a conflict dialog offering at minimum two choices: **Overwrite** (force-write the user's version) and **Reload** (discard edits and reload from disk).
- Overwrite sends a follow-up save request without an `expectedMtimeMs` (unconditional write).
- Reload exits edit mode and re-fetches the file.

### US-05 — Edit Mode Unavailability for Out-of-Scope Tabs

> As a user viewing an ad-hoc drop-in file or an HTML file, I want the Edit button to be visually disabled (or absent) so the boundary between editable and non-editable tabs is clear.

**Acceptance criteria:**
- The Edit button is disabled (greyed, non-clickable, with a tooltip) for:
  - Tabs with `adhoc:` paths (Phase 14 ad-hoc drag-and-drop files)
  - Tabs for `.html` / `.htm` files (Phase 7 iframe viewer)
- No edit mode can be entered for these tabs via any code path.

---

## 4. Explicit Scope Boundaries (Out of Scope — v1)

The following are **explicitly excluded** from Phase 18 and must not be implemented:

### 4.1 Ad-Hoc File Editing (Phase 14)

Ad-hoc files (paths beginning with `adhoc:`) are not under `ROOT_DIR` and are not accessible via the `resolveSafe()` guard. Their content is persisted via `adhocDb.js` (a SQLite store), not via the server filesystem write path. Editing and saving ad-hoc files would require a completely separate persistence path (a new `adhocDb.js` update route), different conflict semantics (no filesystem mtime), and different cache invalidation logic. This is deferred to a dedicated future phase.

### 4.2 HTML File Editing (Phase 7)

`.html` / `.htm` files are rendered via a sandboxed `<iframe>` (not through the `marked` → turndown pipeline). Neither the WYSIWYG contenteditable approach nor the markdown-source CodeMirror approach applies to their content type. HTML file editing is out of scope for this phase.

---

## 5. Known Limitations (WYSIWYG v1)

### 5.1 New Internal Doc-Links Cannot Be Authored in WYSIWYG Mode

Internal doc-links render as `<a href="#" data-doc-link="...">` — the real `href` is always `#`, not a navigable URL. A user cannot hand-type a new `[text](path/to/file.md)` internal link in the contenteditable visual surface and expect md-reader's navigation to pick it up after a roundtrip through `turndownService`. The turndown `resolvedLink` rule reads `data-md-href` (set by the `marked` renderer on the original render), which does not exist on newly typed anchor tags.

**Consequence:** Authoring *new* internal doc-links is a raw-mode-only operation in v1. Existing links survive a WYSIWYG edit roundtrip correctly (the DOM node has `data-md-href` and the turndown rule fires). Only hand-authored new links are affected.

This limitation is accepted for v1. It should be documented in the UI (e.g. a tooltip or help text near the WYSIWYG edit mode).

---

## 6. Non-Goals

- **Autosave** — Autosave requires either high-frequency endpoint polling (spams the conflict check) or debounce+merge logic that is substantial additional scope. Explicit Save is correct for v1. Autosave is a **named non-goal** for this phase.
- **Edit history / version control** — beyond the browser's built-in undo (contenteditable) and CodeMirror's undo stack. No per-save history snapshots.
- **Collaborative editing** — single-user tool; no real-time sync.
- **Editing ad-hoc files** — see Section 4.1.
- **Editing HTML files** — see Section 4.2.
- **In-diff view for conflicts** — conflict resolution dialog offers Overwrite or Reload only in v1; a side-by-side diff view is a future enhancement.

---

## 7. Security Requirements

The write endpoint (`PUT /api/file`) is the **first mutation capability** this tool has ever had. All prior endpoints are read-only. The following requirements apply with heightened scrutiny:

- The write endpoint MUST route the incoming path through `resolveSafe()` before any filesystem operation.
- If `resolveSafe()` returns `null` (path resolves outside `ROOT_DIR`), the server MUST return `400` and MUST NOT touch the filesystem.
- The endpoint MUST validate that the path ends with `.md` before processing.
- The endpoint MUST perform `fs.stat()` before `fs.writeFile()` (for the mtime conflict check), which provides a second confirmation that the path exists within the expected location.
- The response MUST NOT echo back or log the full file content on errors, only error codes.

See TR.md Section 3 for the full write endpoint contract.

---

## 8. Success Metrics

| Metric | Target |
|---|---|
| Round-trip fidelity: open → WYSIWYG edit prose → save → reload | 100% content identical for prose edits |
| Round-trip fidelity: open → raw edit → save → reload | 100% content identical |
| Conflict detection | 100% detection rate when mtime has changed between load and save |
| Path traversal: attempt to write outside ROOT_DIR | 100% rejected with 400, no write occurs |
| Edit mode available for: tree-based .md tabs | 100% |
| Edit mode disabled for: adhoc tabs + HTML tabs | 100% |
| Diagram islands: cursor cannot enter SVG interior in WYSIWYG mode | 100% |

---

## 9. Integration with Product Roadmap

Phase 18 depends on all prior phases being stable:
- Phase 7 (HTML viewer) — establishes the adhoc/html tab distinction this phase must gate on.
- Phase 14 (Ad-hoc files) — establishes the `adhoc:` path convention this phase must exclude.
- Phases 8–10 (diagram rendering) — establishes the `.mermaid-wrap` / `.graphviz-wrap` / `.d2-wrap` island structure that WYSIWYG edit mode must mark non-editable.

Phase 18 does not block any known future phase, but enables a richer daily-driver experience for all subsequent phases that produce markdown output (specs, memory-bank updates, etc.).
