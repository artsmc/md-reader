# GS — Ad-Hoc File Open + Sidebar Restructure (md-reader Phase 14)

## Feature ID: adhoc-file-open | Date: 2026-07-08

---

## Feature: Drag-and-Drop File Open

### Scenario: Open a single markdown file by dropping it onto the sidebar

```gherkin
Given md-reader is open with an active project root
And no ad-hoc tabs are currently open
When I drag a file named "report.md" from my filesystem onto the sidebar
Then a new tab labelled "report.md" appears in the tab bar
And the tab is marked active
And the file's markdown content is rendered in the content area
And the toolbar shows "report.md" as the current path
And the sidebar tree is unchanged
```

### Scenario: Open a single HTML file by dropping it onto the sidebar

```gherkin
Given md-reader is open with an active project root
When I drag a file named "slides.html" from my filesystem onto the sidebar
Then a new tab labelled "slides.html" appears in the tab bar
And the content area shows a sandboxed iframe containing the file's HTML
And a trust banner is visible above the iframe reading "This file may contain scripts."
And no scripts have executed in the iframe
```

### Scenario: Drop multiple files at once opens one tab per file

```gherkin
Given md-reader is open with three files selected in the OS file manager
When I drop all three files simultaneously onto the sidebar
Then three new tabs appear in the tab bar, one per file
And each tab label matches the respective filename
And the last-processed file's tab is active
And all three files' content is accessible by clicking each tab
```

### Scenario: Drop zone visual feedback during drag

```gherkin
Given md-reader is open
When I drag a file over the sidebar without releasing
Then the sidebar displays a visible drop-zone highlight (the ".adhoc-drop-zone-active" class is applied)
When I move the pointer over a child element within the sidebar without releasing
Then the drop-zone highlight remains visible (no false deactivation from child dragleave)
When I drag the file away from the sidebar entirely without dropping
Then the drop-zone highlight is removed
```

### Scenario: Reject a file with an unsupported extension

```gherkin
Given md-reader is open
When I drop a file named "image.png" onto the sidebar
Then no new tab is opened
And an inline error message appears in the sidebar reading
  "Unsupported file type: image.png. Only .md, .markdown, .html, .htm are supported."
And the error disappears after 3 seconds
And window.alert() is never called
```

### Scenario: Drop a mix of valid and unsupported files

```gherkin
Given md-reader is open
When I drop "notes.md", "diagram.png", and "index.html" simultaneously onto the sidebar
Then tabs for "notes.md" and "index.html" are opened
And no tab for "diagram.png" is opened
And an inline error message lists "diagram.png" as unsupported
```

### Scenario: Reject a file that exceeds the size limit

```gherkin
Given md-reader is open
When I drop a file named "huge-export.md" that is 15 MB in size
Then no new tab is opened
And an inline error message appears reading "File too large (max 10 MB): huge-export.md."
And no POST request is made to /api/adhoc
```

### Scenario: Drop an empty file

```gherkin
Given md-reader is open
When I drop a file named "empty.md" that contains 0 bytes
Then a new tab labelled "empty.md" appears
And the content area renders without error (blank rendered page)
And the tab persists across a page reload
```

---

## Feature: Hamburger Menu

### Scenario: Hamburger button is visible and correctly positioned

```gherkin
Given md-reader is open
Then a hamburger button is visible at the far left of the sidebar header
And the existing project-name switcher button is immediately to its right
And the filter, refresh buttons, and search input remain in their current positions
```

### Scenario: Hamburger menu opens and shows the expected actions

```gherkin
Given md-reader is open
When I click the hamburger button
Then a dropdown menu appears below the button
And the menu contains "Switch project/root…" as the first item
And the menu contains "Open file…" as the second item
```

### Scenario: "Switch project/root…" in hamburger invokes the root-switch modal

```gherkin
Given the hamburger dropdown is open
When I click "Switch project/root…"
Then the dropdown closes
And the root-switch modal opens
And the behavior is identical to clicking the project-name switcher button directly
```

### Scenario: "Open file…" in hamburger opens the system file picker

```gherkin
Given the hamburger dropdown is open
When I click "Open file…"
Then the dropdown closes
And the system file-picker dialog opens with accept filter ".md,.markdown,.html,.htm"
And the picker allows multiple file selection
```

### Scenario: File picker selection opens tabs identically to drag-drop

```gherkin
Given the system file picker is open from "Open file…"
When I select "architecture.md" and click Open
Then a new tab labelled "architecture.md" appears in the tab bar
And the file's markdown content is rendered
And the tab persists across a page reload
```

### Scenario: Hamburger dropdown closes on outside click

```gherkin
Given the hamburger dropdown is open
When I click anywhere outside the dropdown and the hamburger button
Then the dropdown closes
```

### Scenario: Hamburger dropdown closes on Escape key

```gherkin
Given the hamburger dropdown is open
When I press the Escape key
Then the dropdown closes
And no other modal or panel is affected
```

---

## Feature: SQLite Persistence and Reload Rehydration

