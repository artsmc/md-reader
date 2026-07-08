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

## What's Left to Build
- [ ] Phase 9: Ask-your-docs AI panel — isolated `ai-service/` + Mastra
      agent + LiteLLM (real vector retrieval via `titan-embed-text-v2`,
      not keyword stuffing)
- [ ] Phase 10: Toolbar UX polish (user-requested mid-session) — grouped
      view/action button clusters with a divider, consistent sizing,
      restyled Present button; plus a pre-existing Mermaid lightbox
      off-center/clipping bug (root-caused, fix documented in
      `specs/overnight-plan.md`, not yet implemented)

## Current Status
Phases 1-8 shipped, gated, and interactively verified. This is an overnight
autonomous build (user granted full autonomy, went offline) — see
`activeContext.md`'s Current Focus for the live status and
`specs/overnight-plan.md` for the full plan including Phase 10's two
user-requested additions.

## Known Issues
None open in shipped phases. Every bug found this session (across all
eight completed phases) was found and fixed before that phase was declared
done — see `activeContext.md`'s per-phase entries for the full list (Phase
8 is the first phase this session where independent follow-up testing
found nothing beyond what the phase's own verification already caught).
The one known-but-not-yet-fixed issue is the Mermaid lightbox off-center/
clipping bug, explicitly scheduled for Phase 10 with its root cause already
diagnosed (`svgPanZoom()` measures the lightbox container synchronously,
same tick as the `.open` class toggle that makes it visible — before the
browser has necessarily laid it out).
