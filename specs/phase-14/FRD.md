# FRD — Ad-Hoc File Open + Sidebar Restructure (md-reader Phase 14)

## Feature ID: adhoc-file-open | Date: 2026-07-08

---

## 1. Overview

md-reader today only opens files that exist under the currently active root directory and
appear in the file tree. Users frequently encounter one-off `.md` or `.html` files outside
their active project — a downloaded report, an exported doc, a scratch file — and have no
way to view them without either switching roots (disruptive) or physically copying the file
into the tree (undesirable).

Phase 14 introduces two complementary entry points for opening these ad-hoc files:

1. **Drag-and-drop** onto the sidebar — drag one or more `.md`, `.markdown`, `.html`, or
   `.htm` files from the OS filesystem directly onto the sidebar panel and each opens as a
   new tab.
2. **Hamburger menu "Open file…"** — a new hamburger button added to the far left of the
   sidebar header opens a two-item dropdown: "Switch project/root…" (existing action,
   reused) and "Open file…" (new, triggers a hidden `<input type="file">`). This gives
   keyboard users and users on trackpads a non-drag path.

Ad-hoc files are persisted in SQLite so they survive page reloads. Closing an ad-hoc tab
does not delete its persisted content — the file remains restorable. An explicit "Remove"
action on each ad-hoc tab deletes the stored record.

The sidebar's top section is restructured to accommodate the hamburger button while
keeping every existing element (project-name switcher, filter icon, refresh icon, tree
filter input) exactly where it is today. No existing IDs or click handlers are removed.

---

## 2. Background

### 2a. Why not "just switch roots"?

Switching roots replaces the entire file tree with the new directory's contents. For a
single one-off file, this is heavy-handed: it closes the current project context, resets
the tree state, and requires the user to switch back when done. Ad-hoc open is
intentionally orthogonal to root management — ad-hoc files coexist with whatever project
root is active.

### 2b. Why SQLite?

md-reader already uses `better-sqlite3` for the activity/ask-history log
(`activityDb.js`, `data/activity.sqlite3`). The library is present and working. File
content must survive page reloads (especially important for HTML files, which cannot be
re-fetched by the server since they are not under the active root). localStorage is an
inappropriate storage medium for potentially large binary-adjacent content blobs.

See §4 Q1 for the full DB-file decision rationale.

---

## 3. User Stories

**US-1 — Drag a single file onto the sidebar**
As a user, I want to drag an `.md` or `.html` file from my OS file manager onto the
md-reader sidebar and have it open in a new tab, rendered immediately, without my
current project tree being affected.

Acceptance: the file opens as a new tab; the sidebar tree is unchanged; the tab persists
after a page reload.

**US-2 — Drag multiple files**
As a user, I want to drop several files at once and have each open in its own tab
simultaneously, not one at a time.

Acceptance: each dropped file produces one new tab; all tabs are visible in the tab bar;
each persists.

**US-3 — Open file via hamburger menu**
As a user on a keyboard or trackpad (no comfortable drag target available), I want to
click a menu button and choose one or more files via the OS file picker and have them open
as tabs.

Acceptance: hamburger button opens a two-item dropdown; "Open file…" triggers the system
file-picker; selected files open as tabs with the same behavior as drag-drop.

**US-4 — Reject unsupported file types**
As a user who accidentally drags a `.pdf`, `.png`, or other unsupported file onto the
sidebar, I want a clear inline error message (not a browser alert) explaining which
extension was rejected, so I understand why nothing opened.

Acceptance: the sidebar shows an inline error for 3 seconds; no tab is opened; the error
never uses `window.alert()`.

**US-5 — Ad-hoc tabs persist across reload**
As a user who reloads the page (or closes and reopens the browser tab), I want my
previously opened ad-hoc files to reappear as tabs with their content intact, without
me needing to re-open them.

Acceptance: all ad-hoc tabs present in `openTabs` at reload time are rehydrated from
SQLite; content is shown correctly; no tab appears broken.

**US-6 — Explicit removal of a persisted ad-hoc file**
As a user who no longer needs a particular ad-hoc file, I want a way to permanently
remove it from storage so it does not reappear after future reloads.

Acceptance: each ad-hoc tab exposes a "Remove file" action (distinct from "Close tab");
triggering it closes the tab AND deletes the SQLite row; the file does not reappear on
reload.

**US-7 — HTML sandboxing preserved for ad-hoc content**
As a security-conscious user, I want dropped HTML files to start sandboxed (scripts
disabled) with the same trust-banner opt-in I already get for tree-based HTML files, so
arbitrary content I drag in cannot auto-execute JavaScript.

