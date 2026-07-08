# Task List: Diagram-as-Code Expansion (Graphviz required, D2 optional)

**Feature ID:** diagram-as-code | **Phase:** md-reader Phase 8

Full design rationale in `specs/overnight-plan.md` Phase 8 section.
**PlantUML is explicitly excluded** — its standard renderers need a JVM or
a network round-trip to a public server, both wrong for a local tool
reading potentially sensitive docs. Do not add it.

**Scope tiering — read this before starting:**
- **Graphviz (`@viz-js/viz`) is REQUIRED.** Real npm package confirmed to
  exist (`@viz-js/viz@3.28.0`, MIT, zero dependencies, ~5MB unpacked,
  standard ESM/CJS dual package — no special bundler configuration needed
  beyond what Vite already handles for any npm import).
- **D2 (`@terrastruct/d2`) is OPTIONAL / stretch.** Real npm package
  confirmed to exist (`@terrastruct/d2@0.1.33`, MPL-2.0, zero dependencies)
  but it is **59.8MB unpacked** and its browser usage requires a
  **webworker** (its own README: "D2.js uses webworkers to call a WASM
  file", with a separate `./worker` export). If integrating the worker
  cleanly with Vite's bundling proves genuinely difficult within
  reasonable effort, **stop, document why in your final report, and ship
  Graphviz alone.** Do not let D2's integration risk block this phase
  overnight with no one available to help debug a stuck build. This is an
  explicit, pre-authorized scope cut, not a failure.

---

## Phase 1 — Graphviz integration (src/rendering.ts)

- [ ] **Task 1** — Add Graphviz (`.dot`/`.graphviz` fenced blocks) rendering.
  - Files: `package.json` (add `@viz-js/viz` as a dependency), `src/rendering.ts`
  - Read `src/rendering.ts` in full first — this task mirrors the EXISTING
    `wrapMermaidFences()` / `runMermaid()` pattern exactly. Do not invent a
    different architecture for this second diagram engine.
  - `npm install @viz-js/viz`. Verify the actual API by reading
    `node_modules/@viz-js/viz/types/index.d.ts` after install — do not
    guess the API shape. (Expected shape, confirm before relying on it:
    an async `instance()` factory that resolves to an object with a render
    method producing SVG from DOT source — verify the exact function/method
    names from the real type definitions.)
  - Unlike `mermaid` (loaded eagerly as a UMD global in every page load,
    per this project's established but *not universally mandatory*
    pattern — see `src/types.d.ts`'s header comment for why that pattern
    exists: keeping large libraries off Vite's module graph), Graphviz
    should be **dynamically imported** (`await import('@viz-js/viz')`)
    lazily, only when a `code.language-dot` block is actually found in the
    document being rendered — most documents won't have one, and eagerly
    loading a 5MB WASM payload for every page view would regress this
    project's bundle-size discipline for a feature most views don't use.
    This is a deliberate, better-reasoned deviation from the Mermaid
    precedent, not an inconsistency — explain this reasoning in your
    commit message if asked, but the deviation itself is pre-approved.
  - Wire the same way `wrapMermaidFences` does: find `code.language-dot`
    blocks (also accept `code.language-graphviz` as an alias for the same
    engine), wrap in a container analogous to `.mermaid-wrap` (e.g.
    `.graphviz-wrap`), stash the raw source on a `data-graphviz-source`
    attribute (mirroring `data-mermaid-source`, which the existing
    copy-as-markdown Turndown rule already knows how to read back — check
    whether that Turndown rule needs a matching addition for the new
    attribute name, in `domHelpers.ts` or wherever the Turndown rules
    live, so copy-as-markdown continues to reconstruct the original fence
    for these blocks too).
  - Render to SVG, insert into the DOM, reuse the SAME click-to-zoom
    lightbox mechanism Mermaid diagrams already use (`wireMermaidLightbox`
    or whatever the current click handler is called — check if it's
    already generic enough to reuse as-is, or needs a small generalization
    to accept any `.mermaid-wrap`-like container rather than being
    hardcoded to that one class name).
  - Verify: a markdown file with a fenced ` ```dot ` block containing valid
    DOT source (e.g. `digraph { a -> b -> c; }`) renders as an SVG diagram,
    clicking it opens the same lightbox Mermaid diagrams use, and
    copy-as-markdown on that block reconstructs the original fence syntax.
  - Size: medium

---

## Phase 2 — D2 integration (optional/stretch)

- [ ] **Task 2 (OPTIONAL — see scope tiering above)** — Add D2
  (`code.language-d2` fenced blocks) rendering.
  - Files: `package.json`, `src/rendering.ts`, possibly a new worker entry
    file depending on how D2.js's webworker requirement integrates with
    Vite (research Vite's `new Worker(new URL(...))` pattern or a
    `?worker` import suffix — whichever the actual D2.js API expects).
  - Same dynamic-import-on-demand reasoning as Graphviz applies here even
    more strongly given the much larger payload.
  - Same wrap/stash-source/render-to-SVG/reuse-lightbox pattern as Task 1.
  - **If this does not integrate cleanly within a reasonable effort, stop
    and document the blocker instead of continuing to fight it.** Report
    exactly what was tried and why it didn't work, so a future session
    with more time (or a human) can pick it up. Shipping Graphviz alone is
    a fully acceptable outcome for this phase.
  - Size: medium-to-large (genuinely uncertain — that uncertainty is why
    this task is optional)

---

## Phase 3 — Verification

- [ ] **Task 3** — Quality gate and code trace.
  - `npm run lint`, `npx tsc --noEmit --strict`, `npm run build` all clean.
  - Confirm the dynamic-import gating actually works: a markdown file with
    NO `.dot`/`.d2` fences should not trigger any network request for the
    new diagram engine's WASM payload (check the Network behavior
    conceptually via code trace — the `import()` call should be inside the
    same conditional that already checks for the presence of those fenced
    blocks, not hoisted to module load time).
  - Confirm existing Mermaid rendering is completely unaffected (read the
    diff — this phase should be purely additive to `rendering.ts`, not a
    refactor of the Mermaid path unless a shared helper was deliberately
    and carefully generalized, in which case confirm Mermaid's own tests/
    manual behavior still passes identically).

---

## Notes

- No backend changes required for this phase.
- Gate before moving to Phase 9: `npm run lint`, `npx tsc --noEmit --strict`,
  `npm run build` all clean, plus `agent-browser` interactive test of at
  least the required Graphviz rendering path, and a regression check that
  Mermaid diagrams still render correctly.
