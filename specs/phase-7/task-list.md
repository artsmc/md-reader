# Task List: HTML Mini-Browser + Presentation Mode

**Feature ID:** html-mini-browser | **Phase:** md-reader Phase 7

Full design rationale in `specs/overnight-plan.md` Phase 7 section. This is
the most invasive phase so far — it touches the tab/file model
(`fileManager.ts`) that every other feature already depends on. Read
`CLAUDE.md`'s module graph before starting any task.

**Verified current-code facts this task list depends on (do not re-derive,
just confirm they still hold before editing):**
- `FileManager.openFile(path)` unconditionally calls `fetchAndCache(path)`,
  which hits `/api/file?path=` and treats the response as a markdown
  string. There is no file-type branching anywhere in `fileManager.ts`.
- `app.ts`'s `renderActiveFile()` treats `currentRaw === null` as a hard
  "Could not load file" error state — this must become type-aware, since
  HTML tabs will legitimately have `currentRaw === null` (they don't use
  the markdown content-cache at all).
- The existing `/assets/*` route in `server.js` is the precedent for a
  raw-byte-serving (non-JSON) route living outside `/api/*`, guarded by
  `resolveSafe()` and an extension allowlist. The new HTML route follows
  this same shape, not `/api/file`'s JSON-envelope shape.

---

## Phase 1 — Backend (server.js)

- [ ] **Task 1** — Extend `buildTree()` to include `.html`/`.htm` files.
  - File: `server.js`
  - In the file-collecting branch of `buildTree()` (currently
    `entry.isFile() && entry.name.toLowerCase().endsWith('.md')`), also
    match `.html`/`.htm`. Add a `fileType: 'md' | 'html'` field to each file
    node (derived from the matched extension) so the frontend can render
    tree icons and dispatch view logic without re-parsing the path.
  - Do NOT change `collectMdFiles()` (used by search and quick-open) — HTML
    files are not searchable content in this phase, markdown-only search is
    an intentional scope boundary, not an oversight.
  - Verify: `curl http://localhost:4400/api/tree` on a root containing at
    least one `.html` file shows it in the tree with `fileType: 'html'`,
    and existing `.md` entries now also carry `fileType: 'md'` (additive
    field, do not break existing tree consumers).
  - Size: small

- [ ] **Task 2** — Add `GET /raw-html?path=` route.
  - File: `server.js`
  - Mirror `/assets/*`'s shape (guarded by `resolveSafe()`, extension
    check) rather than `/api/file`'s (this must return raw HTML bytes for
    an iframe `src` to load directly, not a JSON envelope).
  - Validate the extension is `.html` or `.htm` (case-insensitive) before
    calling `resolveSafe()` — reject anything else with 400, same defensive
    posture as `/assets/*`'s `ASSET_EXTENSIONS` check.
  - `res.sendFile(abs, ...)` — Express infers `Content-Type: text/html`
    automatically from the extension; no manual header needed.
  - This route is intentionally NOT restricted from serving arbitrary HTML
    content the way `/api/file` restricts to markdown-only — it's still
    confined to `ROOT_DIR` via `resolveSafe()`, just not further restricted
    by content type beyond the `.html`/`.htm` extension check.
  - Verify: `curl http://localhost:4400/raw-html?path=<relative-html-path>`
    returns the file's raw HTML with `Content-Type: text/html`. A `../`
    traversal attempt or a non-`.html` extension returns 400.
  - Size: small

---

## Phase 2 — Tab model (src/fileManager.ts)

