# Progress

## What's Working
- Core markdown browsing: sidebar tree, tabs, Visual/Raw view toggle,
  Mermaid rendering with pan/zoom lightbox
- Cross-file content search and sidebar filename filter
- Copy-highlighted-text popover (visual & raw mode)
- Runtime root-directory switching (Phase 1): modal, `POST /api/root`
  validation, state reset, persistence across reloads
- Autocomplete directory picker (Phase 2): Recent + Nearby suggestion
  dropdown, keyboard navigation, click-outside-to-close, context-aware
  Escape
- Dir-picker polish pass (Phase 3): pinned directories, per-entry Recent
  removal, inline error state on repeated fetch failures, category-distinct
  accents
- Cross-root search (Phase 4): `GET /api/search-multi` fans the existing
  search logic out across pinned+recent roots, results grouped by root;
  clicking a cross-root result switches root then opens the file
- Fuzzy quick-open palette (Phase 5): `Ctrl`/`Cmd+P`, fzf-style scoring
  over the current root's markdown files
- Heading outline/TOC (Phase 6): collapsible sidebar panel, click-to-scroll,
  correctly empty in Raw mode, rebuilds cleanly on every tab/mode change
- HTML mini-browser + presentation mode (Phase 7): `.html`/`.htm` files
  browsable in the tree, sandboxed-by-default iframe viewing with an
  explicit non-persisted "Enable scripts" trust toggle, full-screen
  presentation mode for both markdown (`---`-delimited slides, correctly
  excluding frontmatter and setext headings) and HTML decks (scripts
  enabled by default, reusing the same `#lightbox` chrome as Mermaid zoom)
- Diagram-as-code (Phase 8): Graphviz (`@viz-js/viz`) and D2
  (`@terrastruct/d2`) fenced-code-block rendering, both dynamically
  imported only when actually used (confirmed via live network-request
  inspection), reusing the shared Mermaid lightbox and copy-as-markdown
  round-trip
- PWA installability with offline app-shell caching (network-first service
  worker, `CACHE_VERSION = 'v2'`)
- Ask-your-docs AI panel (Phase 9): toolbar-toggled chat side panel
  (`src/chatManager.ts`) backed by an isolated `ai-service/` subprocess
  (own `package.json`, zero new deps in the core app) running a Mastra
  `docs-qa` agent over real `titan-embed-text-v2` vector retrieval via the
  LiteLLM sandbox, proxied through a new `POST /api/ask` route in
  `server.js`; cheap-by-default model routing with a "Smart model" toggle,
  graceful "AI service unavailable" degradation when `ai-service` isn't
  running, re-indexes automatically on root switch
- Toolbar UX polish + Mermaid lightbox fix (Phase 10): grouped view/action
  button clusters (`#toolbar-view-cluster`/`#toolbar-action-cluster`) with
  a divider, consistent 28×28 icon-button sizing, restyled Present button;
  Mermaid/Graphviz/D2 lightbox zoom now fits and centers correctly for any
  diagram aspect ratio (`svgPanZoom()` init deferred to
  `requestAnimationFrame` so it measures a fully laid-out container)
- Chat panel close button + outline icon fix + Motion animations
  (Phase 11, all 3 items): `.chat-header` with a "×" close button inside
  the ask-your-docs panel; outline toggle's hamburger-style `≡` replaced
  with a three-line decreasing-width SVG icon matching the existing
  toolbar icon convention; real `animate()`-driven transitions (via
  `motion@12.42.2`) replace instant `.hidden`-class flashes for sidebar
  folder expand/collapse, the outline panel reveal (both via a shared
  `scrollHeight`-measured `animateHeightToggle()` helper in
  `domHelpers.ts`), and the chat panel's slide+fade open/close — all
  three respect `prefers-reduced-motion` via explicit `matchMedia` checks
- Local activity logging (SQLite via `better-sqlite3`) for root switches,
  file views, searches, quick-opens, and ask-your-docs questions; the chat
  panel gained an onboarding empty state with sample prompts and a History
  tab to revisit past Q&A
- Ask-your-docs retrieval rebuilt on a synchronous heading-tree index +
  agentic file reads instead of embeddings — the prior embedding pipeline
  crashed the `ai-service` process outright on large roots (1,611+ files);
  the new approach makes zero embedding calls and scales to thousands of
  files
