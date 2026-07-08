# Functional Requirements Specification: md-reader TypeScript Modular Architecture

## Module Architecture

```
src/
├── app.ts (entry point, init, orchestration)
├── state.ts (StateManager class, persistence)
├── fileManager.ts (FileManager class, I/O, tabs, cache)
├── rendering.ts (RenderingEngine class, marked, mermaid)
├── viewModes.ts (ViewModeManager class, raw/rendered toggle)
├── searchManager.ts (SearchManager class, tree filter, content search)
├── copyPopover.ts (CopyPopoverManager class, selection tracking)
└── domHelpers.ts (utility functions, selection, clipboard)
```

## Module Dependencies

```
app.ts
  ├─> state.ts
  ├─> fileManager.ts (depends: state)
  ├─> rendering.ts (depends: state, fileManager)
  ├─> viewModes.ts (depends: state, rendering)
  ├─> searchManager.ts (depends: state, rendering)
  ├─> copyPopover.ts (depends: state, fileManager, domHelpers)
  └─> domHelpers.ts

No module imports from app.ts (app is leaf in dependency tree).
No circular imports (verified by static analysis).
```

## Module Requirements

### 1. **state.ts** - State Management & Persistence

**Functional Requirements**:
- FR1.1: Export `StateManager` class with methods `getState()`, `setState(delta)`, `loadPersisted()`, `persist()`
- FR1.2: Manage global state shape: `{ currentPath: string | null, currentRaw: string | null, viewMode: 'raw' | 'rendered', expandedPaths: Set<string>, hiddenFolders: Set<string>, openTabs: string[], search: string }`
- FR1.3: Persist to localStorage under key `'md-reader-state'`; gracefully degrade on quota/private mode errors
- FR1.4: Export TypeScript interfaces: `AppState`, `PersistedState`, `StateDeltas`

**Data Flow**:
- Initialization: App loads persisted state on startup
- Updates: Modules call `stateManager.setState({ path: 'file.md' })`
- Subscribers: Rendering module subscribes to state changes (observer pattern)

**Type Definitions**:
```typescript
interface AppState {
  currentPath: string | null;
  currentRaw: string | null;
  viewMode: 'raw' | 'rendered';
  expandedPaths: Set<string>;
  hiddenFolders: Set<string>;
  openTabs: string[];
  search: string;
}
```

### 2. **fileManager.ts** - File I/O & Tab Management

**Functional Requirements**:
- FR2.1: Export `FileManager` class with methods `openFile(path)`, `closeTab(path)`, `getContent(path)`, `getAllTabs()`
- FR2.2: Maintain in-memory cache of file contents (Map<path, content>)
- FR2.3: Track scroll positions per tab (Map<path, scrollTop>)
- FR2.4: Fetch missing file content from `/api/file?path=<path>`, cache result
- FR2.5: Return cached content or null if fetch fails

**Data Flow**:
- User clicks file in tree → FileManager.openFile(path) → fetch → cache → emit 'fileOpened' event
- Switch tab → FileManager restores scroll position for that tab
- Close tab → FileManager purges cache entry

**Type Definitions**:
```typescript
interface FileHandle {
  path: string;
  content: string | null;
  loadedAt: number;
}
```

### 3. **rendering.ts** - Markdown & Diagram Rendering

**Functional Requirements**:
- FR3.1: Export `RenderingEngine` class with method `render(markdown: string, mode: 'raw' | 'rendered'): HTMLElement`
- FR3.2: Configure `marked` with custom renderer for links (`data-doc-link`, `data-md-href`) and images (`data-md-src`)
- FR3.3: Auto-detect mermaid code fences (`language-mermaid`) and invoke `mermaid.run()` after DOM insertion
- FR3.4: Wrap mermaid SVGs in `.mermaid-wrap` divs with `data-mermaid-source` for copy-as-markdown reconstruction
- FR3.5: Emit 'mermaidRendered' event with list of SVG elements (for lightbox listeners)

