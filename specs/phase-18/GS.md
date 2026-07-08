# Phase 18 — In-Place Editing: Gherkin Specification

**Date:** 2026-07-08
**References:** FRD.md (user stories), FRS.md (functional requirements)

---

## Feature: In-Place Markdown Editing

> md-reader users can edit tree-based `.md` files directly within the viewer, in both rendered (WYSIWYG) and raw (CodeMirror) view modes, with conflict detection and unsaved-changes guards.

---

### Background

```gherkin
Given md-reader is running with a root directory containing markdown files
And the user has the app open in a browser at http://127.0.0.1:4400
And no file is currently in edit mode
```

---

## Scenario Group 1: WYSIWYG Edit & Save (Rendered View)

### Scenario 1.1 — Enter WYSIWYG edit mode

```gherkin
Given the user has opened a tree-based ".md" file
And the current view mode is "rendered"
And the file content is not dirty

When the user clicks the "Edit" button in the toolbar

Then the "#content" element has "contentEditable" set to "true"
And the "Edit" button is hidden or replaced by "Save" and "Cancel" buttons
And the view-mode toggle buttons (Raw / Rendered) are disabled
And no dirty indicator is shown (edits not yet made)
```

### Scenario 1.2 — Diagram islands are non-editable in WYSIWYG mode

```gherkin
Given the user has entered WYSIWYG edit mode on a file containing a Mermaid diagram
And the rendered output contains a ".mermaid-wrap" wrapper div

When the user attempts to click inside the rendered diagram SVG area

Then the browser does not place a text cursor inside the diagram
And the ".mermaid-wrap" element has "contentEditable" equal to "false"
And selecting the entire diagram island node is still possible (as an atomic unit)
```

```gherkin
Given the user has entered WYSIWYG edit mode on a file containing a Graphviz diagram
And the rendered output contains a ".graphviz-wrap" wrapper div

When the user attempts to click inside the rendered diagram SVG area

Then the ".graphviz-wrap" element has "contentEditable" equal to "false"
And the user cannot place a cursor inside it
```

```gherkin
Given the user has entered WYSIWYG edit mode on a file containing a fenced code block

When the user attempts to click inside the rendered "<pre>" code block

Then the "<pre>" element has "contentEditable" equal to "false"
And the user cannot edit the code block content
```

### Scenario 1.3 — Dirty indicator appears on first keystroke

```gherkin
Given the user has entered WYSIWYG edit mode

When the user types any character in the editable "#content" area

Then the dirty indicator appears (e.g. asterisk "*" next to the tab title or in the toolbar)
And the "Save" button is enabled
```

### Scenario 1.4 — WYSIWYG save succeeds (happy path)

```gherkin
Given the user has entered WYSIWYG edit mode
And the user has made a prose edit (typed text into a paragraph)
And the file is marked as dirty

When the user clicks "Save"

Then a "PUT /api/file" request is sent with:
  | field           | value                                      |
  | path            | the current file's root-relative path      |
  | content         | markdown produced by turndownService       |
  | expectedMtimeMs | the mtimeMs recorded when the file loaded  |
And the Save button shows a loading/disabled state while the request is in flight
And on 200 OK response:
  | the file content cache is updated          |
  | the stored mtimeMs for the path is updated |
  | the dirty indicator is cleared             |
  | edit mode is exited                        |
  | "#content" contentEditable is removed      |
  | the view re-renders from the updated cache |
```

### Scenario 1.5 — Cancel WYSIWYG edit (clean — no changes)

```gherkin
Given the user has entered WYSIWYG edit mode
And no edits have been made (file is not dirty)

When the user clicks "Cancel"

Then edit mode exits immediately with no confirmation prompt
And "#content" is restored to read-only rendered view
And the Edit button re-appears
```

### Scenario 1.6 — Cancel WYSIWYG edit (dirty — changes exist)

```gherkin
Given the user has entered WYSIWYG edit mode
And the user has made edits (file is dirty)

When the user clicks "Cancel"

Then a confirmation dialog asks "Discard unsaved changes?"
And if the user confirms:
  | edit mode exits                                           |
  | "#content" is restored to the previously cached content  |
  | the dirty indicator is cleared                            |
And if the user cancels the dialog:
  | the user remains in edit mode with their edits intact    |
```

---

## Scenario Group 2: Raw-Mode Edit & Save (CodeMirror)

### Scenario 2.1 — Enter raw edit mode