Acceptance: dropped `.html`/`.htm` files render via `iframe.srcdoc` with
`sandbox="allow-same-origin"` (no `allow-scripts`); the trust banner appears; scripts
run only after explicit click.

**US-8 — Root switch leaves ad-hoc tabs unaffected**
As a user who switches the active project root while ad-hoc tabs are open, I want those
tabs to remain open and their content to remain accessible.

Acceptance: `fileManager.clearAll()` (called on root switch) does NOT evict ad-hoc
content from the cache; switching back to an ad-hoc tab renders correctly.

---

## 4. Open Design Questions — Decisions and Rationale

### Q1: One shared DB file vs. a dedicated `adhoc.sqlite3`

**Decision: New dedicated `data/adhoc.sqlite3`.**

Rationale:
- `data/activity.sqlite3` is an append-only audit log: rows accumulate without explicit
  deletion; its `events` table schema (type/root/created_at/data JSON blob) is purpose-fit
  for that use. `adhoc_files` stores large content blobs and is user-managed (explicit
  insert AND delete). These are fundamentally different retention patterns.
- Storing multi-KB file-content blobs in `activity.sqlite3` would cause it to grow in
  ways that complicate backup, inspection, and potential future tooling for that file.
- Two small, focused database files are easier to reason about than one combined file with
  mixed concerns. A user or operator can delete `data/adhoc.sqlite3` to reset all stored
  ad-hoc content without touching the ask-history log.
- Operational cost is negligible — `better-sqlite3` opens both at process start; both use
  WAL mode; no synchronization is needed between them.

### Q2: Tab-close semantics vs. DB-delete semantics

**Decision: Closing an ad-hoc tab does NOT delete its SQLite row. Only an explicit
"Remove file" action deletes the row.**

Rationale:
- Accidental tab close is a common user action. Silently destroying content the user may
  have wanted would be surprising and unrecoverable.
- This mirrors the existing non-destructive UX pattern in this codebase: `DirPickerManager`
  keeps history entries until they are explicitly removed; recently-visited roots are not
  deleted merely because the user navigated away.
- On reload, tabs present in `openTabs` at persist-time are rehydrated from SQLite. If a
  tab was closed before reload, it will not reappear as a tab — but its content row still
  exists in the DB and can be surfaced by a future "Ad-hoc history" feature.
- The "Remove file" action is surfaced as a trash-icon button on each ad-hoc tab in the
  tab bar (beside the existing × close button), so it is discoverable without a context
  menu.

### Q3: Synthetic path / tab-key scheme

**Decision: `adhoc:<id>/<originalFilename>`, e.g. `adhoc:7/quarterly-report.md`.**

Rationale:
- Real root-relative paths never begin with `adhoc:` — this prefix is unambiguously
  distinguishable from any filesystem path without consulting the DB.
- The `/` before `originalFilename` means `path.slice(path.lastIndexOf('/') + 1)` — used
  by `renderTabs()` today with no modification — extracts the bare filename as the tab
  label. This avoids any change to `renderTabs()`'s label logic.
- The numeric ID is embedded in the key (`adhoc:7/`) and extracted via
  `parseInt(path.slice(6, path.lastIndexOf('/')))` — a single unambiguous operation
  wherever the server ID is needed (content fetch, remove action).
- `setActiveLabel(currentPath)` in `app.ts` looks up a `.tree-label` node by path; no
  such node exists for ad-hoc keys, so it finds nothing and silently no-ops — correct.
- `fileManager.closeTab()` and scroll-position logic both operate on path strings and are
  fully agnostic to the `adhoc:` prefix; no changes needed there.

### Q4: Content fetch strategy on reload

**Decision: Eager fetch at startup — all ad-hoc IDs present in `openTabs` are fetched
from `GET /api/adhoc/:id` before the first render attempt.**

Rationale:
- The alternative (lazy fetch on first `renderActiveFile()` call) creates a brief
  "Could not load file" flash if rendering starts before content arrives. Eager fetch
  avoids this at the cost of a few small parallel HTTP calls, all hitting the local server.
- Any ID that returns 404 (the DB row was deleted externally) is silently removed from
  `openTabs` rather than showing a broken tab. This keeps startup clean.

---

## 5. Acceptance Criteria

