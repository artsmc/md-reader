# Progress

## What's Working
- Core markdown browsing: sidebar tree, tabs, Visual/Raw view toggle,
  Mermaid rendering with pan/zoom lightbox
- Cross-file content search and sidebar filename filter
- Copy-highlighted-text popover (visual & raw mode)
- Runtime root-directory switching (Phase 1): modal, `POST /api/root`
  validation, state reset, persistence across reloads
- Autocomplete directory picker (Phase 2): Recent (localStorage history,
  max 10) + Nearby (filesystem siblings, max 20, prefix-filtered) sections,
  keyboard navigation (arrows + Enter, wrapping), click-to-select,
  click-outside-to-close, context-aware Escape (dropdown → modal →
  lightbox) — confirmed working end-to-end in-browser
- Dir-picker polish pass (Phase 3): Pinned directories (separate
  `md-reader-dir-pins` localStorage key, no cap, dedup'd out of the
  rendered Recent list without mutating history), per-entry removal from
  Recent via a hover-revealed × button, inline "Could not load
  suggestions" error after 2 consecutive `/api/nearby-dirs` failures
  (resets on next success), category-distinct left-border accents (amber
  Pinned / blue Recent / teal Nearby) — confirmed working end-to-end via
  `agent-browser` automated interactive testing
- PWA installability with offline app-shell caching (network-first service
  worker, `CACHE_VERSION = 'v2'`)

## What's Left to Build
Nothing currently planned beyond the four phases above. Next feature work
is unscoped.

## Current Status
Phase 3 shipped and verified. All three phases of the runtime root-switcher
feature (dynamic root switching → autocomplete picker → pin/remove/error-
state polish) are complete, committed, and interactively tested.

## Known Issues
None open. All three Phase 2 dropdown bugs (wrong DOM container,
click-outside targeting, and the `isDropdownOpen()` stale-response guard
that blocked first-ever renders) were found and fixed — see
`activeContext.md` for details. Phase 3's extra-scrutiny verification pass
(explicitly re-checking for the same bug classes) found zero new bugs,
confirmed by interactive browser testing.