```gherkin
Given the user has opened a tree-based ".md" file
And the current view mode is "raw"

When the user clicks the "Edit" button

Then the read-only "<pre class='raw-view'>" is removed from "#content"
And a CodeMirror EditorView is mounted into "#content"
And the editor is pre-populated with the file's raw markdown source
And the editor applies markdown syntax highlighting
And the editor is themed using the app's existing dark CSS custom properties
And the "Save" and "Cancel" buttons appear
```

### Scenario 2.2 — CodeMirror is lazily loaded

```gherkin
Given CodeMirror packages have NOT been loaded yet (first time entering raw edit mode)

When the user clicks "Edit" in raw view mode

Then the app dynamically imports "@codemirror/state", "@codemirror/view", "@codemirror/lang-markdown", "@codemirror/commands"
And CodeMirror is NOT imported on app startup
And CodeMirror is NOT imported when entering WYSIWYG (rendered) edit mode
```

### Scenario 2.3 — Dirty tracking in CodeMirror

```gherkin
Given the user has entered raw edit mode

When the user types any character in the CodeMirror editor

Then the CodeMirror updateListener fires with "update.docChanged === true"
And the file is marked as dirty in "AppState.dirtyPaths"
And the dirty indicator appears in the UI
```

### Scenario 2.4 — Raw-mode save via Ctrl+S

```gherkin
Given the user has entered raw edit mode
And the user has made edits

When the user presses Ctrl+S (or Cmd+S on macOS)

Then a "PUT /api/file" request is sent with the editor's current document string
And on 200 OK: the content cache is updated, dirty is cleared, CodeMirror EditorView is destroyed, the read-only "<pre>" is restored with the saved content
```

### Scenario 2.5 — Raw-mode save via Save button

```gherkin
Given the user has entered raw edit mode
And the user has made edits

When the user clicks the "Save" button

Then the outcome is identical to Scenario 2.4
```

### Scenario 2.6 — Cancel raw edit (dirty)

```gherkin
Given the user has entered raw edit mode
And the user has made edits

When the user clicks "Cancel"

Then a confirmation dialog asks "Discard unsaved changes?"
And if confirmed: the EditorView is destroyed, the original "<pre>" is restored from the unchanged cache, dirty is cleared
And if cancelled: the user remains in the CodeMirror editor with their edits
```

---

## Scenario Group 3: Concurrent Edit Conflict

### Scenario 3.1 — Conflict detected on save

```gherkin
Given the user has loaded a file (mtimeMs recorded at load time as T1)
And the user has entered edit mode and made edits
And while the user was editing, the file was modified on disk (new mtimeMs = T2, T2 != T1)

When the user clicks Save (sends "PUT /api/file" with expectedMtimeMs = T1)

Then the server calls "fs.stat(abs)" and finds "stat.mtimeMs === T2 !== T1"
And the server returns "409 Conflict" with body:
  | currentContent  | the current on-disk content |
  | currentMtimeMs  | T2                          |
And the client shows a conflict resolution dialog
And the user remains in edit mode with their edits intact
```

### Scenario 3.2 — User chooses Overwrite

```gherkin
Given a conflict dialog is shown (Scenario 3.1)

When the user clicks "Overwrite"

Then a second "PUT /api/file" request is sent WITHOUT "expectedMtimeMs" (unconditional write)
And on 200 OK: the file is written, cache updated, new mtime stored, dirty cleared, edit mode exited
```

### Scenario 3.3 — User chooses Reload

```gherkin
Given a conflict dialog is shown (Scenario 3.1)

When the user clicks "Reload"

Then edit mode exits
And the file is re-fetched from the server (bypassing the stale cache entry)
And the new on-disk content is rendered
And the dirty indicator is cleared
And the user's unsaved edits are discarded
```

### Scenario 3.4 — User chooses Cancel (keep editing)

```gherkin
Given a conflict dialog is shown (Scenario 3.1)

When the user clicks "Cancel" in the conflict dialog

Then the conflict dialog closes
And the user remains in edit mode with their edits intact
And no write has occurred
And the user may attempt to save again (which will produce another 409 until they choose Overwrite or Reload)
```

### Scenario 3.5 — No conflict when mtime unchanged

```gherkin
Given the user has loaded a file (mtimeMs = T1)
And no external process has modified the file since load
And the user has made edits

When the user clicks Save (sends "expectedMtimeMs = T1")

Then the server finds "stat.mtimeMs === T1" (match)
And the server proceeds with "fs.writeFile" immediately (no 409)
And returns "200 OK" with new mtimeMs
```

---

## Scenario Group 4: Navigation Guards (Unsaved Changes)