### Scenario: Ad-hoc tab persists across a page reload

```gherkin
Given I have opened "report.md" as an ad-hoc tab
And the tab is visible in the tab bar
When I reload the page
Then "report.md" appears in the tab bar after reload
And clicking the tab renders the same markdown content as before
```

### Scenario: Multiple ad-hoc tabs all rehydrate on reload

```gherkin
Given I have opened "notes.md", "slides.html", and "spec.md" as ad-hoc tabs
When I reload the page
Then all three tabs appear in the tab bar
And each renders its correct content when clicked
```

### Scenario: Closing an ad-hoc tab does NOT delete its persisted record

```gherkin
Given "report.md" is open as an ad-hoc tab
When I click the × (close) button on the "report.md" tab
Then the tab is removed from the tab bar
And the SQLite row for "report.md" is NOT deleted
When I reload the page
Then "report.md" does NOT reappear as a tab
  (it was closed before the reload; openTabs no longer included it)
```

### Scenario: Reload with no persisted ad-hoc files is unaffected

```gherkin
Given no ad-hoc files have ever been opened
When I load md-reader
Then no extra HTTP requests are made for ad-hoc rehydration
And startup behavior is identical to today
```

### Scenario: DB row deleted externally before reload

```gherkin
Given "report.md" was open as an ad-hoc tab when the page was last closed
And the SQLite row for that tab has been deleted directly from the database
When I reload the page
Then "report.md" does NOT appear as a broken tab
And no error UI is shown to the user
And the openTabs list is cleaned of the missing entry
```

---

## Feature: Explicit Remove (Forget) Action

### Scenario: Remove an ad-hoc file via the trash button

```gherkin
Given "report.md" is open as an ad-hoc tab
When I click the trash icon on the "report.md" tab
Then the tab is closed
And a DELETE request is sent to /api/adhoc/:id for that file's ID
And the SQLite row is deleted
```

### Scenario: Removed ad-hoc file does not reappear after reload

```gherkin
Given "report.md" was removed via the trash icon
When I reload the page
Then "report.md" does not appear in the tab bar
And GET /api/adhoc/:id for the removed ID returns 404
```

### Scenario: Trash icon is only visible on ad-hoc tabs

```gherkin
Given a tree-based tab "src/state.md" and an ad-hoc tab "report.md" are both open
Then the "report.md" tab shows both a × (close) button and a trash (remove) button
And the "src/state.md" tab shows only the × (close) button
```

---

## Feature: HTML Sandboxing for Ad-Hoc Content

### Scenario: Dropped HTML file is sandboxed by default

```gherkin
Given md-reader is open
When I drop "malicious.html" (a file containing <script>alert('xss')</script>) onto the sidebar
Then the file opens in a sandboxed iframe using iframe.srcdoc (not iframe.src)
And the iframe sandbox attribute is "allow-same-origin" only
And the script does not execute
And the trust banner is visible
```

### Scenario: Enable scripts on an ad-hoc HTML tab via the trust banner

```gherkin
Given "slides.html" is open as an ad-hoc tab with scripts disabled
And the trust banner reads "This file may contain scripts."
When I click "Enable scripts" in the trust banner
Then the trust banner disappears
And the iframe is re-created with sandbox="allow-same-origin allow-scripts"
And the file's inline scripts can now execute
```

### Scenario: Scripts-enabled state does not persist between tab switches

```gherkin
Given "slides.html" is open as an ad-hoc tab
And I have clicked "Enable scripts" so scripts are currently enabled
When I switch to a different tab
And then switch back to "slides.html"
Then the iframe is re-rendered with sandbox="allow-same-origin" (scripts disabled again)
And the trust banner is visible again
```

---

## Feature: Root Switch Coexistence

### Scenario: Root switch leaves ad-hoc tabs intact

```gherkin
Given "report.md" is open as an ad-hoc tab alongside tree-based tabs
When I switch the active root to a different directory
Then the tree-based tabs are cleared (existing behavior)
And "report.md" remains in the tab bar
And clicking "report.md" renders its content correctly
```

### Scenario: Ad-hoc tab remains active after root switch

```gherkin
Given "report.md" is the active tab (an ad-hoc file)
When I switch the active root to a different directory
Then "report.md" remains active
And the content area still shows "report.md"'s rendered content
```

---

## Feature: Tab Label Rendering

### Scenario: Ad-hoc tab label shows only the filename, not the synthetic path

```gherkin
Given I have opened "quarterly-report.md" as an ad-hoc file with DB id 7
Then the tab label in the tab bar reads "quarterly-report.md"
And the tab tooltip (title attribute) contains the full synthetic path "adhoc:7/quarterly-report.md"
```

### Scenario: Two ad-hoc files with identical filenames show distinct tabs

```gherkin
Given I have opened two different files both named "README.md"
  (dropped on separate occasions, each receiving a distinct DB id)
Then two tabs appear in the tab bar both labelled "README.md"
And switching between them shows their respective distinct content
```
