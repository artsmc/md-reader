# Module Reference

Architecture reference for `src/`. Each section covers one module: its
responsibility, exports, dependencies, type interfaces, and a minimal usage
example. See `specs/FRS.md` for the originating spec this extraction follows.

## Dependency graph

```
domHelpers.ts (root, no src imports)
state.ts      (root, no src imports)
  |
  +-- fileManager.ts   -> state
  +-- rendering.ts     -> state, domHelpers
  |     |
  |     +-- viewModes.ts -> state, rendering
  +-- searchManager.ts -> state, domHelpers
  +-- copyPopover.ts   -> state, domHelpers

app.ts (orchestrator) -> state, fileManager, rendering, viewModes,
                          copyPopover, searchManager, domHelpers
                          (no module imports from app.ts)
```

Verified acyclic via `npm run type-check`. `domHelpers.ts` and `state.ts` are
the only modules with zero `src/` imports; every other module depends on one
or both of them, directly or transitively.

---

## state.ts

**Responsibility:** Owns the single in-memory `AppState` object and its
localStorage persistence (read/write/serialize).

**Exports**
- `class StateManager` — `getState()`, `setState(delta)`, `loadPersisted()`, `persist()`
- `interface AppState`
- `interface PersistedState`
- `type StateDeltas = Partial<AppState>`
- `type ViewMode = 'raw' | 'rendered'`

**Dependencies:** none (`src/` root module).

**Type interfaces**
```ts
interface AppState {
  currentPath: string | null;
  currentRaw: string | null;
  viewMode: ViewMode;
  expandedPaths: Set<string>;
  hiddenFolders: Set<string>;
  openTabs: string[];
  search: string;
  scrollPositions: Record<string, number>;
}

interface PersistedState {
  expandedPaths?: string[];
  hiddenFolders?: string[];
  openTabs?: string[];
  currentPath?: string | null;
  viewMode?: ViewMode;
  search?: string;
  scrollPositions?: Record<string, number>;
}
```

**Example**
```ts
import { StateManager } from './state';

const state = new StateManager();
state.loadPersisted();             // adopts localStorage state (or defaults)
state.setState({ search: 'todo' }); // merge a partial update
state.persist();                    // write current state back to localStorage
```

---

## fileManager.ts

**Responsibility:** File I/O against `/api/file` plus tab lifecycle (open,
close, cache, scroll position bookkeeping). Never touches the DOM.

**Exports**
- `class FileManager` — `openFile()`, `closeTab()`, `getContent()`, `getAllTabs()`, `getScrollPosition()`, `setScrollPosition()`, `getAllScrollPositions()`
- `interface FileHandle`

**Dependencies:** `./state` (`StateManager`)

**Type interfaces**
```ts
interface FileHandle {
  path: string;
  content: string | null;
  loadedAt: number;
}
```

**Example**
```ts
import { StateManager } from './state';
import { FileManager } from './fileManager';

const state = new StateManager();
const files = new FileManager(state);

const content = await files.openFile('README.md', /* previousScrollTop */ 0);
// ... render `content` ...
files.closeTab('README.md');
```

---

## rendering.ts

**Responsibility:** Configures the shared `marked` singleton (link/image
overrides that tag elements with `data-md-href` / `data-md-src` for the
copy-as-markdown feature) and renders markdown to a detached `HTMLElement`
for either view mode, including Mermaid fence wrapping and execution.

**Exports**
- `class RenderingEngine` — `render(markdown, mode)`, `runMermaid(root)`

**Dependencies:** `./state` (`StateManager`, `ViewMode` — type-only), `./domHelpers` (`escapeAttr`, `normalizeRelativePath`, `resolveAssetUrl`). Also uses the `marked` and `mermaid` UMD globals declared in `src/types.d.ts`.

**Type interfaces:** none defined here (consumes `ViewMode` from `state.ts`).

**Example**
```ts
import { RenderingEngine } from './rendering';

const renderer = new RenderingEngine(state);
const el = renderer.render(markdownSource, 'rendered');
contentEl.replaceChildren(el);
await renderer.runMermaid(el); // must run after `el` is in the document
```

---

## viewModes.ts

**Responsibility:** Owns the `#mode-rendered` / `#mode-raw` toolbar buttons —
toggles their active styling, persists the chosen mode, and re-renders the
open file via `RenderingEngine`.

**Exports**
- `class ViewModeManager` — `init()`, `setMode(mode)`
- `type ViewMode = 'raw' | 'rendered'` (re-exported for convenience)

**Dependencies:** `./state` (`StateManager`), `./rendering` (`RenderingEngine`)

**Type interfaces:** none defined here.

**Example**
```ts
import { ViewModeManager } from './viewModes';

const viewModes = new ViewModeManager(state, renderer);
viewModes.init();          // wires button click handlers, syncs initial state
viewModes.setMode('raw');  // switch programmatically
```

---

## searchManager.ts

**Responsibility:** Sidebar tree name-filter plus the debounced cross-file
`/api/search` content search panel (`#content-matches`).

**Exports**
- `class SearchManager` — `filterTree(query)`, `scheduleContentSearch(query)`, `searchContent(query)`
- `interface SearchResult`
- `interface SearchManagerElements`
- `type NavigateToFile = (path: string) => void | Promise<void>`

**Dependencies:** `./state` (`StateManager`, type-only), `./domHelpers` (`expandAncestors`, `filterList`)