### Scenario 4.1 — Tab close with dirty edits

```gherkin
Given the user is in edit mode on a file with unsaved edits

When the user clicks the "×" close button on the active tab

Then a confirmation dialog appears: "You have unsaved changes. Discard and close?"
And if the user confirms:
  | edit mode exits without saving      |
  | the tab is closed                   |
  | the fallback tab (if any) is opened |
And if the user cancels:
  | the tab remains open               |
  | the user stays in edit mode        |
```

### Scenario 4.2 — Tree-click navigation with dirty edits

```gherkin
Given the user is in edit mode on file A with unsaved edits

When the user clicks on file B in the file-tree sidebar

Then a confirmation dialog appears: "You have unsaved changes. Discard and navigate?"
And if the user confirms:
  | edit mode exits on file A         |
  | file B is opened                  |
And if the user cancels:
  | file A remains active in edit mode |
```

### Scenario 4.3 — Palette navigation with dirty edits

```gherkin
Given the user is in edit mode with unsaved edits
And the user opens the quick-open palette (Ctrl+P)

When the user selects a different file in the palette

Then the same navigation guard as Scenario 4.2 applies
```

### Scenario 4.4 — In-document link click with dirty edits

```gherkin
Given the user is in edit mode with unsaved edits (rendered view)

When the user clicks an internal doc-link "<a data-doc-link='...'>"

Then the navigation guard fires before following the link
And the same confirm/cancel flow as Scenario 4.2 applies
```

### Scenario 4.5 — Root directory switch with dirty edits

```gherkin
Given the user is in edit mode with unsaved edits

When the user opens the directory picker and selects a new root

Then a confirmation dialog appears before the root switch proceeds
And if confirmed: edit mode exits (edits discarded), root switch proceeds
And if cancelled: the directory picker closes, user stays in edit mode
```

### Scenario 4.6 — View mode switch blocked while editing

```gherkin
Given the user is in edit mode (either view mode)

When the user attempts to click the "Raw" or "Rendered" toggle button

Then the click has no effect (buttons are disabled)
And no mode switch occurs
And no confirmation dialog is shown (the button is simply non-interactive)
```

---

## Scenario Group 5: Edit Mode Availability Guards

### Scenario 5.1 — Edit button disabled for ad-hoc tabs

```gherkin
Given the user has opened an ad-hoc drop-in file (tab path starts with "adhoc:")

Then the Edit button in the toolbar is disabled (greyed / aria-disabled)
And clicking it has no effect
And no edit mode can be entered for this tab
```

### Scenario 5.2 — Edit button disabled for HTML tabs

```gherkin
Given the user has opened an HTML file (".html" or ".htm" extension) from the tree

Then the Edit button in the toolbar is disabled
And the HTML file is displayed in its sandboxed iframe as normal
And no edit mode can be entered for this tab
```

### Scenario 5.3 — Edit button enabled for tree-based .md files

```gherkin
Given the user has opened a tree-based ".md" file (path does not start with "adhoc:", does not end with ".html")

Then the Edit button in the toolbar is enabled and clickable
And entering edit mode works as described in Scenario Groups 1 and 2
```

---

## Scenario Group 6: Server-Side Security (Write Endpoint)

### Scenario 6.1 — Path traversal attempt rejected

```gherkin
Given an attacker sends "PUT /api/file" with path "../../etc/passwd"

When the server processes the request

Then "resolveSafe('../../etc/passwd')" returns null (path is outside ROOT_DIR)
And the server returns "400 { error: 'invalid path' }"
And no file is written to disk
```

### Scenario 6.2 — Non-.md path rejected

```gherkin
Given an attacker sends "PUT /api/file" with path "server.js"

When the server processes the request

Then the server returns "400 { error: 'invalid path' }" (path does not end in ".md")
And no file is written to disk
```

### Scenario 6.3 — Write to non-existent file rejected

```gherkin
Given a client sends "PUT /api/file" with a valid ".md" path that does not exist on disk

When the server processes the request

Then "fs.stat(abs)" throws (ENOENT)
And the server returns "404 { error: 'not found' }"
And no file is created (this endpoint is update-only)
```

### Scenario 6.4 — GET /api/file returns mtimeMs

```gherkin
Given a ".md" file exists on disk

When a client sends "GET /api/file?path=some/file.md"

Then the response body contains:
  | path     | "some/file.md"         |
  | content  | the file's UTF-8 text  |
  | mtimeMs  | the file's mtime in ms |
And the FileManager stores this mtimeMs for later use in the save conflict check
```
