# Overnight Autonomous Build Plan — Phases 4-10

**Authorization:** User granted full autonomy to plan, self-approve, execute,
test, validate, gate, and commit all six features below without further
check-in, then went offline. This document is the plan record referenced by
that authorization — not a request for approval.

**Self-approved.** Proceeding to execution immediately after this document
is committed.

---

## Sequencing and why

Phases run **strictly sequentially**, not concurrently, because 4, 5, 6, and
7 all touch `server.js` and/or `src/app.ts`. Concurrent agents editing the
same file is the one failure mode proven to cause real damage (established
during Phase 2/3 execution this session) — parallelism is used *within* each
phase (independent files, e.g. a frontend module + its CSS), never *across*
phases that share a file.

| # | Feature | Primary files | Risk |
|---|---|---|---|
| 4 | Cross-root search | `server.js`, `src/searchManager.ts` | Low |
| 5 | Fuzzy quick-open palette | `server.js`, new `src/paletteManager.ts` | Low |
| 6 | Heading outline/TOC | new `src/outlineManager.ts`, `src/rendering.ts` (read) | Low |
| 7 | HTML mini-browser + presentation | `server.js`, `src/app.ts`, `src/fileManager.ts` | Medium |
| 8 | Diagram-as-code (D2, Graphviz) | `src/rendering.ts`, `package.json` | Medium |
| 9 | Ask-your-docs (Mastra + LiteLLM) | new `ai-service/` (isolated), `server.js` (one proxy route) | Highest — new subsystem |
| 10 | Toolbar UX polish (user-requested mid-session) | `public/style.css`, `src/app.ts` | Low — CSS/layout only, runs last so it sees every toolbar button 4-9 added |

Each phase: spec → self-review → execute (workflow, gated waves) → quality
gate (lint/tsc/build) → interactive browser validation (`agent-browser`) →
memory bank update → commit → next phase. A phase that hits a genuine
blocker gets documented in `memory-bank/activeContext.md` under Blockers and
the plan moves to the next phase rather than stalling the whole night on one
item.

---

## Phase 4 — Cross-root search

**Why:** `/api/search` (server.js) is hard-scoped to the single active
`ROOT_DIR`. The entire Phase 1-3 arc exists because the user switches roots
constantly; search should follow that, not fight it.

**Backend:** `GET /api/search-multi?q=...&roots=<comma-separated-abs-paths>`.
Validates each root with the same `fs.statSync` + `isDirectory()` guard
already used in `/api/nearby-dirs`, skips any that fail silently (don't 400
the whole request for one bad root), runs the existing `collectMdFiles` +
substring-match logic per root, tags each result with `root`, merges, caps
total at `MAX_SEARCH_RESULTS` (50, existing constant) across all roots
combined (not per-root, to keep response size bounded).

**Frontend:** `searchManager.ts` gets a toggle — "this project" (current
behavior, default, zero risk of regressing existing single-root search) vs
"pinned + recent roots" (reads `md-reader-dir-pins` + `md-reader-dir-history`
from localStorage — the same keys `DirPickerManager` owns; read-only access
from a second module is fine, this repo already establishes localStorage
keys as the cross-module contract, not a shared object). Results grouped by
root with a small root-path header per group, reusing the
`.dir-suggestion-group` visual language for consistency.

**Explicit non-goals:** no new index/cache layer, no incremental/background
indexing — this is a live synchronous scan per request exactly like the
existing single-root search, just fanned out across N roots. If N is large
this is slower; acceptable for a personal tool with a handful of pinned
roots.

---

## Phase 5 — Fuzzy quick-open (Ctrl+P)

**Why:** The sidebar tree is for browsing; there's no fast path to a known
file by name in a deep tree.

**Backend:** `GET /api/all-files` — flattens the current root's tree into
`{path, name}[]`, reusing `buildTree()`'s existing traversal/skip-list logic
(refactor the recursive walk into a shared helper if that's cleaner than
duplicating it — implementer's call, `buildTree()` and this endpoint have
nearly identical traversal needs).

