# Task List: Heading Outline / TOC

**Feature ID:** heading-outline | **Phase:** md-reader Phase 6

Full design in `specs/overnight-plan.md` Phase 6 section. Frontend-only,
no backend changes, no dependency on Phase 4 or 5.

---

## Phase 1 — New module (src/outlineManager.ts)

- [ ] **Task 1** — Create `OutlineManager` class.
  - File: `src/outlineManager.ts` (new)
  - Read `src/rendering.ts` first: `RenderingEngine.render(markdown, mode)`
    returns a detached `HTMLElement` — confirmed signature. This module
    consumes that element after it has been inserted into the live DOM
    (heading extraction needs real elements to scroll to later, not a
    detached clone).
  - `buildOutline(contentRoot: HTMLElement): OutlineEntry[]` — walks
    `contentRoot.querySelectorAll('h1, h2, h3, h4, h5, h6')`, builds a
    nested tree: each heading's nesting level relative to the previous
    heading determines parent/child relationship (standard
    outline-from-headings algorithm — a heading deeper than the previous
    one nests under it; shallower or equal pops back up the stack).
    `OutlineEntry = { text: string, level: number, el: HTMLElement, children: OutlineEntry[] }`.
  - `render(entries: OutlineEntry[]): void` — builds the collapsible panel
    DOM, nested `<ul>`/`<li>` or divs (implementer's call), each entry
    clickable.
  - Click handler: `entry.el.scrollIntoView({ behavior: 'smooth', block: 'start' })`.
  - `show()` / `hide()` — toggles panel visibility.
  - `clear()` — empties the outline (call this when switching tabs/files
    or view modes, so a stale outline never survives a content change).
  - Verify: `recordSelection`-equivalent manual test — feed it a rendered
    element with nested headings (h1 > h2 > h2 > h3 > h1), confirm the
    resulting tree structure is correctly nested, not flat.
  - Size: medium

---

## Phase 2 — Wiring (src/app.ts)

- [ ] **Task 2** — Instantiate `OutlineManager` and wire it to render/view-mode events.
  - File: `src/app.ts`
  - Instantiate once, alongside every other manager (composition-root
    pattern already established in this file).
  - After every successful render into the main content pane (find the
    exact point in the existing file-open/tab-switch flow where the
    rendered element is inserted into the DOM), call
    `outlineManager.buildOutline()` + `render()` with the fresh content.
  - **Raw mode edge case (explicitly called out in the plan doc):** Raw
    mode shows source text, not a rendered DOM with real heading elements.
    When the active tab is in Raw mode, call `outlineManager.clear()` and
    show a "Not available in Raw mode" state instead of erroring on
    `querySelectorAll` against nonexistent structure.
  - Add a toolbar toggle button for the outline panel, consistent with the
    existing "Show/hide folders" sidebar toggle pattern already in this
    file — find that exact pattern and mirror it, not invent a new toggle
    mechanism.
  - Verify: open a file with multiple heading levels in Visual mode →
    outline populates correctly; switch to Raw mode → outline shows the
    empty/unavailable state, not an error; switch back to Visual → outline
    repopulates; switch tabs entirely → outline updates to the new file's
    headings, no stale entries from the previous file.
  - Dependency: Task 1.
  - Size: small

---

## Phase 3 — Styling (public/style.css)

- [ ] **Task 3** — Add CSS for the outline panel.
  - File: `public/style.css`
  - New section (e.g. `/* Heading Outline */`), collapsible panel styling
    consistent with the existing sidebar's visual weight (dark background,
    similar spacing/typography to the file tree already in the sidebar —
    this is conceptually a second tree-like nav element, should look like
    a sibling of the file tree, not a wholly distinct visual style).
  - Nested indentation per heading level (h1 entries flush, h2 indented
    once, h3 indented twice, etc.).
  - Dependency: Task 1 (need real markup to style against).
  - Size: small

---

## Notes

- No new npm dependencies, no backend changes.
- Gate before moving to Phase 7: `npm run lint`, `npx tsc --noEmit --strict`,
  `npm run build` all clean, plus `agent-browser` interactive test: open a
  multi-heading doc, confirm outline populates and click-to-scroll works,
  confirm Raw-mode empty state, confirm no regression to tab switching or
  view-mode toggling from prior phases.
