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

## What's Left to Build
Nothing outstanding from `specs/overnight-plan.md` — Phases 4 through 11
are all shipped.

## Current Status
Phases 1-11 shipped, gated, and interactively verified. This is an
overnight autonomous build (user granted full autonomy, went offline) —
see `activeContext.md`'s Current Focus for the live status and
`specs/overnight-plan.md` for the full plan.

## Known Issues
None open. Every bug found this session (across all ten completed phases)
was found and fixed before that phase was declared done — see
`activeContext.md`'s per-phase entries for the full list (Phase 8 is the
only phase this session where independent follow-up testing found nothing
beyond what the phase's own verification already caught; Phase 9's
follow-up pass found one real Escape-priority-ordering regression and one
uncommitted-CSS gap; Phase 10 survived an interrupted background workflow
mid-implementation, recovered by inspecting and committing the
already-correct working-tree diff directly rather than re-running the
workflow — all fixed and re-verified before shipping).