**Frontend:** new `src/paletteManager.ts`. Fuzzy match: subsequence match
(every query char must appear in order in the candidate) + a score that
rewards consecutive-character runs and early matches (the well-known
fzf-style heuristic — no library needed, ~40 lines). Keyboard shortcut
`Ctrl+P` / `Cmd+P` (check for conflict with browser's native print dialog —
must `preventDefault()`). Visually: reuse the `#root-dir-dropdown` /
`.dir-suggestion` CSS patterns from `dirPicker.ts` rather than inventing new
styles — this codebase now has an established "suggestion dropdown" visual
language across two features; a third should match it.

**Explicit non-goals:** current root only (no cross-root quick-open — that's
what Phase 4's search is for). No fuzzy content search, filenames only.

---

## Phase 6 — Heading outline / TOC

**Why:** Files browsed here are long technical docs (specs, FRDs). No way
to jump within one.

**Frontend only.** After `RenderingEngine` renders a file into its detached
`HTMLElement` (rendering.ts), walk `h1`-`h6` elements, build a nested
outline (a heading's level relative to the previous one determines
nesting — standard outline-from-headings algorithm). New
`src/outlineManager.ts` renders this as a collapsible panel (toolbar toggle
button, consistent with the existing `Show/hide folders` sidebar toggle
pattern already in `app.ts`). Clicking an entry calls `scrollIntoView` on
the corresponding heading element in the live rendered DOM.

**Edge case to handle:** Raw mode has no rendered headings (it's source
text, not DOM) — the outline panel should show a "not available in Raw
mode" state or just hide itself, not error.

---

## Phase 7 — HTML mini-browser + presentation mode

**Why (user's own idea):** Planning docs export as HTML — reveal.js/Marp
decks, D3/Observable notebooks, draw.io/Excalidraw exports. They currently
sit invisible next to the `.md` files this tool already browses.

**Backend:**
- `buildTree()` (server.js) currently hard-filters to
  `entry.name.toLowerCase().endsWith('.md')`. Extend to also collect
  `.html`/`.htm`, tagging each file node with `fileType: 'md' | 'html'`
  (additive field — existing `'md'`-only consumers of tree data must not
  break; default/assume `'md'` where the field is absent for safety during
  rollout, though since client and server ship together here that's a
  belt-and-suspenders concern more than a real compatibility need).
- New route to serve raw HTML **by URL, not inline as `srcdoc`** — an
  iframe's `srcdoc` has no base URL, so relative asset references
  (`<img src="diagram.png">`) inside the HTML file would break. Serving via
  a real path (e.g. `GET /raw-html?path=...`, same `resolveSafe()`
  path-traversal guard as `/api/file`) and pointing the iframe's `src` at
  that URL lets the browser resolve relative refs against it naturally.
  Content-Type `text/html`.

**Frontend:**
- `fileManager.ts` / `app.ts`'s tab model currently assumes every open tab
  is markdown. Add a `fileType` to the tab's data (from the tree node),
  branch rendering: `'md'` → existing pipeline, `'html'` → new
  `htmlViewer.ts` that creates a sandboxed
  `<iframe sandbox="allow-same-origin" src="/raw-html?path=...">`
  (no `allow-scripts` by default — HTML can carry arbitrary JS, and this
  endpoint is intentionally unguarded by the `.md`-only restriction other
  routes have). Add a visible "Enable scripts (trust this file)" toggle
  that re-creates the iframe with `allow-scripts` added — off by default,
  explicit opt-in per file, not persisted across files.
- **Presentation mode:** works on both native markdown (Marp-style: split
  the raw markdown on lines that are exactly `---` — careful, this is also
  YAML frontmatter's delimiter and Markdown's `<hr>` syntax; only treat it
  as a slide boundary when it appears on its own line with blank lines
  around it and the file isn't using it for frontmatter at position 0 — the
  implementer should look at how Marp itself disambiguates this rather than
  guessing) and HTML files (just point the full-screen view at the same
  `/raw-html` iframe, full-viewport, since a reveal.js/Marp-exported HTML
  file already handles its own slide navigation via its embedded JS — this
  case needs `allow-scripts` on by default since the whole point is running
  the embedded deck; treat pre-built HTML decks as a case where the "trust
  this file" bar is implicitly crossed by choosing Present mode, and say so
  in the UI). Reuse the existing full-screen lightbox overlay chrome
  (`#lightbox`, already built for Mermaid zoom) rather than building new
  full-screen scaffolding.

---

## Phase 8 — Diagram-as-code expansion

**Why:** Mermaid is the only diagram-as-code renderer. Planning docs
commonly also use PlantUML, D2, or Graphviz/dot.

**Decision: D2 and Graphviz, explicitly NOT PlantUML.** PlantUML's standard
renderers need either a JVM or a network round-trip to a public PlantUML
server — both wrong for a local, dependency-light, single-user tool reading
potentially sensitive planning docs (a network call would leak diagram
source to a third-party server). D2 (`@terrastruct/d2` or equivalent WASM
build) and Graphviz (`@viz-js/viz`, a WASM port of the real C library) both
run fully client-side with no network dependency, matching this project's
existing constraints exactly.

**Implementation:** `rendering.ts` already dispatches on
`code.language-mermaid` (marked auto-tags fenced code blocks with
`language-<lang>` from the fence's language annotation — confirmed by
reading the current file). Add the same pattern for
`code.language-d2` and `code.language-dot`/`code.language-graphviz`: wrap →
stash source on a `data-*-source` attribute (mirroring
`data-mermaid-source`, which the copy-as-markdown Turndown rule already
knows how to read back) → render to SVG → same click-to-zoom lightbox
Mermaid already uses.

**New deps:** whatever exact packages implement this (implementer picks
current, well-maintained WASM builds) — added to `package.json`
`dependencies`, matching how `mermaid` itself is already a plain dependency
here, not a special case.

---

## Phase 9 — Ask-your-docs (Mastra + LiteLLM)

**Why:** This entire session has been AI-generated specs (FRD/TR/task-lists
that cross-reference each other). A built-in Q&A over the currently-open
root, synthesized from the actual files, turns this from a viewer into a
docs assistant — the most differentiated of the six features. User's own
framing: "someday we might ask about specs or the living code to render
live specs on the fly" — that broader vision is explicitly **out of scope
tonight**; tonight builds the real Q&A MVP *on* Mastra so that future vision
has a foundation, without trying to build the whole thing unattended.

**Architecture decision — isolated service, not inline:** Mastra and its
dependency footprint do not belong in the same `package.json` as a
deliberately dependency-light markdown reader (see `techContext.md`'s
constraints). New `ai-service/` directory, its own `package.json`, run as a
second local process. `server.js` gains exactly one new route,
`POST /api/ask`, that proxies to `ai-service`'s HTTP endpoint — the core
reading tool has zero new dependencies and does not break if `ai-service`
isn't running (the chat panel should degrade to a clear "AI service
unavailable" state, not break the rest of the app).

**Model/inference:** LiteLLM sandbox at `LITELLM_BASE_URL` (key in
project-root `.env`, gitignored, already verified reachable — model roster
includes `titan-embed-text-v2` for embeddings and a cost/capability range
from `claude-3-haiku`/`gemini-2.5-flash-lite`/`amazon-nova-micro` up to
`claude-4.5-sonnet`).

**Retrieval — real embeddings, not keyword stuffing:** on first question
against a root (or on a manual "reindex" action), chunk the root's `.md`
files, embed chunks via `titan-embed-text-v2` through LiteLLM, keep the
resulting vectors in memory (this corpus size — a personal tool's markdown
tree — does not need a vector database; an in-memory cosine-similarity scan
is fast enough and avoids adding infrastructure). Re-embed on root switch
(the existing `resetStateForRootChange()` hook in `app.ts` is the natural
trigger to signal `ai-service` that the corpus changed) or file content
change (out of scope tonight — static per root-switch is an acceptable MVP
limit; note it as a known limitation, not a silent bug).

**Model routing:** default to a cheap/fast model
(`claude-3-haiku`/`gemini-2.5-flash-lite`) for synthesis; this is a Mastra
agent decision point, not a hardcoded rule — implementer's call on exact
routing heuristic (e.g. query length, or always-cheap-first with an
explicit "use a smarter model" toggle in the chat UI, which is simpler to
build correctly tonight than automatic complexity detection).

**Mastra's role:** one Mastra agent, one tool (`readDocFile` — reads a
specific file from the current root, path-guarded the same way
`resolveSafe()` guards everything else touching the filesystem in this
project) plus the retrieval step feeding relevant chunks into context. This
is intentionally the smallest possible real Mastra integration — a single
agent + single tool — not a multi-agent Mastra workflow. That restraint is
what leaves room for the user's stated future vision (a custom harness for
live-spec-from-code rendering) to be built as a *second* Mastra agent later,
rather than this MVP already claiming all the architectural space.

