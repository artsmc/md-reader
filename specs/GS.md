# Gherkin Scenarios: TypeScript Modular md-reader

## Background

Given the md-reader application is running with TypeScript modules compiled and bundled via esbuild,
When a user interacts with the app,
Then the modules collaborate to deliver the expected behavior.

---

## Scenario 1: Load and Display a File in Rendered Mode

**Given** the app has initialized and loaded the file tree from `/api/tree`
**And** the user has selected a markdown file `path/to/file.md` from the sidebar
**When** the user clicks the file label
**Then** FileManager.openFile('path/to/file.md') is called
**And** the file content is fetched from `/api/file?path=path/to/file.md`
**And** RenderingEngine.render(content, 'rendered') produces HTML
**And** the HTML is inserted into #content
**And** the toolbar shows the file path
**And** the tab is added to openTabs

---

## Scenario 2: Toggle Between Raw and Rendered Mode

**Given** a file is open in rendered mode
**And** the user can see HTML-rendered markdown in #content
**When** the user clicks the "Raw" button (#mode-raw)
**Then** ViewModeManager.setMode('raw') is called
**And** state.viewMode is updated to 'raw'
**And** RenderingEngine.render(currentRaw, 'raw') wraps content in <pre class="raw-view">
**And** #mode-raw button gains .active class; #mode-rendered loses it
**And** the state is persisted to localStorage

---

## Scenario 3: Selection Triggers Copy Popover (Above Text)

**Given** a file is open in rendered mode
**And** the user selects text by dragging or double-clicking
**When** the selection is finalized (selectionchange fires)
**Then** CopyPopoverManager detects the selection (debounced 150ms)
**And** measures the bounding rect of the first range
**And** calculates if the popover fits above the selection
**And** if yes, positions #copy-popover above and centered
**And** if no, positions below the selection
**And** #copy-popover is revealed (classList.remove('hidden'))

---

## Scenario 4: Right-Click Selection Shows Popover at Cursor

**Given** a file is open
**And** the user has selected text
**When** the user right-clicks within the content area
**Then** the contextmenu event is prevented
**And** CopyPopoverManager.positionCopyPopover(clientX, clientY, { above: false })
**And** #copy-popover appears at (clientX, clientY) with 8px margin

---

## Scenario 5: Copy Button Converts HTML to Markdown and Copies

**Given** #copy-popover is visible
**And** text is selected in #content
**When** the user clicks #copy-popover-btn
**Then** domHelpers.getSelectionAsMarkdown() is called
**And** if viewMode === 'rendered': DOM fragment is converted via TurndownService
**And** if viewMode === 'raw': selected text is returned as-is
**And** domHelpers.copyToClipboard(markdown) copies to navigator.clipboard
**And** #copy-popover-btn gains .copied class
**And** label text changes to "Copied!"
**And** after 900ms, #copy-popover is hidden

---

## Scenario 6: Search Query Filters File Tree

**Given** the app has initialized with a file tree
**When** the user types "foo" in #search
**Then** SearchManager.filterTree("foo") is called
**And** tree-file and tree-dir elements are filtered:
  - Files matching "foo" in name are visible
  - Dirs with matching descendants are visible
  - Parent dirs of matches are expanded
**And** non-matching siblings are hidden (display: none)
**And** state.search is persisted

---

## Scenario 7: Search Triggers Content Search After Debounce

**Given** the user has typed at least 2 characters in #search
**When** 300ms have elapsed since the last keystroke
**Then** SearchManager.searchContent(query) calls `/api/search?q=...`
**And** results are filtered to exclude:
  - Files already matched in the tree
  - Files in hidden (filtered-out) folders
**And** matches are rendered in #content-matches with path and snippet
**And** each result item is clickable and navigates to that file

---

## Scenario 8: Click Content Search Result Navigates to File

**Given** #content-matches contains search results
**When** the user clicks a result item
**Then** the file's top-level folder is unhidden (if hidden)
**And** all ancestor folders are expanded in the tree
**And** FileManager.openFile(path) is called
**And** #content scrolls to show the file's tree label centered

---

## Scenario 9: Mermaid Diagram Renders and Lightbox Opens

**Given** a markdown file contains a ```mermaid code fence
**When** RenderingEngine.render() processes the markdown
**Then** marked parses the fence into <pre><code class="language-mermaid">
**And** RenderingEngine detects .language-mermaid blocks
**And** wraps each in <div class="mermaid-wrap" data-mermaid-source="...">
**And** invokes mermaid.run({ nodes: [...] })
**And** mermaid renders SVG into .mermaid-target
**When** the user clicks the mermaid diagram
**Then** the SVG is cloned to #lightbox-canvas
**And** svgPanZoom is initialized with { zoomEnabled: true, fit: true, center: true }
**And** the lightbox is opened (classList.add('open'))

---

## Scenario 10: File Tab Persistence Across Reload

**Given** the user has open tabs [file1.md, file2.md, file3.md]
**And** currentPath is file2.md
**And** the user's scroll position in file2.md is at scrollTop=500
**When** the page reloads
**Then** StateManager.loadPersisted() restores openTabs, currentPath, tabScrollPositions
**And** renderTabs() recreates the tab bar
**And** FileManager.openFile(currentPath) fetches file2.md
**And** after rendering, mainEl.scrollTop is set to 500
**And** the user sees file2.md exactly where they left it

---

## Scenario 11: Close Tab Removes from Cache

**Given** three tabs are open
**When** the user clicks the close button (×) on the middle tab
**Then** FileManager.closeTab(path) removes the tab from openTabs
**And** clears the entry from tabContentCache and tabScrollPositions
**And** if currentPath === path: opens the next tab (or previous if last)
**And** if no tabs remain: hides #tabbar and #toolbar, shows #placeholder
**And** renderTabs() updates the tab bar

---

## Scenario 12: Build Completes in <2s Dev Mode

**Given** the developer runs `npm run dev`
**When** esbuild is started in watch mode
**Then** the initial build of src/app.ts (and all 7 modules) completes in <2s
**And** public/app.bundle.js is written
**And** when a module is edited, the rebuild completes in <500ms
**And** if a TypeScript error is introduced, tsc reports it to stderr
