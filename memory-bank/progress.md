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
- PWA installability with offline app-shell caching (network-first service
  worker, `CACHE_VERSION = 'v2'`)

## What's Left to Build
- [ ] Phase 3: pin/favorite directories in the picker
- [ ] Phase 3: per-entry removal from Recent history
- [ ] Phase 3: inline error state on repeated `/api/nearby-dirs` failures
- [ ] Phase 3: stronger visual distinction between suggestion categories

## Current Status
Phase 2 shipped and verified working in-browser. Phase 3 specs are being
generated (spec-writer agent in flight as of this Memory Bank init).

## Known Issues
None open. All three Phase 2 dropdown bugs (wrong DOM container,
click-outside targeting, and the `isDropdownOpen()` stale-response guard
that blocked first-ever renders) were found and fixed — see
`activeContext.md` for details.