**Frontend:** new chat panel (toggle from the toolbar, consistent with
existing toggle patterns), simple message list + input, calls
`POST /api/ask { question, root }`.

**Security note carried into the TR:** `ai-service`'s LiteLLM key must never
reach the browser — it lives only in `ai-service`'s process environment,
never serialized into any API response the frontend can read.

---

## Phase 10 — Toolbar UX polish (added mid-session, user-requested)

**Why now, not incrementally after each phase:** the user flagged (with a
live screenshot) that the toolbar looks uncleaned — specifically the
Present button (Phase 7) styled as a jarring white/black inverted pill
against an otherwise all-dark UI, and the Outline toggle (Phase 6) sitting
alone in empty space with no visual relationship to anything around it.
The root cause isn't any one button's color — it's that toolbar controls
have been added in feature-landing order, not grouped by what they do, and
Phase 9 is about to add one more (a chat toggle). Fixing this after each
phase would mean redoing the layout every time a new control lands; doing
it once, last, against the final button set is the actual fix.

**Design (agreed with user before implementation):**
- Left-anchored: file path label, unchanged (already truncates correctly).
- Right side: two visually distinct clusters, not a flat row of
  independently-spaced icons.
  - **View cluster:** Visual/Raw toggle + Outline toggle — tight, consistent
    spacing. These all answer "how do I look at/navigate this file."
  - **Divider:** a thin, low-contrast vertical rule between clusters — a
    divider reads as "intentionally separate groups," a bare gap reads as
    "forgot to place this."
  - **Action cluster:** Present, and Phase 9's Chat toggle once it exists.