**Data Flow**:
- State changes viewMode → RenderingEngine.render(currentRaw, newMode) → emit 'contentRendered'
- RenderingEngine renders to a detached DOM tree, caller inserts into #content

**Type Definitions**:
```typescript
interface RenderConfig {
  externalLinkTarget?: string;
  headingStyle: 'atx' | 'setext';
  codeBlockStyle: 'fenced' | 'indented';
}
```

### 4. **viewModes.ts** - View Mode Management

**Functional Requirements**:
- FR4.1: Export `ViewModeManager` class with method `setMode(mode: 'raw' | 'rendered')`
- FR4.2: Update UI buttons (#mode-rendered, #mode-raw) to reflect active mode
- FR4.3: Trigger re-render via RenderingEngine when mode changes
- FR4.4: Persist mode choice to state

**Data Flow**:
- User clicks "Raw" button → ViewModeManager.setMode('raw') → update state → call RenderingEngine.render()

### 5. **searchManager.ts** - Tree & Content Search

**Functional Requirements**:
- FR5.1: Export `SearchManager` class with methods `filterTree(query: string)`, `searchContent(query: string): Promise<SearchResult[]>`
- FR5.2: Tree filter: recursively show/hide files based on name match; expand parent dirs on match
- FR5.3: Content search: debounce (300ms), call `/api/search?q=<query>`, dedup against file-name matches
- FR5.4: Render content matches in #content-matches panel with path and snippet
- FR5.5: Exclude results from hidden folders

**Data Flow**:
- User types in #search → SearchManager.filterTree(query) → update DOM visibility
- 300ms after typing stops → SearchManager.searchContent(query) → fetch /api/search → render results

**Type Definitions**:
```typescript
interface SearchResult {
  path: string;
  snippet: string;
}

interface SearchResponse {
  results: SearchResult[];
  truncated: boolean;
}
```

### 6. **copyPopover.ts** - Selection Popover & Copy

**Functional Requirements**:
- FR6.1: Export `CopyPopoverManager` class
- FR6.2: Listen to `selectionchange` event (debounced 150ms); show popover above selection
- FR6.3: Right-click with selection → show popover at cursor
- FR6.4: On popover click, convert selected DOM fragment to Markdown (via TurndownService) and copy to clipboard
- FR6.5: Show "Copied!" feedback; hide on scroll, Escape, or outside click

**Data Flow**:
- Selection made → debounce → measure selection bounding rect → position popover → await user click
- Click → domHelpers.getSelectionAsMarkdown() → domHelpers.copyToClipboard()

### 7. **domHelpers.ts** - DOM & Clipboard Utilities

**Functional Requirements**:
- FR7.1: Export `getSelectionAsMarkdown(): string` (raw vs. rendered branching)
- FR7.2: Export `copyToClipboard(text: string): Promise<void>` (navigator.clipboard fallback)
- FR7.3: Export `normalizeRelativePath(href: string): string` (resolve .. and .)
- FR7.4: Export `resolveAssetUrl(href: string): string` (map to /assets/ or external)
- FR7.5: Export TurndownService singleton configured with md-reader rules (mermaid, resolved links)

## Key Interfaces

```typescript
interface State {
  currentPath: string | null;
  currentRaw: string | null;
  viewMode: 'raw' | 'rendered';
  expandedPaths: Set<string>;
  hiddenFolders: Set<string>;
  openTabs: string[];
  search: string;
}

interface StateListener {
  (state: State): void;
}

interface EventMap {
  'stateChanged': State;
  'fileOpened': { path: string; content: string | null };
  'contentRendered': HTMLElement;
  'mermaidRendered': SVGElement[];
}
```

## Integration Points

- **app.ts** orchestrates all modules, wires event listeners, calls init()
- **State changes** published to all subscribers via event emitter pattern
- **DOM queries** isolated to domHelpers and individual module entry points (not scattered)
- **Vendor libs** (marked, mermaid, turndown) imported at module level and configured once
