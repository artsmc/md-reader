# Feature Requirements Document: Autocomplete Directory Picker

## Overview

**Feature:** Autocomplete Directory Picker
**Feature ID:** autocomplete-dir-picker
**Phase:** md-reader Phase 2
**Date:** 2026-07-08

When the root directory modal is open, users must type full paths from memory.
This feature adds a suggestion dropdown below `#root-input` that surfaces two
categories: recently used directories (from localStorage) and filesystem siblings
of the currently typed path (fetched from a new backend endpoint). Suggestions are
navigable by keyboard and selectable by click.

---

## Problem Statement

Phase 1 added runtime root switching, but the text input provides no discovery
assistance. Switching between commonly-used roots requires memorising full absolute
paths. A suggestion dropdown eliminates this for the two most common patterns:
returning to a previously used root, and picking a peer directory to the current one.

---

## Target Users

Single-user, localhost deployment. The developer running `md-reader` who switches
between project directories frequently within a session.

---

## User Stories

**US-1 — Recall recent directories**
As a user, when I open the root modal, I want to immediately see directories I have
recently used so that I can re-select a previous root without retyping it.

**US-2 — Discover siblings while typing**
As a user, when I type a partial path into the root input, I want to see matching
sibling directories so that I can find the right path without memorising exact names.

**US-3 — Keyboard navigation**
As a user, I want to move through suggestions with arrow keys and confirm with Enter
so that I never have to leave the keyboard to pick a directory.

**US-4 — Click to select**
As a user, I want to click any suggestion to populate the input, so that I can use
the mouse when it is more convenient.

**US-5 — Escape is context-aware**
As a user, I want Escape to dismiss the dropdown first and the modal second, so that
closing suggestions does not also discard the modal.

---

## Acceptance Criteria

| ID | Criterion |
|----|-----------|
| AC-1 | Focusing `#root-input` (modal just opened) shows the recent-dirs dropdown if there are any saved entries (max 10). If no entries exist, no dropdown appears. |
| AC-2 | Typing in `#root-input` triggers a debounced call (≤200 ms) to `GET /api/nearby-dirs?path=<value>` and replaces the dropdown with sibling directory results, with the recent-dirs section above them when entries exist. |
| AC-3 | The dropdown renders within 500 ms of the debounce settling. |
| AC-4 | ArrowDown/ArrowUp move a visible highlight through all suggestions; navigation wraps at top and bottom. |
| AC-5 | Pressing Enter while a suggestion is highlighted populates `#root-input` with the full path of that suggestion and closes the dropdown. Enter does not auto-submit the modal. |
| AC-6 | Clicking a suggestion populates `#root-input` with its full path and closes the dropdown. |
| AC-7 | When the dropdown is open, Escape closes only the dropdown; a subsequent Escape closes the modal. When the dropdown is closed, Escape closes the modal (existing behavior unchanged). |
| AC-8 | After a successful root switch, the confirmed path is prepended to the recent-dirs list in localStorage, capped at 10 entries, de-duplicated (most-recent-first). |
| AC-9 | Clicking outside `#root-modal-inner` closes the dropdown (in addition to the modal, per existing behavior). |
| AC-10 | Clearing `#root-input` back to empty re-shows the recent-dirs list (if any). |
| AC-11 | If the nearby-dirs endpoint errors or times out, the dropdown closes silently — no error is surfaced to the user for suggestion failures. |
| AC-12 | All Phase 1 root-modal behaviors (confirm, cancel, inline error, Escape-to-close-modal) are unaffected. |

---

## Edge Cases and Error Scenarios

| Scenario | Expected Behaviour |
|----------|--------------------|
| Typed path does not exist | Server uses `dirname` of typed value; returns siblings of deepest existing ancestor. |
| Typed path is `/` | Endpoint lists top-level directories; results capped at 20. |
| Parent directory is unreadable (EACCES) | Endpoint returns `{ dirs: [] }`; dropdown shows only recent-dirs section (or nothing). |
| Symlink pointing to a directory | Followed with `statSync`; included in results if resolved target is a directory. |
| Broken symlink | `statSync` throws; entry silently skipped. |
| localStorage entry is corrupt JSON | Parsed as empty array; feature degrades silently, no error thrown. |
| Modal closed while an API call is in-flight | Response is discarded; no dropdown rendered after close. |
| User types faster than debounce window | Only the most recent keystroke triggers an API call. |
| Sibling list contains 20+ directories | Results capped at 20; dropdown scrolls vertically. |

---

## Success Metrics

- Dropdown appears within 500 ms of debounce settling for any path with up to 100 siblings.
- Recent-dirs list persists correctly across page reloads.
- No regressions to Phase 1 root-switch, tab management, keyboard shortcuts, or search.
- `GET /api/nearby-dirs` responds in under 100 ms for directories with up to 100 children.