- **Consistent sizing** across every toolbar control (same height/padding
  rhythm) — mismatched icon-button vs. pill-button sizing undermines
  cleanliness even before color is considered.
- **Present restyled** into the same dark flat button family as every other
  toolbar control, keeping some visual distinction as an action (e.g. an
  accent-colored border, not an inverted-contrast fill).

**Scope:** `public/style.css` (all of it — new classes for the cluster
containers and divider) and `src/app.ts` (restructuring how toolbar
children are appended, from flat sequential appends into the two-cluster
DOM structure the CSS above assumes). No new files, no backend changes.

**Explicit non-goal:** this phase does not touch the sidebar, tabs, or any
panel content — toolbar row only.

### Added scope: Mermaid lightbox off-center/clipping bug (user-flagged,
### pre-existing — not something Phases 4-9 introduced)

User showed two screenshots: a Mermaid diagram opens off-center in the
`#lightbox` zoom overlay (empty space on one side), and after
zooming/panning the diagram clips at the canvas edge with node labels cut
off mid-word.

**Root cause (found by reading the current code, `src/app.ts`'s
`openLightbox()`):**

```javascript
lightboxEl.classList.add('open');   // makes the lightbox visible

panZoomInstance = svgPanZoom(clone, { fit: true, center: true, ... });
                                     // measures the container SYNCHRONOUSLY,
                                     // same tick as the line above
```

`svg-pan-zoom`'s `fit`/`center` options compute their initial transform
from the container's live layout box at construction time. Toggling a CSS
class that changes `display` does not guarantee the browser has completed
layout before the very next synchronous line of JS runs — `svgPanZoom()`
can measure stale (pre-visibility, possibly zero-size) dimensions, producing
a wrong initial fit/center calculation. Every subsequent zoom/pan then
computes relative to that wrong baseline, compounding into the observed
clipping.

