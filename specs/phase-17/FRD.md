# FRD — Backlinks Panel

**Feature ID:** backlinks-panel
**Phase:** md-reader Phase 17
**Status:** Draft
**Date:** 2026-07-08

---

## 1. Overview

md-reader's markdown corpora (specs/, memory-bank/, etc.) cross-reference each other constantly
via relative markdown links, but the tool only supports forward navigation — following a link
in the active document. There is no way to discover which other files reference the file
currently open. This makes it hard to find related docs or assess blast radius before editing
a heavily-referenced file.

The **backlinks panel** adds a collapsible sidebar panel — sibling to the existing heading-
outline panel — that lists every file in the current root that contains at least one relative
markdown link resolving to the active file. Each entry is clickable and navigates to the
linking file.

---

## 2. User Stories

| ID | Story |
|----|-------|
| US-1 | As a user reading a spec, I want to see which other files link to it so I can find related context without running a global search. |
| US-2 | As a user about to rename a memory-bank file, I want to know how many files reference it so I can assess the impact before making the change. |
| US-3 | As a user exploring an unfamiliar corpus, I want to gauge a file's importance by seeing how many other documents cite it. |
| US-4 | As a user, I want to click a backlink entry and navigate directly to the linking file without leaving the current view. |

---

## 3. Acceptance Criteria

| ID | Criterion |
|----|-----------|
| AC-1 | The backlinks panel renders in the sidebar as a collapsible section, toggled by a dedicated toolbar button adjacent to the outline-toggle button. |
| AC-2 | When a file is opened or its tab becomes active, the panel fetches and renders the list of files that link to it within the **current root only**. |
| AC-3 | Each backlink entry displays the linking file's filename and is clickable, opening that file via the existing `navigateTo` callback. |
| AC-4 | When the active file has no inbound links, the panel shows a "No backlinks found." empty-state message (mirrors `.outline-empty` convention). |
| AC-5 | While the fetch is in flight, the panel shows a "Loading…" placeholder so the user knows a request is pending. |
| AC-6 | Path resolution correctly handles `../` traversal, `./` prefixes, and bare relative segments — matching exactly what the frontend renderer does when a user clicks a link. |
| AC-7 | Fragment-only hrefs (`#heading`), external URLs (`http://`, `https://`, protocol-relative `//`), `mailto:`, and `data:` hrefs are NOT counted as backlinks. |
| AC-8 | The feature is scoped to the current root. Cross-root (pinned/recent) backlink lookup is explicitly out of scope for Phase 17. |
| AC-9 | All file reads on the server side route through the existing `resolveSafe()` guard. No path outside `ROOT_DIR` is ever read or returned. |
| AC-10 | Switching roots (POST /api/root) causes the next tab activation to fetch fresh backlinks from the new root; stale results from the previous root are never shown. |
| AC-11 | Switching between raw and rendered view modes does not clear or incorrectly re-render the backlinks panel; backlinks are file-level, not view-mode-dependent. |
| AC-12 | `npm run lint`, `npm run type-check`, and `npm run build` all pass clean after implementation. |

---

## 4. Edge Cases

| Case | Expected Behavior |
|------|------------------|
| File has no inbound links | Empty-state message: "No backlinks found." |
| File has 50+ inbound links | All shown; no client-side cap |
| Root has thousands of files | Fetch completes in the same order of magnitude as an `/api/search` call (sequential file walk + regex, no LLM/embedding calls) |
| Link uses `../../` traversal | Resolved correctly by the server-side `normalizeRelativePath` mirror |
| Link target includes `#heading` fragment | Fragment is stripped before matching; the link still counts as a backlink to the base file |
| Active file is in root (no subdirectory) | Normalization produces a correct single-segment relative path |
| Root switch while panel is open | Next tab activation re-fetches; stale results purged via `clear()` before the new fetch resolves |
| File self-links to itself | Self-references are excluded from the backlinks list |

---

## 5. Out of Scope (Phase 17)

- Cross-root backlink aggregation (pinned + recent roots)
- Backlinks for HTML files (`.html`/`.htm`) — index covers `.md` only
- Persistent or cached backlink index across server restarts
- Showing specific anchor text, line numbers, or snippet context per backlink
- Outbound-links panel (the converse direction)

---

## 6. Success Metrics

- Manual verification: opening a known cross-referenced file (e.g. `memory-bank/progress.md`)
  surfaces the expected referencing files in the panel
- Zero regressions to outline, search, tab navigation, or root-switch features
- Quality gate passes: lint + type-check + build clean