- Ad-hoc file open: drag a `.md`/`.html` file in from anywhere on the
  filesystem (or use the sidebar hamburger menu's "Open file…") to open it
  in its own tab without it needing to be under the active root; content
  persists to its own SQLite store across reloads, and dropped HTML gets
  the same sandboxed-iframe-by-default protection as tree-based HTML files
- Backlinks panel (Phase 17): a sidebar panel, sibling to the outline panel,
  showing which other `.md` files link TO the active file — `GET
  /api/backlinks` scans the current root's markdown for links resolving to
  the target (mirroring the frontend's own relative-path resolution exactly,
  so a backlink entry always agrees with what a real click would do), zero
  new npm dependencies, single-root scoped for v1. Frontend guards against
  stale responses on fast tab/root switching via the same generation-counter
  pattern already proven in `chatManager.ts`/`dirPicker.ts`.
- In-place editing (Phase 18): tree-based `.md` files can now be edited
  directly, in both view modes. Visual view is WYSIWYG — the rendered
  `#content` becomes `contenteditable`, with diagram/code/image nodes
  islanded (`contentEditable="false"`) so they can't be corrupted; Save runs
  the existing `turndownService` round-trip, needing **zero new npm
  dependencies** since the markdown⇄HTML pipeline already existed for
  copy-as-markdown. Raw view gets a real CodeMirror 6 source editor
  (`@codemirror/*`, lazy-loaded only on first entry to raw edit mode — a
  separate ~571KB chunk, confirmed via build output never touching
  `app.bundle.js`), themed to the app's existing CSS custom properties, with
  Ctrl/Cmd+S wired to save. `PUT /api/file` (new — the first write endpoint
  this tool has ever had) checks the file's on-disk mtime against what the
  client last loaded and returns `409` on a mismatch, surfacing an
  Overwrite/Reload/Cancel dialog instead of silently clobbering a concurrent
  edit — a direct response to this repo's own documented history of
  concurrent-session lost-write collisions. Navigation guards (tab close,
  tree/palette/in-doc-link navigation, root switch) all prompt before
  discarding unsaved edits, funneled through the few existing central
  functions (`openFile()`, `performRootSwitch()`) rather than wrapped at
  every call site. Editing is scoped to tree-based `.md` files only —
  ad-hoc files (separate SQLite persistence, no filesystem path) and
  `.html`/`.htm` files (iframe-rendered, not markdown) are explicitly out of
  scope, with the Edit button disabled and tooltipped for both.
- AI-assisted suggest-edit (Phase 19): select a passage in rendered view,
  click "Suggest edit" (a second button added to the existing copy-selection
  popover), and get an AI rewrite back in a preview panel with Accept/Reject.
  New tools-free, single-shot Mastra agent in `ai-service/` (no
  multi-turn tool-calling loop like the docs-qa agent needs — it only ever
  sees the snippet + a capped window of document context passed directly in
  the prompt) behind a new `POST /suggest-edit` route, proxied via a new
  `POST /api/suggest-edit` in `server.js` mirroring `/api/ask`'s exact
  error-handling shape. Accept enters Phase 18 edit mode if not already
  active, inserts the suggestion (parsed via the existing `marked` global)
  at the originally-selected DOM Range, and marks the file dirty — Phase
  18's own Save/Cancel then owns persistence; suggest-edit never writes to
  disk itself. Zero new npm dependencies in either runtime. A tab-change
  guard disables Accept (with an explicit notice) if the user switched
  tabs while a suggestion was in flight.
- AI action menu (Phase 20): direct user feedback after testing Phase 19
  ("the button is not very clear, I'm looking for a set of AI options" /
  "even an input box where I can type up what I want") replaced the single
  fixed "Suggest edit" action with a structured menu — Notion's AI
  text-selection menu used as the literal reference pattern. New
  `src/suggestMenu.ts` (standalone, mirrors `paletteManager.ts`) offers 7
  presets (Rewrite, Check grammar, Shorter, Descriptive, Detailed, Friendly,
  Professional — grouped into ungrouped/"MAKE IT"/"CHANGE TONE TO" sections)
  plus a free-text custom-instruction input (500-char cap, no-op on empty
  submit). The entire Phase 19 result-panel pipeline (loading → preview →
  Accept/Reject → dirty flag) is reused unchanged — only the trigger path
  changed: clicking the renamed "✦ AI edits ▾" button now opens the menu
  instead of firing a request immediately; picking any item calls the same
  `trigger()` with a new `instruction` parameter that flows through
  `server.js` → `ai-service`'s prompt construction. "Continue writing" was
  explicitly descoped (originally named a "Phase 21" follow-up, but
  `specs/phase-21/` was independently claimed by the UI modernization work
  below — renumbered Phase 22+; needs an insert-after rather than
  replace-in-place DOM path, real added scope vs. the other 7 actions which
  all reuse the existing Replace pipeline identically). Zero new npm
  dependencies.
- UI modernization (Phase 21): the app now reads like a dedicated reading
  tool rather than a generic dark dev-panel. Rendered markdown gets a real
  reading surface (16px/1.75 line-height body, 72ch measure, a deliberate
  h1–h6 type scale, `ui-monospace`-first code, tabular numerals in tables)
  while sidebar/toolbar chrome stays compact. The old 6-variable `:root`
  became a full design-token system (stepped surfaces, accent tints,
  shadow/radius/spacing scales, semantic success/warn/danger colors), which
  made a **light theme** (via `prefers-color-scheme`) essentially free —
  ~82 hard-coded color literals swept into tokens. Chrome polish: pill
  tabs, backdrop-blur toolbar/tabbar, chevron tree icons, panel-enter
  transitions via `@starting-style` (no JS changes), a global
  `:focus-visible` ring, and one global `prefers-reduced-motion` kill
  switch replacing 4 old scoped blocks. Mermaid diagrams deliberately stay
  dark in light mode (documented limitation, not a bug). Validated in
  dark/light/reduced-motion via headless-Chrome screenshots. Since this
  entry was first written, a manual light/dark/system theme toggle
  (`src/themeManager.ts`) and beautiful-mermaid hybrid rendering (diagrams
  now follow the active theme instead of always staying dark) have also
  landed and committed under the Phase 21 umbrella.
- Continue writing (Phase 22): an 8th, first-position item in the Phase 20
  AI action menu extends a selection instead of replacing it — Accept
  preserves the original text and inserts the AI's continuation as a new
  block immediately after it. Zero backend/`ai-service` changes; the new
  `SuggestMode` type is the only new surface, threaded through the
  existing Phase 19/20 pipeline. Custom free-text instructions stay in
  replace mode (no v1 UI for requesting continue-mode via custom text).

## In Progress (uncommitted, not yet verified)
- Right-click context menus (`contextMenu.ts` generic manager): tab bar
  (Close Tab/Others/Left/Right via `tabContextMenu.ts`), sidebar tree
  folders ("Load Folder as Project"), sidebar tree `.md` files
  (Rename/Copy Relative Path/Copy Root Path)
- New `POST /api/rename` endpoint (same-directory rename only, `.md`
  extension mandatory, `resolveSafe()`-validated, 409 on collision);
  renaming an open tab closes the old path and reopens the new one
- Old two-button `#copy-popover` removed entirely — folded into
  `suggestMenu.ts`'s action menu as a "Copy Markdown" first row
  (`copyPopover.ts` now selection-tracking only); presets extracted to a
  new `suggestPresets.ts`
- Enter-to-submit on the root-picker input; `sw.js` cache bumped to `v6`
- **Still needed before this counts as done:** a spec, a commit, a live
  browser verification pass, and a `CLAUDE.md` module-graph/endpoint-table
  update. See `activeContext.md`'s Current Focus/Recent Changes for full
  detail.

## What's Left to Build
Aside from finishing the in-progress work above, no other follow-up work
is currently queued. A further ask-your-docs retrieval latency improvement
(batching multiple file reads per tool call) may be mid-flight from a
concurrent session — see `specs/phase-15/` before assuming it's done or
picking it up.

## Current Status
Core browsing, search, diagrams, AI docs Q&A with history, activity
logging, ad-hoc file open, the backlinks panel, in-place editing, the AI
action menu (suggest-edit with presets, custom instructions, and continue
writing), and the UI modernization pass (design tokens + light/dark/system
theme toggle) are all shipped and interactively verified. See
`activeContext.md`'s Current Focus for the latest state. Context menus and
file rename (above) are additionally implemented in the working tree but
not yet committed or verified.

## Known Issues
None open. Every bug found across this repo's history was found and fixed
before being declared done — see `activeContext.md`'s Learnings and
per-feature entries for specifics.