- [ ] **Task 3** — Make `FileManager.openFile()` file-type aware.
  - File: `src/fileManager.ts`
  - Read the current file in full first — this is a small, precise change
    to one method, not a rewrite.
  - Change: only call `fetchAndCache(path)` (and thus only hit
    `/api/file`) when `path.toLowerCase().endsWith('.md')`. For any other
    extension, skip the fetch entirely and treat content as `null` —
    `openTabs`/`currentPath` bookkeeping proceeds exactly as today
    regardless of file type; only the content-fetch is conditional.
  - This is the ONLY change `fileManager.ts` needs. Tab open/close,
    scroll-position tracking, and `clearAll()` are already file-type
    agnostic (they operate on path strings) and need no changes.
  - Verify: `npx tsc --noEmit --strict` passes. Confirm existing `.md`
    behavior is byte-for-byte unchanged by reading the diff — this method
    is used by every tab-open path in the app, a mistake here breaks
    everything, not just the new feature.
  - Size: small

---

## Phase 3 — HTML viewer + wiring

- [ ] **Task 4** — Create `src/htmlViewer.ts`.
  - File: `src/htmlViewer.ts` (new)
  - Small, focused module (this project's `CLAUDE.md` sets a ~150-line
    guideline per module — this should be well under that).
  - `render(path: string, container: HTMLElement): HTMLIFrameElement` —
    creates `<iframe sandbox="allow-same-origin" src="/raw-html?path=<encoded path>">`
    (no `allow-scripts` by default — HTML can carry arbitrary JS and this
    route is intentionally not markdown-restricted), appends to
    `container`, returns the iframe reference.
  - `enableScripts(iframe: HTMLIFrameElement): void` — re-creates the
    iframe (sandbox attribute changes require recreation, not mutation, in
    most browsers — verify this and recreate rather than fight the
    platform if mutation doesn't reliably apply) with
    `sandbox="allow-same-origin allow-scripts"`.
  - A small trust-toggle UI element (e.g. a banner above the iframe: "This
    file may contain scripts. [Enable scripts]" button) — visible whenever
    scripts are currently disabled for the active HTML tab, gone once
    enabled. The toggle's enabled state is per-file-open, not persisted —
    re-opening the same file later defaults back to sandboxed.
  - Verify: `npx tsc --noEmit --strict` passes, `npm run lint` passes.
  - Dependency: Task 2 (needs the real route to point the iframe at).
  - Size: medium

- [ ] **Task 5** — Wire file-type-aware rendering into `src/app.ts`.
  - File: `src/app.ts`
  - Read the CURRENT `renderActiveFile()` function in full (search for that
    exact name) before editing.
  - Branch at the top of `renderActiveFile()`: if `currentPath` ends in
    `.html`/`.htm` (case-insensitive), call `htmlViewer.render(currentPath, contentEl)`
    instead of the markdown pipeline, and return before reaching the
    existing `if (currentRaw === null)` check (that check must stay
    unchanged for markdown paths — do not weaken the "Could not load file"
    error state for actual markdown load failures).
  - Sidebar tree rendering: give `.html`/`.htm` file nodes a distinct icon
    (reuse whatever icon scheme already exists for `.md` files — find it in
    the current tree-rendering code — pick something visually distinct, an
    implementer call, not a hard requirement to match any specific glyph).
  - Verify: opening an `.html` file from the tree shows it sandboxed
    (no script execution) with the trust-toggle banner visible; clicking
    the toggle re-renders with scripts enabled; switching to a different
    tab and back to the HTML tab defaults back to sandboxed (per Task 4's
    "not persisted" behavior). Opening a `.md` file continues to work
    exactly as before — this is the regression-risk check that matters
    most in this task.
  - Dependency: Tasks 3, 4.
  - Size: medium

---

## Phase 4 — Presentation mode

- [ ] **Task 6** — Markdown slide presentation.
  - File: `src/app.ts` or a new small module (implementer's call based on
    how much logic this ends up needing — if it stays small, inline in
    app.ts is fine; if it grows, extract).
  - Slide-boundary detection: split the raw markdown on lines that are
    exactly `---` (three hyphens, nothing else, own line) — but ONLY when
    that line is NOT part of YAML frontmatter (frontmatter's own `---`
    delimiters appear at the very start of the file and immediately
    surround the frontmatter block; a `---` at document position 0 opening
    frontmatter, and the next `---` closing it, are not slide breaks).
    Look at how Marp itself disambiguates this before guessing — the
    general rule is: the first `---` is a frontmatter delimiter only if it
    is the very first line of the file AND a matching closing `---`
    appears later; every other bare `---` on its own line is a slide
    break.
  - "Present" button/toggle in the toolbar (visible when viewing a
    markdown file), opens a full-screen view reusing the existing
    `#lightbox` overlay chrome (already built for Mermaid zoom — read that
    code, reuse its full-screen scaffolding rather than building new
    scaffolding from scratch).
  - Each slide is one section's markdown, rendered through the existing
    `RenderingEngine` exactly like normal view (same `marked`/Mermaid
    pipeline — a slide can contain a diagram).
  - Keyboard: ArrowLeft/ArrowRight (or ArrowUp/ArrowDown) move between
    slides, Escape exits presentation mode back to normal view.
  - Verify: a markdown file with 3+ `---`-delimited sections presents as
    separate full-screen slides with correct navigation; a file with YAML
    frontmatter (starts with `---`, another `---` closing it, then normal
    content) does NOT treat the frontmatter delimiters as slide breaks; a
    file with zero `---` sections presents as a single slide (the whole
    document), not an error.
  - Dependency: none beyond existing rendering.ts (independent of Tasks
    1-5, can be built in parallel with them if convenient given they touch
    different concerns, though this task list presents it after for
    reading clarity).
  - Size: medium

- [ ] **Task 7** — HTML deck presentation mode.
  - File: `src/htmlViewer.ts` or `app.ts` (wherever Task 6's presentation
    scaffolding lives — reuse it, don't duplicate).
  - For an HTML file, "Present" full-screens the SAME `/raw-html` iframe
    used for normal viewing, but with `allow-scripts` enabled by default
    (unlike normal viewing's sandboxed-by-default) — the explicit
    rationale, which the UI should say plainly to the user (e.g. a
    one-line note when entering presentation mode for an HTML file):
    choosing to present a pre-built deck (reveal.js/Marp export) implies
    trusting it enough to run its own embedded navigation JS; there would
    be no point presenting a reveal.js deck without letting it run.
  - Verify: presenting an HTML file that is a real reveal.js/Marp export
    (if a test fixture is available; if not, verify with a minimal
    hand-written HTML file containing a `<script>` that would only run
    with `allow-scripts`) shows the deck full-screen with its own embedded
    JS functioning.
  - Dependency: Tasks 4, 5, 6 (reuses both the HTML viewer and whatever
    full-screen scaffolding Task 6 built).
  - Size: small

---

## Phase 5 — Styling (public/style.css)

- [ ] **Task 8** — CSS for the HTML viewer, trust-toggle banner, and
  presentation mode.
  - File: `public/style.css`
  - Iframe container: full available content-pane size, no unwanted
    scrollbars-within-scrollbars (the iframe's own document handles its
    internal scrolling).
  - Trust-toggle banner: visually distinct "warning-but-not-alarming"
    styling (this is a normal feature, not a security incident) — a subtle
    top bar, not a modal interruption.
  - Presentation mode: full-viewport, dark background consistent with the
    existing `#lightbox` treatment, slide content centered.
  - Dependency: Tasks 4-7 (need real markup to style against).
  - Size: small

---

## Notes

- No new npm dependencies for this phase.
- `resolveSafe()` continues to be the path-traversal guard for the new
  `/raw-html` route — do not introduce a second, parallel guard
  implementation.
- Gate before moving to Phase 8: `npm run lint`, `npx tsc --noEmit --strict`,
  `npm run build` all clean, plus `agent-browser` interactive test covering:
  opening an `.html` file (sandboxed by default, trust toggle works),
  opening a `.md` file (unregressed), markdown presentation mode with a
  multi-slide file and a frontmatter-containing file, and confirming
  existing tab open/close/switch behavior across both file types is not
  regressed (this task list's single biggest regression-risk area is
  Task 3's change to `FileManager.openFile()`, since every tab interaction
  in the entire app flows through it).
