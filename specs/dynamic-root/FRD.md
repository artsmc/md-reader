# Feature Requirements Document: Dynamic Root Directory Switcher

## Overview

**Feature:** Dynamic Root Directory Switcher
**Feature ID:** dynamic-root
**Date:** 2026-07-07

md-reader currently serves markdown files from a single directory configured at
process startup via the `MD_READER_ROOT` environment variable (defaulting to
`/home/artsmc/applications`). Users cannot change the browsed directory without
restarting the server. This feature makes the root directory switchable at
runtime from within the browser UI, without a page reload.

## Problem Statement

The root directory is hardcoded at server startup (`server.js:5`). Switching
between projects, repos, or document sets requires restarting the process with a
different env var. For a local developer tool this friction is unnecessary; the
user should be able to type a new path and have the sidebar reflect it
immediately.

## Target Users

Single-user, localhost deployment. The person running `md-reader` who wants to
browse files across multiple directory roots in a single browser session.

## User Stories

**US-1 — Switch root via header click**
As a user, I want to click the sidebar header and enter a new directory path so
that the file tree updates to show markdown files in that directory.

**US-2 — Validate path before switching**
As a user, I want to see an inline error if the path I typed does not exist or
is not a directory, so that I am not left with an empty tree and no feedback.

**US-3 — Fresh state on switch**
As a user, I want all open tabs, search text, and folder selections to be
cleared when I switch roots, so that stale relative paths from the previous root
do not pollute the new session.

**US-4 — Persist root across reloads**
As a user, I want the selected root to survive a browser refresh so that
reopening the tab returns me to the same root without re-entering the path.

**US-5 — Cancel without side effects**
As a user, I want to dismiss the directory picker without changing the current
root, so that accidental clicks on the header are harmless.

## Acceptance Criteria

| ID | Criterion |
|----|-----------|
| AC-1 | Clicking the sidebar `<h1>` opens a modal/popover with a text input pre-populated with the current root path. |
| AC-2 | Submitting a valid, readable directory path updates the sidebar tree to reflect that directory. No page reload occurs. |
| AC-3 | Submitting an invalid path (non-existent, not a directory, permission denied) displays an inline error message; the current root remains unchanged. |
| AC-4 | On a successful root change, all open tabs are closed, the search field is cleared, folder visibility filters are reset, and tree expansion state is reset. |
| AC-5 | The new root is persisted to `localStorage`; reloading the page serves the new root's tree without re-entering the path. |
| AC-6 | Pressing Escape or clicking outside the modal cancels without changing the root. |
| AC-7 | The sidebar header always displays the last path segment of the active root (e.g. `applications/` for `/home/artsmc/applications`). |
| AC-8 | Path traversal within the new root is still prevented; the existing `resolveSafe()` security boundary applies to the new root. |

## Edge Cases and Error Scenarios

| Scenario | Expected Behaviour |
|----------|--------------------|
| Path is a file, not a directory | Server returns 400; UI shows "Not a directory" error. |
| Path does not exist | Server returns 400; UI shows "Directory not found" error. |
| Path is readable but contains no markdown files | Tree renders empty; no error (matches existing behaviour for empty dirs). |
| Root is changed while a search is in progress | Search is cancelled and cleared as part of the state reset. |
| User types a relative path (e.g. `../other`) | Server resolves it against the current working directory; `path.resolve` normalises it; validation proceeds on the resolved absolute path. |
| Root is set to `/` or another very large tree | Tree renders normally; deep recursion is the same risk as today with a large repo root and is out of scope for this feature. |
| Two browser tabs open simultaneously | Both tabs share the same server-side root; changing root in one tab leaves the other's cached tree stale until it next calls `/api/tree`. |

## Success Metrics

- Root switch completes (tree visible) within 2 seconds for directories up to the
  size of the current default (`/home/artsmc/applications`).
- Zero page reloads triggered by the root-switch flow.
- No regressions to existing file browse, search, tab, or scroll-restore
  functionality after a root switch.