**Type interfaces**
```ts
interface SearchResult {
  path: string;
  snippet: string;
}

interface SearchManagerElements {
  treeEl: HTMLElement;
  contentMatchesEl: HTMLElement;
}
```

**Example**
```ts
import { SearchManager } from './searchManager';

const search = new SearchManager(
  state,
  { treeEl, contentMatchesEl },
  (path) => openFile(path), // NavigateToFile callback
);

search.filterTree('todo');            // instant name filter
search.scheduleContentSearch('todo'); // debounced /api/search round trip
```

---

## copyPopover.ts

**Responsibility:** Tracks the current text selection inside `#content`,
positions a "Copy Markdown" popover above/below it (or at the cursor on
right-click), and copies the selection as markdown on click.

**Exports**
- `class CopyPopoverManager` — `init()`, `hide()`
- `interface CopyPopoverElements`

**Dependencies:** `./state` (`StateManager`, type-only), `./domHelpers` (`copyToClipboard`, `getSelectionAsMarkdown`)

**Type interfaces**
```ts
interface CopyPopoverElements {
  popoverEl: HTMLElement;
  buttonEl: HTMLElement;
  labelEl: HTMLElement;
  contentEl: HTMLElement;
  toolbarEl: HTMLElement;
  scrollEl: HTMLElement;
}
```

**Example**
```ts
import { CopyPopoverManager } from './copyPopover';

const copyPopover = new CopyPopoverManager(state, {
  popoverEl, buttonEl, labelEl, contentEl, toolbarEl, scrollEl: mainEl,
});
copyPopover.init(); // wires selectionchange/contextmenu/scroll/click-away/Escape
```

---

## domHelpers.ts

**Responsibility:** Pure DOM/clipboard/path utilities, plus the shared
`turndownService` singleton (HTML-to-markdown, used by the copy feature).
No imports from other `src/` modules — every function takes whatever
context it needs (element, current path, view mode, expanded-paths set) as
a parameter rather than reaching for globals.

**Exports (5 utility functions + singleton)**
- `normalizeRelativePath(href, currentPath)` — resolves a relative markdown href against the current file's directory, collapsing `.`/`..`
- `resolveAssetUrl(href, currentPath)` — maps a markdown-relative href to its `/assets/...` server URL
- `escapeAttr(value)` — escapes a value for a double-quoted HTML attribute
- `getSelectionAsMarkdown(contentEl, viewMode)` — current window selection as markdown (raw text in raw mode, turndown conversion in rendered mode)
- `copyToClipboard(text)` — async Clipboard API with a `execCommand('copy')` fallback
- `filterList(listEl, query)` — recursive show/hide of tree nodes by name match
- `expandAncestors(filePath, expandedPaths)` — expands every ancestor directory of a file in the sidebar tree
- `turndownService` — configured `TurndownService` singleton with custom rules for resolved links/images and mermaid source reconstruction

**Dependencies:** none (`src/` root module). Uses the `TurndownService` UMD global declared in `src/types.d.ts`.

**Type interfaces:** none defined here.

**Example**
```ts
import { resolveAssetUrl, escapeAttr, turndownService } from './domHelpers';

const url = resolveAssetUrl('../diagrams/flow.png', 'apps/foo/README.md');
const safe = escapeAttr(title);
const markdown = turndownService.turndown('<p>Hello <b>world</b></p>');
```

---

## app.ts

**Responsibility:** Entry point. Instantiates every module above, wires the
DOM glue that doesn't belong in any single extracted module (sidebar file
tree, folder-visibility filter panel, tab bar, mermaid lightbox), and calls
`init()`. No module imports from `app.ts` — it is a pure consumer sitting at
the top of the dependency graph.

**Exports:** none (side-effecting module, registered as the page's module
script in `index.html`).

**Dependencies:** `./state`, `./fileManager`, `./rendering`, `./viewModes`, `./copyPopover`, `./searchManager`, `./domHelpers`

**Type interfaces**
```ts
interface TreeNode {
  type: 'dir' | 'file';
  name: string;
  path: string;
  children?: TreeNode[];
}

interface TreeResponse {
  root: string;
  tree: TreeNode[];
}
```

**Example (shape of the wiring, not runnable in isolation)**
```ts
const state = new StateManager();
state.loadPersisted();

const fileManager = new FileManager(state);
const renderingEngine = new RenderingEngine(state);
const viewModeManager = new ViewModeManager(state, renderingEngine);
const copyPopover = new CopyPopoverManager(state, { /* ...elements */ });
const searchManager = new SearchManager(state, { treeEl, contentMatchesEl }, navigateToFile);

viewModeManager.init();
copyPopover.init();
void init(); // loads the tree, restores tabs/search, opens the persisted file
```

---

## Notes on vendor libraries

`marked`, `mermaid`, `svg-pan-zoom`, and `turndown` are loaded as UMD globals
via `<script>` tags in `index.html` (served from `/vendor/*` by
`server.js`'s Express static middleware over `node_modules`), not as npm
ESM imports. This keeps them off Vite's module graph and out of
`app.bundle.js`, so the app's own bundle stays well under its size budget.
Their shapes are declared ambiently in `src/types.d.ts` (`marked`/`mermaid`
via `import type` from the real `@types` packages; `TurndownService` and
`svgPanZoom` hand-declared, since neither ships `@types`).