**Fix:** defer the `svgPanZoom()` initialization to the next animation
frame (`requestAnimationFrame`), so it measures only after the browser has
laid out and painted the now-visible lightbox:

```javascript
lightboxEl.classList.add('open');
panZoomInstance?.destroy();
panZoomInstance = null;
requestAnimationFrame(() => {
  panZoomInstance = svgPanZoom(clone, { fit: true, center: true, /* ... */ });
});
```

This is a plausible, well-understood root cause (a common "measure right
after a display toggle" class of bug) based on reading the code, but
**verify empirically after implementing** — open a diagram, confirm it's
centered on first open (not just after a manual re-center), then zoom in
and pan to the edges and confirm no clipping, across at least two different
diagrams of different aspect ratios.

**Relevance to Phase 7:** presentation mode (Phase 7) reuses this exact
`#lightbox` chrome — if Phase 7 lands first and its own diagrams show the
same symptom, this fix should resolve both consumers, since they share the
same `openLightbox()`/`panZoomInstance` code path. Confirm both call sites
during Phase 10 verification, not just the original Mermaid-zoom path.

---

## Phase 11 — Motion animations + small discoverability fixes
(user-requested live, while Phase 10 was executing)

Three separate pieces of live feedback, batched into one phase because all
three touch the same files (`src/app.ts`, `public/style.css`) that Phase 10
was still actively rewriting when the user raised them — sequencing this
after Phase 10 avoids the exact same-file concurrent-edit risk this session
has repeatedly guarded against.

### 1. Chat panel needs a visible close affordance

User asked "how do you close it once it opens" after opening the chat
panel — the only ways to close it (re-click the same toolbar icon that
opened it, or Escape) are not discoverable from inside the panel itself.
Add a small "×" close button inside the chat panel's own header, wired to
the same `close()` method the toolbar toggle already calls. Small, isolated
addition — no new state, no new behavior, just a second entry point to
existing functionality.

**Implementation note (checked the real current code,
`src/chatManager.ts`):** `close()` is already a public method (line 96,
`this._panelEl.classList.add('hidden')`) and `init()` (line 36) builds the
panel's DOM by appending `this._messagesEl` then the input form to
`this._panelEl`. Add a small header row as the FIRST child appended in
`init()` (before `_messagesEl`), containing a title/label and a close
button whose click handler is simply `() => this.close()` — no new public
API needed, this reuses the exact method the toolbar toggle already calls.

### 2. Outline toggle icon reads as a generic menu, not "outline"

Current icon is `≡` (three equal-length horizontal lines) — the universal
"hamburger menu" glyph, semantically wrong for "show document outline."
This codebase already has precedent for inline SVG toolbar icons — checked
the real markup, `index.html`'s `#copy-popover-btn` uses:
```html
<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">...</svg>
```
(Feather/Lucide-style icon conventions: 24×24 viewBox, `currentColor`
stroke so it inherits the button's text color and works in any theme,
rounded caps/joins.) Replace `≡` with the exact same convention, three
horizontal lines of *decreasing* width (full → ~2/3 → ~1/3) instead of the
hamburger's three equal-length lines — reads clearly as a heading
hierarchy:
```html
<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <line x1="3" y1="6" x2="21" y2="6"></line>
  <line x1="3" y1="12" x2="15" y2="12"></line>
  <line x1="3" y1="18" x2="9" y2="18"></line>
</svg>
```
**Implementation note (checked the real current code, `src/app.ts:417`):**
the button currently sets this via
`outlineToggleBtn.textContent = '≡';` — an SVG cannot be set through
`.textContent`, this line must become an `.innerHTML` assignment (or
equivalent DOM construction) instead.

### 3. Real animation via Motion (motion.dev), replacing instant flashes

**Real package confirmed:** `motion@12.42.2`, MIT, 682KB unpacked, 2
dependencies (`framer-motion`, `tslib`). This is the vanilla-JS-capable
build (not React-only) — import `{ animate }` from `'motion'` for plain
DOM element animation, no framework needed. Add as a normal top-level
dependency in the CORE app's `package.json` (unlike Phase 8's diagram
engines, this is a general-purpose UI behavior relevant on every page load,
not a rarely-used content-type-specific feature — no lazy-load-on-demand
treatment needed here).

