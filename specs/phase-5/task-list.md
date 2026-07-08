# Task List: Fuzzy Quick-Open Palette

**Feature ID:** fuzzy-quick-open | **Phase:** md-reader Phase 5

Full design in `specs/overnight-plan.md` Phase 5 section.

---

## Phase 1 — Backend (server.js)

- [ ] **Task 1** — Add `GET /api/all-files` endpoint.
  - File: `server.js`
  - Reuse the EXISTING `collectMdFiles(dirAbs, out)` function verbatim
    (confirmed already returns a flat list of absolute `.md` paths via
    recursive traversal with the same dot-file/`SKIP_DIRS` skip logic as
    `buildTree()` — do not write new traversal logic, do not duplicate
    `collectMdFiles`, just call it).
  - Handler: `collectMdFiles(ROOT_DIR, files)`, map each absolute path to
    `{ path: path.relative(ROOT_DIR, abs), name: path.basename(abs) }`,
    return `{ files: [...] }`. No query params needed — always the full
    current-root file list (client does the fuzzy filtering).
  - Verify: `curl http://localhost:4400/api/all-files` returns every `.md`
    file under the current root as `{path, name}` pairs.
  - Size: small

---

## Phase 2 — Frontend (new src/paletteManager.ts)

- [ ] **Task 2** — Create `PaletteManager` class with fuzzy matching and dropdown UI.
  - File: `src/paletteManager.ts` (new)
  - Read `src/dirPicker.ts` first for the established suggestion-dropdown
    pattern (DOM construction, keyboard nav with wrapping, click-outside
    close) — this module should feel structurally consistent with it, not
    reinvent the interaction model.
  - Fuzzy match algorithm (no library, ~40 lines): a candidate matches a
    query if every query character appears in the candidate string in
    order (subsequence match, case-insensitive). Score matches by: bonus
    for consecutive-character runs, bonus for a match starting right after
    a `/` or `-`/`_` word boundary, penalty for total match span length
    (tighter matches rank higher). Sort descending by score, cap displayed
    results at 20.
  - Class interface: `constructor(triggerKeyCombo, containerEl or similar)`,
    `init()` to wire the `Ctrl+P`/`Cmd+P` keydown listener on
    `document` (must `e.preventDefault()` to stop the browser's native
    print dialog), `open()` fetches `/api/all-files` (cache the result,
    only refetch if the palette is reopened after a root switch — listen
    for whatever signal `resetStateForRootChange()` in `app.ts` already
    provides, or simplest: refetch every time `open()` is called, keep it
    correct-but-simple for v1 since this is a small file list), `close()`.
  - Palette DOM: full-screen-centered modal-like overlay (visually distinct
    from the root-switcher modal — this opens over the main content area,
    not tied to the header), text input at top, filtered results below as
    the user types, reusing `.dir-suggestion`-equivalent row styling
    (new class names scoped to this feature, e.g. `.palette-result`, but
    same visual weight/spacing as the established pattern).
  - Keyboard: ArrowUp/Down navigate with wrapping (same algorithm as
    `dirPicker.ts`), Enter opens the highlighted file (call into
    `FileManager`'s existing open-file path — read `app.ts` to find the
    right function to call), Escape closes the palette.
  - Click a result: same as Enter.
  - Verify: `Ctrl+P` opens the palette without triggering the browser print
    dialog, typing a partial/scattered-letter filename match surfaces the
    right file near the top of results, Enter opens it in a new or existing
    tab consistent with how clicking a sidebar tree item currently behaves.
  - Dependency: Task 1.
  - Size: medium

---

## Phase 3 — Wiring (src/app.ts)

- [ ] **Task 3** — Instantiate and wire `PaletteManager` in `app.ts`.
  - File: `src/app.ts`
  - Import, instantiate once (composition-root pattern already established
    for every other manager in this file), call `init()` in the existing
    `init()` function.
  - No changes to existing Escape-key priority chain are in scope UNLESS
    the palette's own Escape handling needs to compose with it (it
    shouldn't — the palette is a separate overlay, not layered inside the
    root modal — but confirm this by testing Escape while the palette is
    open does not also affect the root modal or lightbox if either happens
    to be open, which would be an unlikely but real edge case worth one
    explicit check).
  - Verify: `npm run build` succeeds, no regressions to existing Escape
    priority (dropdown → root modal → lightbox) from Phase 2/3.
  - Dependency: Task 2.
  - Size: small

---

## Phase 4 — Styling (public/style.css)

- [ ] **Task 4** — Add CSS for the palette overlay and result rows.
  - File: `public/style.css`
  - New section, clearly commented (e.g. `/* Quick-Open Palette */`),
    consistent visual weight with the existing dropdown/modal patterns
    (dark panel, border, shadow) but centered over the main content area,
    not anchored to the header input.
  - Dependency: Task 2 (need real markup/class names to style against).
  - Size: small

---

## Notes

- No new npm dependencies.
- Current-root only — no cross-root quick-open (Phase 4's search already
  covers the cross-root case for content; this is filename-only, current
  root, by design).
- Gate before moving to Phase 6: `npm run lint`, `npx tsc --noEmit --strict`,
  `npm run build` all clean, plus `agent-browser` interactive test of
  Ctrl+P open, fuzzy filter, arrow nav, Enter-to-open, Escape-to-close, and
  a check that Phase 4's search UI and Phase 2/3's root picker still work
  unregressed.