| # | Criterion |
|---|---|
| AC-1 | Dropping one `.md` or `.html` file onto `#sidebar` opens it as a new tab and renders content |
| AC-2 | Dropping three files at once opens three tabs, each with correct content |
| AC-3 | Hamburger button visible far-left of `.sidebar-header`; dropdown shows "Switch project/root…" and "Open file…" |
| AC-4 | "Switch project/root…" in hamburger invokes the same handler as `#root-switcher-btn` click |
| AC-5 | "Open file…" in hamburger triggers system file-picker with accept `.md,.markdown,.html,.htm` and `multiple` |
| AC-6 | Files chosen via file-picker open as tabs identically to drag-drop |
| AC-7 | Dropping a `.pdf` or `.png` shows inline sidebar error for 3 s; no tab opened; no `alert()` |
| AC-8 | After page reload, all ad-hoc tabs from previous session reappear with correct content |
| AC-9 | Closing an ad-hoc tab (× button) does NOT delete its SQLite row |
| AC-10 | Clicking the trash icon on an ad-hoc tab closes the tab AND deletes the SQLite row |
| AC-11 | After AC-10 + page reload, the removed file's tab does not reappear |
| AC-12 | Dropped `.html` file renders via `iframe.srcdoc` with `sandbox="allow-same-origin"` only |
| AC-13 | Trust banner appears on ad-hoc HTML tab; clicking "Enable scripts" re-renders with `allow-scripts` |
| AC-14 | Switching project root while an ad-hoc tab is open leaves the ad-hoc tab intact and renderable |
| AC-15 | Ad-hoc tab label in tab bar is the bare filename (e.g. `report.md`), not the full synthetic path |
| AC-16 | `npm run lint`, `npm run type-check`, `npm run build` all pass clean |
| AC-17 | No new npm dependencies (confirms `better-sqlite3` and `@types/better-sqlite3` already present) |

---

## 6. Edge Cases

| Scenario | Expected Behavior |
|---|---|
| Empty file dropped (0 bytes) | Opens as a tab; content area shows empty rendered page (no error) |
| Very large file (> 5 MB) | Client-side size check rejects before FileReader; inline error shown; no POST sent |
| Duplicate filename dropped twice | Each drop creates a separate DB row with a distinct ID and distinct synthetic path; both tabs open (they may have different content if files differed) |
| File with no extension dropped | Rejected; inline error with message about required extension |
| Non-.md/.html extension (e.g. `.txt`) | Rejected at both the `accept` attribute level and the explicit client-side validation guard |
| Drop while root-switch modal is open | Drop event fires normally; modal is unaffected; both can coexist |
| Ad-hoc tab is active when root is switched | `clearAll()` called on root switch must skip ad-hoc cache entries; ad-hoc tab remains renderable after switch |
| Reload with 0 persisted ad-hoc files | No extra HTTP calls made; normal startup behavior unaffected |
| Reload with 5 persisted ad-hoc files | 5 parallel `GET /api/adhoc/:id` requests; all tabs rehydrated before first render |
| DB row deleted externally before reload | `GET /api/adhoc/:id` returns 404; synthetic path silently removed from `openTabs`; no broken tab shown |
| `adhocDb.js` write fails (disk full) | `saveAdhocFile` catches error, logs, returns `null`; client receives 500; inline error shown; no tab opened |
| Drag unsupported file after a valid one | Valid file opens; unsupported file shows error; they are independent events |
| dragleave fires while still over a child element | `dragenter` counter pattern prevents false drop-zone deactivation |

---

## 7. Out of Scope (Phase 14 Boundary)

- An "Ad-hoc history" panel listing all DB-persisted files regardless of whether they are
  currently open as tabs — deferred to a future phase
- Ad-hoc files appearing in `/api/search` or `/api/all-files` quick-open results
- View-source / download action for ad-hoc files
- Editing or saving modified content back to the original file path
- `.markdown` extension files beyond recognizing the extension as valid (they open as
  markdown, same as `.md`)
- Drag-and-drop onto the tab bar itself (only the sidebar is a drop target)
- Copy-as-markdown popover behavior changes for ad-hoc tabs (existing behavior unmodified)
- Outline panel behavior changes for ad-hoc tabs (existing behavior unmodified)
- Any change to ask-your-docs (Phase 9/13) for ad-hoc file content

---

## 8. Success Metrics

- Drop an `.md` file → tab opens and renders in under 500 ms (local file, local server)
- Drop an `.html` file → sandboxed iframe visible with trust banner in under 500 ms
- Page reload with 5 persisted ad-hoc tabs → all tabs renderable within 1 s of page load
- Zero regressions on existing tree-file open, tab switch, root switch, and search flows
- `POST /api/adhoc` body round-trip for a 50 KB file completes under 200 ms
- No SQLite errors in server logs during normal use