**API verified directly against the real package** (installed `motion@12.42.2`
in a scratch dir and read its actual `.d.ts` files, plus checked the
official docs — do not re-derive this, it is already confirmed):
- `import { animate } from 'motion'` — vanilla DOM build, re-exports
  `framer-motion/dom`. Signature:
  `animate(element: ElementOrSelector, keyframes: DOMKeyframesDefinition, options?: AnimationOptions): AnimationPlaybackControlsWithThen`.
- **Completion detection:** the returned value has a real `.then()`
  (Promise-like — "resolves when the animation finishes", confirmed via
  official docs), so `await animate(el, {...}).then(...)` or
  `animate(el, {...}).then(() => el.classList.add('hidden'))` both work —
  this is the mechanism for the "defer `.hidden` until the animation
  completes" pattern below.
- **`height: "auto"` is NOT a documented/confirmed-supported animatable
  value in this vanilla `animate()` API** (checked the official docs
  directly — only confirmed for HTML/SVG styles, transforms, CSS
  variables, SVG paths, colors, strings, numbers, and JS objects; no
  mention of resolving the CSS keyword `"auto"` for layout properties).
  **Do not attempt `animate(el, { height: "auto" })` and assume it works** —
  use the standard, well-established technique instead: read
  `el.scrollHeight` BEFORE the element is hidden (or immediately after
  un-hiding it at `height: 0` / `overflow: hidden`, before starting the
  animation) to get its natural content height in pixels, then
  `animate(el, { height: [0, measuredPx] })` to expand or
  `animate(el, { height: [measuredPx, 0] })` to collapse. Set
  `height: 'auto'` (or remove the inline height) via the `.then()`
  completion callback on EXPAND ONLY, so the element doesn't end up
  permanently pinned to a stale pixel height if its content later
  changes (e.g. more files added to that folder) — collapse does not need
  this since it ends at `0` either way.

Three animation targets:

- **Folder expand/collapse** (sidebar tree): replace the current instant
  show/hide of a folder's children list with the scrollHeight-measured
  animation technique above. Keep the underlying expand/collapse *state*
  logic (`expandedPaths` in `StateManager`) completely unchanged — this is
  purely a presentational wrapper around the existing toggle, not a
  rewrite of tree logic.
- **Chat panel slide-in** (Phase 9): replace the instant `.hidden` class
  toggle with a slide + fade (`transform: translateX` from off-screen to
  0, paired with opacity) on open, reversed on close. The existing
  `.hidden` class should still end up applied after the close animation
  finishes (for correctness — e.g. so it doesn't intercept clicks while
  invisible), applied via the `.then()` completion callback described
  above rather than instantly.
- **Outline reveal** (Phase 6): same pattern as the chat panel — animate
  the reveal/hide of `#outline-panel` instead of an instant class toggle.

**Explicit non-goals:** do not animate the root-switcher modal, the
palette overlay, or the lightbox — none of those were flagged, and
animating everything indiscriminately is scope creep beyond what was
actually requested. Do not add animation configuration/preferences UI —
one sensible default duration/easing for all three is enough for an MVP of
this request.

**Accessibility note:** wrap animations to respect
`prefers-reduced-motion` (Motion has built-in support for this via its
reduced-motion handling, or a manual `matchMedia('(prefers-reduced-motion: reduce)')`
check gating whether animations run vs. an instant state change) — this
project already has one `@media (prefers-reduced-motion: reduce)` block
(Phase 7's trust-banner/present-btn transitions), extend that same
convention rather than ignoring the preference for new animated UI.

---

## Gate criteria (every phase)

1. `npm run lint` (oxlint) exits 0
2. `npx tsc --noEmit --strict` exits 0
3. `npm run build` succeeds
4. Interactive browser validation via `agent-browser` covering that phase's
   acceptance criteria, screenshotted where visual
5. No regression in any prior phase's browser-tested behavior (spot-check,
   not full re-run of every prior phase every time)
6. `memory-bank/activeContext.md` and `progress.md` updated
7. Committed to git

A phase does not start until the previous phase has passed all seven gate
criteria.
