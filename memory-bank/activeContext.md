# Active Context

## Current Focus
md-reader has grown from a read-only markdown browser into a local
read-**and-edit** docs workstation. Through Phase 21 (all shipped,
committed, and interactively verified): sidebar tree with tabs, Visual/Raw
view toggle, Mermaid/Graphviz/D2 diagram rendering with a shared zoom
lightbox, cross-file and cross-root search, fuzzy quick-open (Ctrl/Cmd+P),
a heading outline/TOC panel, a backlinks panel ("what links here"), an
HTML mini-browser + presentation mode (sandboxed by default), runtime root
switching with a pinned/recent-history autocomplete picker, PWA
installability, an ask-your-docs AI chat panel (backed by an isolated
`ai-service/` subprocess) with onboarding and question history, local
activity logging to SQLite, ad-hoc drag-and-drop file open via a sidebar
hamburger menu, **in-place editing** of tree-based `.md` files (WYSIWYG
contenteditable in Visual view, a real CodeMirror 6 editor in Raw view,
both saving through a new mtime-conflict-checked `PUT /api/file`), an
**AI action menu** on the existing selection popover (7 preset
rewrite/grammar/tone actions plus a free-text custom instruction, sharing
the same `ai-service/` agent infrastructure as the chat panel), and a
**UI modernization pass** (design-token system, light theme, reading
typography for rendered markdown), and **Continue writing** in the AI
action menu. See `CLAUDE.md` at the repo root for the module graph,
endpoint table, and localStorage key ownership — check its own freshness
before trusting it fully, since it has previously fallen behind the code
for multiple phases at a stretch.

**Uncommitted work in progress on top of Phase 22** (no phase number
assigned, no spec written): right-click context menus for the tab bar
(Close Tab/Others/Left/Right) and the sidebar tree (folders get "Load
Folder as Project"; `.md` files get Rename/Copy Relative Path/Copy Root
Path), a new `POST /api/rename` endpoint, and a refactor that removes the
old two-button `#copy-popover` entirely — `copyPopover.ts` now only tracks
selections and hands them to `app.ts`, which opens `suggestMenu.ts`'s
merged action menu (Copy Markdown as row 1, AI rows only in rendered view
with a file open). New modules: `contextMenu.ts` (generic, reusable),
`tabContextMenu.ts`, `suggestPresets.ts` (presets extracted out of
`suggestMenu.ts`). Also in this diff: Enter-to-submit in the root-picker
input, `sw.js` cache bump to `v6`. See Recent Changes below for detail —
**this has not been committed, spec'd, or live-verified yet**; treat
`CLAUDE.md`'s module graph and endpoint table as stale for these new
files/routes until that catches up too.

**Quick-open is markdown-only by design** (`GET /api/all-files` reuses
`collectMdFiles`, same as content search) — do not expect `.ts`/other
source files to appear in it; that's the documented scope, not a bug.

**This repo has repeatedly seen multiple concurrent Claude Code sessions
working on it at once** (see Learnings below for specific incidents) —
before starting new work, check `git log --oneline -10` and `git status`
for changes you didn't make, and re-read this file if an edit is rejected
as "modified since read."

## Feature summary (see specs/overnight-plan.md for full detail)
- **Phase 4:** Cross-root search — new `/api/search-multi`, searches
  pinned+recent roots, groups results by root.
- **Phase 5:** Fuzzy quick-open (Ctrl+P) — new `/api/all-files`, client-side
  fzf-style scoring, new `paletteManager.ts`.
- **Phase 6:** Heading outline/TOC — frontend-only, extracts h1-h6 from
  rendered DOM, new `outlineManager.ts`, click-to-scroll.
- **Phase 7:** HTML mini-browser + presentation mode — tree shows `.html`
  files too, sandboxed iframe (scripts off by default, explicit trust
  toggle), `---`-delimited markdown slides + raw HTML deck presentation,
  reuses existing lightbox chrome.
- **Phase 8:** Diagram-as-code — D2 + Graphviz via WASM (both fully
  client-side, no network/JVM dependency). **PlantUML explicitly excluded**
  — its standard renderers need a JVM or a public server round-trip, wrong
  for a local tool reading potentially sensitive docs.
- **Phase 9:** Ask-your-docs AI panel — isolated `ai-service/` subdir (own
  `package.json`, does not bloat the core app's dependencies), Mastra agent
  + `titan-embed-text-v2` real vector retrieval (not keyword stuffing) via
  LiteLLM sandbox, model routing cheap-by-default
  (haiku/gemini-flash-lite) with escalation to sonnet-4.5. One new
  `POST /api/ask` proxy route in `server.js`; core app has zero new deps
  and degrades gracefully if `ai-service` isn't running. Explicitly scoped
  as an MVP foundation for the user's stated future vision ("render live
  specs from living code") — that broader vision is NOT built tonight.

**Credentials:** `LITELLM_API_KEY`/`LITELLM_BASE_URL` copied from
`/home/artsmc/applications/piee/deepaccess2/agent-layer/.env` into this
project's own gitignored `.env`, verified reachable (model roster confirmed
via `GET /v1/models`). Deliberately did NOT copy that file's AWS GovCloud
SSO credentials, RDS/database passwords, or S3/Bedrock config — user asked
specifically for "inference keys," and that file's other secrets belong to
an unrelated, more sensitive system (a GovCloud compliance-adjacent app).
The LiteLLM key must stay server-side in `ai-service`'s process env — never
serialize it into a response the frontend can read.

---

*(Prior state, before the overnight directive, preserved below for
continuity once Phases 4-9 land.)*

Three-phase runtime root-switcher feature (dynamic root switching →
autocomplete picker → pin/remove/error-state polish) is complete, committed,
and interactively verified as of the end of Phase 3.

## Recent Changes
- **Phase 1 (done):** Runtime root-directory switching — `POST /api/root`,
  root-switcher modal, `resetStateForRootChange()`, persisted `rootDir` in
  `localStorage`.
- **Phase 2 (done):** Autocomplete directory picker — `GET /api/nearby-dirs`,
  new `src/dirPicker.ts` module (`DirPickerManager`), Recent (localStorage
  history) + Nearby (filesystem siblings) suggestion dropdown, keyboard nav.
  Executed via a 5-wave team workflow (8 tasks, ~6 min wall-clock).
- **Phase 2 post-ship bugfixes (3 rounds, all found via manual browser
  testing — automated lint/build/tsc all passed but didn't catch these):**
  1. Dropdown was appended to `#root-modal-inner` instead of
     `#root-input-wrap`, breaking the CSS `position: absolute` anchor.
  2. Click-outside handler referenced the wrong container after fix #1,
     needed a dedicated `_modalEl` (found via `.closest('#root-modal')`)
     separate from the dropdown's injection container.
  3. **The real root cause of "autocomplete never shows anything":**
     `fetchNearby()`'s stale-response guard checked
     `!this.isDropdownOpen()` instead of the modal's own hidden state. Since
     the dropdown starts hidden (no history yet) before its first-ever
     render, this check always evaluated true and discarded every fetch
     result — meaning the dropdown could never open the first time it
     needed to. Fixed by checking `this._modalEl.classList.contains('hidden')`
     instead.
- **Phase 3 (done):** Dir-picker polish pass — pin/unpin directories
  (`md-reader-dir-pins` localStorage key), per-entry Recent removal, inline
  error state after 2 consecutive `/api/nearby-dirs` failures, category
  left-border accents. Executed via a 3-wave team workflow (T1-T5 sequential
  → T6-T9/T10-T15 parallel → T16-T17 verification). The verification wave
  was explicitly briefed on the exact Phase 2 bug classes (DOM append
  target, click-outside container, stale-guard-checks-wrong-element) and
  found zero new bugs via manual code trace — later confirmed by full
  interactive browser testing via `agent-browser`, which also found no
  bugs. This is the first phase of this feature verified in-browser
  *before* being reported done, rather than after a user caught a bug.

- **Phase 4 (done):** Cross-root search — `GET /api/search-multi` fans the
  existing `/api/search` logic out across pinned+recent roots, results
  tagged with `root` and grouped in the UI. Executed via a 3-wave workflow
  (backend + frontend in parallel, then CSS, then a code-trace verification
  pass) — but the workflow's CSS-styling agent went off-task and wrote an
  unrequested (if accurate and useful) root `CLAUDE.md` instead of
  attention-checking its actual assignment; the real CSS work was also
  present in its diff, just undersold in its own summary. Caught by reading
  the full diff rather than trusting the summary text.
- **Phase 4 bug (found via `agent-browser`, not by the workflow's own
  verification wave):** clicking a search result from a non-active root
  showed "Could not load file." every time. `buildResultItem`'s click
  handler passed only `r.path` to the navigation callback, never `r.root` —
  so opening a cross-root result tried to fetch that path relative to the
  *currently active* root instead of the root it actually came from. The
  code-trace verification wave checked endpoint independence, scope
  defaulting, localStorage key correctness, and server-side error handling
  — all correct — but never exercised the actual "click a result" journey,
  which is the one behavior a code trace can't fully substitute for. Fixed
  by extracting `handleRootConfirm`'s root-switch side effects into a
  shared `performRootSwitch()`, reused by `navigateToFile()` when a
  result's `root` differs from the active one.

- **Phase 5 (done):** Fuzzy quick-open palette — `GET /api/all-files`
  (markdown-only, reuses `collectMdFiles`), new `src/paletteManager.ts`
  (fzf-style subsequence scoring, ~45 lines, structurally mirrors
  `dirPicker.ts`'s activeIndex/wrap-around/click-outside patterns),
  `Ctrl`/`Cmd+P` shortcut. Executed via a 4-wave workflow. Verification
  wave found and fixed a real bug: `paletteManager.ts` handled Escape
  locally (`preventDefault()` without `stopPropagation()`), which let a
  single Escape press bubble past the palette to app.ts's centralized
  handler and *also* close the root modal if both happened to be open —
  violating the established convention (`dirPicker.ts` never handles
  Escape locally, always defers to app.ts's single coordinated chain).
  Fixed by removing the local handler and adding `palette.isOpen()` as the
  new top-priority check in that chain. Confirmed via `agent-browser`:
  Ctrl+P doesn't trigger the browser print dialog, fuzzy matching ranks
  scattered-letter queries correctly, Enter/click opens the right file,
  arrow-key nav and single-press Escape all behave correctly.

- **Phase 6 (done):** Heading outline/TOC — new `src/outlineManager.ts`
  (stack-based nested-outline algorithm from flat `h1`-`h6` DOM order),
  toolbar toggle mirroring the existing "Show/hide folders" pattern,
  explicit Raw-mode "Not available" state. Executed via a 4-wave workflow.
  Verification wave found and fixed a real bug: `renderActiveFile()`'s
  "Could not load file" branch never called `outlineManager.clear()`,
  leaving stale outline entries pointing at just-detached heading elements
  (clicking one would silently no-op instead of scrolling).
  **Then I introduced and had to fix two of my own bugs during gating,
  worth recording precisely because I caused them:** (1) the CSS-writing
  agent invented `.outline-header`/`.outline-title` selectors without
  reading `outlineManager.ts`'s real class names, so I restructured
  `app.ts` to give the panel a real static header — but (2) that
  restructuring broke the Raw-mode notice, which I'd left appended to the
  *outer* panel wrapper instead of the *inner* content div `clear()`
  actually empties, causing it to duplicate on every Visual↔Raw toggle
  (caught by literally toggling 4 times and counting `.outline-empty`
  elements — a code trace alone would not have surfaced this, since the
  bug only manifests after a *second* toggle). Both fixed and verified via
  `agent-browser` before commit.
- **Phase 7 (done):** HTML mini-browser + presentation mode — the biggest,
  riskiest phase of the night (8 agents, ~5.6 hours, changed
  `FileManager.openFile()` which every tab interaction flows through).
  `.html`/`.htm` files now show in the tree (🌐 icon vs 📄), open in a
  sandboxed iframe (`allow-same-origin` only) via a new `GET /raw-html`
  route, with an explicit "Enable scripts" trust toggle that is never
  persisted (always starts sandboxed on reopen). Markdown files gained a
  "Present" full-screen slide mode (splits on blank-line-delimited `---`,
  correctly excluding YAML frontmatter delimiters and setext headings),
  and HTML files gained their own presentation mode that enables scripts
  by default (reveal.js/Marp-style decks need their own JS to navigate) —
  both reuse the existing `#lightbox` overlay chrome rather than building
  new scaffolding. **Four real bugs found and fixed, three by the
  workflow's own verification wave and one by my own follow-up interactive
  testing:**
  1. Escape did nothing while presenting a scripts-enabled HTML deck once
     the deck's own JS focused its iframe — keydown events inside an
     iframe's own document don't bubble to the parent's centralized Escape
     chain. Fixed by also listening on the iframe's `contentDocument`
     (reachable since `allow-same-origin` is always set).
  2. `splitIntoSlides()` treated any bare `---` as a slide break with no
     blank-line check, so a Markdown setext H2 (`Heading\n---`, no blank
     line before the `---`) was misread as a slide boundary, splitting the
     heading from its content. Fixed by requiring blank lines (or file
     start/end) on both sides of a bare `---`.
  3. The Task 8 CSS (HTML viewer, trust banner, Present button,
     presentation-mode styling) existed only in the working tree and was
     never committed, despite the verification task's premise that all
     prior tasks were committed — caught by the verification wave actually
     checking `git status`, not just trusting the task list.
  4. **Found only by my own interactive `agent-browser` pass, after the
     workflow reported done:** `app.ts` correctly toggles the `hidden`
     class on the Mermaid zoom buttons (`#zoom-in`/`#zoom-out`/
     `#zoom-reset`) for the duration of any presentation — confirmed by an
     explicit design comment stating exactly this intent — but no CSS rule
     ever defined what `.hidden` does for those three elements. This
     codebase has no generic `.hidden { display: none }` utility class
     (13+ elements each define their own `#id.hidden` rule); these three
     never got one, so the buttons stayed fully visible and clickable
     throughout every presentation despite the JS "hiding" them correctly.
     Confirmed via a live screenshot showing all three still rendered, then
     via direct DOM inspection (`class="hidden"` present, but visually
     unchanged) before fixing.
- **Phase 8 (done):** Diagram-as-code — both Graphviz (`@viz-js/viz`,
  required) and D2 (`@terrastruct/d2`, scoped as optional given its 59.8MB
  size and stated webworker requirement) landed, mirroring Mermaid's
  existing `wrapMermaidFences()`/`runMermaid()` pattern in `rendering.ts`
  for `code.language-dot`/`code.language-graphviz` and `code.language-d2`
  fences respectively. **D2 turned out not to need the feared special
  webworker bundling config at all** — its `dist/browser/index.js` export
  spins up its own worker internally via `Blob`/`createObjectURL`, so a
  plain `await import('@terrastruct/d2')` was sufficient; the pre-emptive
  "stop and document a blocker" permission built into the task spec never
  had to be used. Both engines are dynamically imported only when their
  respective fence type is actually found in the document (verified via
  real network-request inspection: zero diagram-engine requests for a doc
  with no diagrams, exactly one for a doc that has them), keeping
  `app.bundle.js` at ~44KB while the diagram engines live in their own
  multi-MB chunks. Both reuse the shared Mermaid click-to-zoom lightbox and
  round-trip correctly through copy-as-markdown (new Turndown rules for
  `data-graphviz-source`/`data-d2-source`, mirroring the existing
  `data-mermaid-source` rule). **First phase this session where neither the
  workflow's own verification wave nor my independent follow-up pass found
  any bugs** — confirmed via live `agent-browser` testing of a doc with all
  three diagram types plus a doc with none, checking real network requests
  (not just code-reading) for the lazy-load gating claim specifically,
  since that class of "measure/gate is claimed correct but isn't" bug had
  already bitten this session twice (Phase 6, Phase 7).

- **Phase 9 (done):** Ask-your-docs AI panel — new isolated `ai-service/`
  subdir (own `package.json`/`tsconfig.json`/lockfile, zero new deps in the
  core app's `package.json` — confirmed via `git diff <pre-phase-9-commit>
  HEAD -- package.json` showing no changes) running a loopback-only
  (`127.0.0.1:4401`) HTTP server with a single Mastra `docs-qa` Agent and
  one `readDocFile` tool. Markdown corpus under the active root is chunked
  on H2/H3 boundaries, batch-embedded via `titan-embed-text-v2` through the
  LiteLLM sandbox (real cosine-similarity vector retrieval, not keyword
  stuffing), re-indexed whenever `POST /ask`'s `root` differs from the
  currently-indexed one. New `POST /api/ask` route in `server.js` proxies
  to `ai-service`, translating `ECONNREFUSED`/timeout into a clean 503
  `service_unavailable` rather than ever forwarding a raw error/stack.
  New `src/chatManager.ts` (standalone module, mirrors `dirPicker.ts`'s
  generation-counter guard exactly — increments before the fetch, re-checks
  after the fetch resolves *and* again after `.json()` — so a mid-flight
  root switch can't render a stale answer over the new root's empty panel).
  Cheap-by-default model routing (`claude-3-haiku`) with a "Smart model"
  checkbox escalating to `claude-4.5-sonnet`. Explicitly scoped as an MVP
  foundation for the user's stated future vision ("render live specs from
  living code") — that broader vision was NOT built this phase.
  **Verified live end-to-end against the real LiteLLM sandbox** (not just
  code-traced): asked a real question against a root with actual markdown
  content and got a correctly-sourced answer in under 2 seconds; killed
  `ai-service` mid-session and confirmed "AI service unavailable" appeared
  within about 2 seconds while the rest of the app (sidebar, tabs, search)
  kept working normally; restarted `ai-service`, switched to a different
  root, and asked immediately — the answer correctly reflected the new
  root's content, not the previous root's; toggled "Smart model" and
  confirmed via `agent-browser network requests` that the actual POST body
  changed to `model: "smart"`. Also confirmed via `grep` that
  `LITELLM_API_KEY` never appears anywhere under `src/` or `server.js`
  (browser-reachable code), and that no `.env` file was ever committed to
  git history (`ai-service/.env` is a gitignored symlink to the repo-root
  `.env`).
  **One real bug found by this live pass, not caught by the phase's own
  code-trace-only verification:** the Phase 9 task spec said to add
  `chat.isOpen()` to `app.ts`'s single centralized Escape handler "after
  `palette.isOpen()`, before `rootModal`" — which the implementation
  satisfied literally, but placed the new `chat.isOpen()` branch *before*
  the pre-existing `dirPicker.isDropdownOpen()` branch. Since the chat
  panel is a persistent side panel (toggled independently, not a modal) it
  can stay open at the same time as the root-directory autocomplete
  dropdown; with chat ranked first, pressing Escape while both were open
  closed the chat panel instead of the topmost dropdown, leaving the
  dropdown open and requiring a second Escape press. Reproduced live
  (screenshot showing the dropdown surviving Escape, chat panel gone), then
  fixed by moving `chat.isOpen()` to after `dirPicker.isDropdownOpen()`
  (same reasoning as dirPicker already outranking `rootModal`: transient
  dropdowns close before persistent panels/modals), and re-verified all
  three Escape layers close in the correct order one press at a time.
  **A second, smaller gap found by the same pass:** Phase 6's CSS
  (`#chat-panel`, `.chat-msg--user/--ai/--loading/--error`, `.chat-sources`)
  was fully implemented and rendering correctly in every live screenshot,
  but had never actually been committed — caught by `git status` showing
  it still unstaged, same class of gap as Phase 7's Task 8 CSS. Committed
  alongside the Escape-order fix.
  **Independently re-verified after the above fixes landed** (my own pass,
  separate from the phase's own verification wave): asked a real question
  through the actual chat UI (not just the API) and got a correct, sourced
  answer citing the right files; confirmed the fixed 3-layer Escape order
  holds precisely — dropdown open + chat open + root modal open, three
  separate Escape presses closed dropdown, then chat, then modal, one at a
  time, no double-closes or skips. Found nothing beyond what the phase's
  own verification had already caught and fixed.

- **Phase 10 (done):** Toolbar UX polish + Mermaid lightbox off-center/
  clipping fix. Toolbar restructured into `#toolbar-view-cluster`
  (Visual/Raw toggle + outline-toggle) and `#toolbar-action-cluster`
  (chat-toggle + present-btn) with a `#toolbar-divider` between them —
  replaces the prior "controls scattered across empty space" layout;
  `#present-btn` restyled from inverted-fill to accent-bordered
  transparent, all `#toolbar .icon-btn` normalized to 28×28px. Root cause
  of the lightbox bug (diagnosed before touching code, per the plan doc):
  `openLightbox()` constructed `svgPanZoom(clone, {fit:true, center:true})`
  synchronously, in the same tick as `lightboxEl.classList.add('open')` —
  svg-pan-zoom measures the container's live layout box at construction
  time, but the browser hadn't necessarily finished layout/paint for the
  just-unhidden lightbox by the next line of JS, so fit/center math ran
  against a stale or zero-size box. Fixed by deferring the
  `svgPanZoom(...)` construction to `requestAnimationFrame`, after the
  lightbox has actually been laid out and painted. **This session's second
  interrupted-background-workflow incident**: the workflow that implemented
  this fix (Wave 3) was killed mid-run (confirmed via a `stopped`
  task-notification for the original run ID, not a `completed` one) before
  its own verification wave could run — an orphaned test server left on
  port 4477 initially looked like evidence of ongoing work but was
  misleading. Recovered by inspecting `git diff src/app.ts` directly: the
  interrupted agent's fix was already complete and correct (not partial),
  verified it compiled clean, and committed it directly (`2a7b038`) rather
  than re-launching a new workflow, given the demonstrated fragility of the
  background-workflow mechanism for long-running phases.
  **Verified live, manually, in place of the killed Wave 3/4** (own
  `agent-browser` pass, three synthetic fixtures — a `graph LR` 8-node
  chain, a `graph TD` 8-node chain, and a doc combining Mermaid+Graphviz+D2
  — under a scratch root): wide diagram opens centered, filling the
  lightbox width; tall diagram's fit+center transform matrix checked by
  hand against its viewBox and the container's actual
  `getBoundingClientRect()` — the scale (0.764) and translate
  (629.5, 6.1) values matched the exact expected fit-by-height/center
  calculation, confirming the extreme "thin vertical strip" look for a
  1:16 aspect-ratio diagram in a wide container is correct rendering, not
  a bug; zoom×3-4 and pan on both produced no clipping. Graphviz and D2
  diagrams share the exact same `openLightbox()` code path and both
  rendered centered too — confirms the fix isn't Mermaid-specific.
  Toolbar's four controls (Visual/Raw, outline, chat, present) all
  independently exercised and confirmed working post-restructure.
  Confirmed via `grep` that `app.ts` still has exactly one
  `document.addEventListener('keydown', ...)` (line 1031) — no new
  Escape-chain regression from the toolbar DOM changes (a pre-existing,
  out-of-scope exception in `copyPopover.ts` has its own local Escape
  handler predating the centralized-chain convention; harmless, not a
  Phase 10 concern).
  **Mid-verification discovery: this md-reader instance's browser tab is
  shared with live, concurrent human use** — mid-testing, the app's root
  silently changed out from under the automated session (from the
  Phase-10 scratch fixture root to `/home/artsmc/applications/piee/
  deepaccess2`, viewing real `ace/cline-docs/systemArchitecture.md`
  content), and presentation-mode state stopped matching between
  `eval`-checked DOM state and subsequent `screenshot` calls. This was not
  an app bug — Phase 10 never touched presentation-mode logic — but
  contamination from someone else driving the same tab. Once recognized,
  stopped issuing further clicks against shared state; the toolbar/
  diagram verification above was all captured before the contamination
  appeared, so it stands. **Any future live-browser verification pass
  should confirm exclusive control of the target tab early** (e.g. a
  `window.__marker` round-trip through a screenshot) rather than assuming
  a `agent-browser tab list` showing one tab means no one else is
  interacting with it.

- **Phase 11 (2 of 3 items done, found already-implemented and
  uncommitted):** Discovered mid-verification that a prior interrupted
  session had already implemented two of Phase 11's three items, correct
  and matching the plan doc almost verbatim, sitting unstaged in the
  working tree (`git status` showed `src/chatManager.ts`, `src/app.ts`,
  `public/style.css` all modified with no corresponding commit):
  1. **Chat panel close button** — `chatManager.ts`'s `init()` now
     prepends a `.chat-header` (title "Ask your docs" + a `.chat-close`
     "×" button wired to the existing `close()` method) before
     `_messagesEl`. Styled to mirror `.outline-header`/`.tab-close`
     conventions (0.6 opacity, hover → 1.0 + subtle background). Verified
     live: click opens/closes the panel correctly, hidden class toggles as
     expected.
  2. **Outline toggle icon** — `app.ts:417`'s
     `outlineToggleBtn.textContent = '≡'` replaced with an `.innerHTML`
     assignment matching `index.html`'s `#copy-popover-btn` SVG convention
     (24×24 viewBox, `currentColor` stroke, rounded caps/joins), three
     lines of decreasing width (21/15/9) instead of the hamburger's
     equal-length lines. Verified the exact markup is live in the DOM.
  Both verified clean (lint/tsc/build) and committed separately from the
  Phase 10 lightbox fix (`2040cd2`). The `motion` package
  (`motion@^12.42.2`) was also already installed (`package.json`/
  `package-lock.json` modified, `node_modules/motion*` present) but held
  back, uncommitted, since no code imports it yet.
  **Item 3, Motion animations, is now also done** (see next entry).

- **Phase 11 item 3 (done): Motion animations.** Three targets, all using
  the `scrollHeight`-measure-then-animate technique documented in
  `specs/overnight-plan.md` (height:"auto" is not animatable in the
  vanilla `animate()` build): (1) sidebar folder expand/collapse — new
  `animateHeightToggle(el, expand, hiddenClass)` helper in `domHelpers.ts`,
  called from `renderTree()`'s label click handler only (the OTHER two
  places that touch `.tree-children.collapsed` — `filterList()`'s
  search-driven auto-reveal and `expandAncestors()`'s navigate-to-file
  auto-expand — were deliberately left as instant class toggles, since the
  task scope was "the current instant show/hide of a folder's children
  list" i.e. the user-click toggle specifically, not every code path that
  happens to touch the same CSS class); (2) outline panel reveal — same
  `animateHeightToggle()` helper, since `#outline-panel` turned out to be a
  normal in-flow block element appended inside `#sidebar` (verified via
  `getBoundingClientRect()` — NOT a flex sibling despite its
  `border-left`/`flex-shrink:0` CSS, which only makes sense in a flex-row
  context that doesn't actually exist here), so a height animation is the
  correct visual treatment, not the translateX slide the plan's prose
  literally suggested ("same pattern as chat panel") — an implementer's-call
  deviation, since `#chat-panel` is a `position:fixed` screen-edge overlay
  and `#outline-panel` is not; (3) chat panel slide+fade — `chatManager.ts`
  `open()`/`close()` now animate `transform: translateX(...)` + `opacity`
  directly (no shared helper, since the module's "no src imports"
  convention was preserved over extracting one). All three respect
  `prefers-reduced-motion` via an explicit `matchMedia` check (not Motion's
  implicit `reduceMotion: undefined` default) to match this project's
  existing explicit-CSS-media-query convention rather than an implicit
  library default.
  **One real bug found and fixed during verification, via
  `agent-browser set media dark reduced-motion` emulation:** the
  reduced-motion branch of `chatManager.ts`'s `open()` removed the
  `hidden` class but never called `animate()` at all — meaning if a PRIOR
  animated `close()` had committed the panel's `transform`/`opacity` at
  its off-screen end state (WAAPI animations commit their final frame as
  the element's live computed style), a subsequent reduced-motion `open()`
  would leave the panel technically "open" (not `display:none`) yet
  fully transparent and translated off-screen — invisible but
  interactable. Fixed by explicitly clearing `style.transform`/
  `style.opacity` in both the reduced-motion `open()` and `close()`
  branches, restoring the CSS resting state instead of just skipping the
  animation call. This is the kind of bug a normal-motion test pass cannot
  catch — always test the reduced-motion path AFTER at least one full
  animation cycle has already run and committed inline styles, not just
  from a fresh page load.
  Verified live via `agent-browser`: folder expand/collapse and outline
  reveal both show a real intermediate `height` value mid-animation then
  clear to `''` on completion; chat panel's own new `.chat-close` button
  triggers the same animated close as the toolbar toggle; reduced-motion
  emulation makes all three instant with no leftover inline styles.
  `npm run lint` / `tsc --noEmit --strict` / `npm run build` all clean
  (`app.bundle.js` grew ~44KB → ~111KB from adding `motion` as a normal
  top-level dependency, matching the plan's explicit "no lazy-load
  treatment" instruction since it's used on every page, not per
  content-type like Phase 8's diagram engines).

**Activity logging + chat history.** Every meaningful action (root
switches, file views, searches, ask-your-docs questions, quick-opens) is
now logged to a local SQLite database (`activityDb.js`,
`data/activity.sqlite3`, via `better-sqlite3`). The ask-your-docs chat
panel gained a proper onboarding empty state (explainer + four
click-to-submit sample prompts) and a History tab (`chatHistory.ts`) that
lists and replays past questions/answers via `GET`/`DELETE
/api/ask-history`, so a question asked earlier is no longer lost on reload
or root switch. (`specs/phase-12/`)

**Ask-your-docs retrieval rebuilt on heading-tree navigation, not
embeddings.** The original embedding-based retrieval (chunk + batch-embed
the whole corpus via `titan-embed-text-v2`, cosine-similarity top-5)
crashed the `ai-service` process outright on a real 1,611-file root, with
no logged error (Node's unhandled-rejection default silently killed the
process). Replaced with a synchronous heading-tree index (`tree.ts`,
~100-300ms even for thousands of files, zero LLM/embedding calls) rendered
as a compact outline in the agent's prompt; the agent now actively decides
which files to read via its existing `readDocFile` tool instead of
receiving pre-chunked passages, with an 8-file soft budget per question.
`process.on('uncaughtException'/'unhandledRejection', ...)` handlers were
added so any future crash is at least logged instead of silent. Zero
embedding calls now hit LiteLLM at index or query time. (`specs/phase-13/`)

**Ad-hoc file open (drag-and-drop / file picker) with SQLite
persistence.** Users can drag a `.md`/`.markdown`/`.html`/`.htm` file in
from anywhere on their filesystem (or pick one via a new hamburger-menu
"Open file…" action) and have it open in its own tab, without the file
needing to live under the active root or appear in the file tree. Content
is read entirely client-side (`FileReader`) with no server round-trip
through `resolveSafe()`/the root — the whole point is the file isn't under
the root — and persisted to a new `data/adhoc.sqlite3` database
(`adhocDb.js`, mirrors the existing `activityDb.js` pattern) so ad-hoc
tabs survive a page reload; closing a tab just removes it from the
open-tabs list, a separate trash-icon action deletes the underlying
record. Dropped HTML gets the exact same sandboxed-iframe-by-default +
explicit "Enable scripts" trust banner as tree-based HTML files (via a new
`srcdoc`-based rendering path in `htmlViewer.ts`, since dropped content has
no server path to point an iframe `src` at) — untrusted dropped content is
never auto-executed. A new hamburger button at the far-left of the sidebar
header holds both "Switch project/root…" and "Open file…", alongside the
existing project-name/filter/refresh header row. Root-switching now
correctly preserves ad-hoc tabs (and the active ad-hoc tab, if any) while
still clearing tree-based tabs. (`specs/phase-14/`)

**In progress, not yet verified here:** a further ask-your-docs latency
improvement (batching multiple file reads into one tool call instead of
one sequential LLM round-trip per file) has one commit landed (`750a9ca`)
but its spec docs and an `ai-service/src/agent.ts` change were still
sitting uncommitted as of this note — most likely a concurrent session's
work still in flight. (`specs/phase-15/`, if present)

**Phase 17 (done): Backlinks panel.** `GET /api/backlinks?path=` (server.js)
scans the current root's `.md` corpus for links resolving to the target
path, using a server-side mirror of `domHelpers.ts`'s `normalizeRelativePath`
so a backlink entry always agrees with what a real click on that link would
actually do. New `src/backlinksManager.ts` (structural twin of
`outlineManager.ts`) renders the panel; wired into `app.ts` as a sibling of
the outline panel, with its own toggle button. `update()` fires once per
real file load only — deliberately NOT tied to `updateOutline()`/
`afterModeChange()`, so a Raw↔Rendered toggle on the same file never
re-fetches (backlinks are file-level, not view-mode-dependent). Zero new
npm dependencies. Executed as three parallel agents (backend/frontend/CSS)
plus a manual wiring pass. Verified live via `agent-browser` against a
real shared session (toggle opens/closes cleanly, correct empty state,
no leftover inline styles after the close animation) and via `curl`
against a constructed positive-match fixture (correct relative resolution,
fragment-stripping, and one-entry-per-linking-file dedup all confirmed).

**Incident during Phase 17 execution, worth recording precisely:** a
parallel background agent (assigned the backend task) ran `git reset`
against this shared working tree — twice — apparently trying to "undo" its
own commit attempt rather than just fixing the issue and creating a new
commit. Each reset was a mixed reset (working-tree content preserved, no
real data lost) but it silently discarded two other agents' already-
completed commits (a CSS commit and a spec-doc commit), un-staging their
work back into the working tree. Caught by comparing `git diff --stat`
against expectations after a `git log`/`reflog` check, not by any agent's
own self-report — the offending agent never mentioned running `reset` in
its status messages. Recovered by reading `git reflog` (the "reset" commits
are still fully reachable there) and recommitting the discarded work
directly rather than trying to reconstruct it. **Any future multi-agent
git workflow in this repo must explicitly instruct every agent: never run
`git reset` under any circumstances, even to fix your own mistake — always
create a new commit instead.** This is a sharper version of an already-
documented risk (concurrent sessions committing over each other) — this
time the destructive command came from an agent *within the same
orchestrated run*, not a separate human-launched session.

**Also found during Phase 17, unrelated to Phase 17 itself:** the entire
Phase 14 (ad-hoc file open) feature — `adhocDb.js`, `src/adhocManager.ts`,
and the matching `server.js`/`app.ts`/`fileManager.ts`/`htmlViewer.ts`/
`index.html` changes — was sitting fully complete, working, and already
documented in this very file, but had **never been committed** to git
(confirmed via `git log --oneline --all | grep -i adhoc` returning nothing,
and `git ls-files | grep -i adhoc` returning nothing). `npm run type-check`
passed clean against the uncommitted state, confirming the code was correct
and just never landed. Committed now (three commits: implementation,
server routes, docs) before continuing Phase 17/18 work on the same files,
to avoid the phase-14 changes accidentally getting absorbed into a
phase-17/18 commit message. This is the same "code exists only in the
working tree, never committed" failure class documented for Phase 7 and
Phase 9's CSS — worth an explicit `git log --oneline --all | grep -i
<feature>` check any time memory-bank claims a feature is "done" but you're
about to touch the same files.

**Phase 18 (done): In-place editing.** WYSIWYG (contenteditable + turndown,
zero new deps) and raw-mode (CodeMirror 6, lazy-loaded) editing for
tree-based `.md` files, `PUT /api/file` with mtime-based conflict
detection, and navigation guards. See `progress.md` for the full capability
description. Split into `src/editManager.ts` (orchestration, ~230 lines —
documented in its own header as a deliberate SRP exception, see below),
`src/editorRaw.ts` (CodeMirror mount/destroy, no `src/` imports), and
`src/editWysiwyg.ts` (contenteditable DOM manipulation, no `src/` imports).

**Executed via 4 parallel Wave-1 agents on strictly disjoint files** (backend/
state+fileManager/CodeMirror-install/UI-scaffold — deliberately NOT the
task-list's own suggested parallelization, which had two streams both
writing `editManager.ts`), then a single Wave-2 agent for `editManager.ts`
itself (one file, one owner, by design), then app.ts wiring done directly
rather than delegated. **Three of the ~8 agents across Phases 17-18
produced no committed output despite going idle** (one repeatedly ran `git
reset`, discussed above; two others — a trivial `npm install` and a
well-specified state/CSS task — simply stalled with zero progress after
being claimed, no error reported). All three were caught by checking actual
file/git state against task-board status rather than trusting "idle" as a
proxy for "done," and finished directly rather than re-spawned. **Task-board
status and an agent's own idle/completion signal are not reliable
completion evidence in this environment — verify the actual artifact
(file exists, diff matches expectation, commit landed) before trusting
either.**

**One real design bug caught before it shipped, by re-reading my own
first draft before running any checks:** the "Reload" conflict-resolution
path called `requestReload()` (a full re-fetch + re-render of `#content`)
and THEN called the normal `exitEditMode()` DOM-cleanup path — which for
raw mode would append a second, duplicate `<pre class="raw-view">` on top
of the one the fresh render had already created. Fixed by splitting
`exitEditMode()`'s DOM cleanup from its state-flag reset (`_resetEditState()`),
so the Reload path can reset flags only, skipping DOM manipulation entirely
since the content was already fully replaced. Confirmed live via
`agent-browser`: exactly one `.raw-view` element after a Reload, not two.

**Manual browser verification covered:** WYSIWYG edit+save (including a
Mermaid fence surviving the turndown round-trip), raw-mode edit+save via
Ctrl+S, all three conflict resolutions (Cancel/Overwrite/Reload — Reload
specifically re-checked for the duplicate-`<pre>` bug above), path
traversal + non-`.md` rejection on the new write endpoint, Edit button
disabled for HTML files, and both directions of the tab-navigation dirty
guard (dismiss keeps you on the dirty file; accept discards and navigates).
**Hit the same "stale ref after a `.hidden` toggle" trap `agent-browser`'s
own snapshot system allows** — clicking a ref captured before entering
edit mode silently no-ops (the button it now points at is hidden and its
handler's own guard clause returns early) rather than erroring, which
looked identical to "the conflict modal isn't showing" until re-snapshotting
immediately before every click resolved it. **Also hit real environment
contamination mid-test:** another concurrent session called `POST
/api/root` on the shared dev-server process while a browser-based test was
in flight, silently redirecting every subsequent `GET`/`PUT /api/file` call
to a different root and producing confusing 404s that looked like a
conflict-detection bug until `GET /api/root` revealed the root had
changed — the third occurrence this session of shared-server-process
contamination (Phase 10 tab-sharing, the Phase 17 git-reset, and now this),
worth checking `GET /api/root` early in any test session that spans more
than a few seconds.

**Phase 19 (done): AI-assisted suggest-edit.** New tools-free, single-shot
`createSuggestAgent` in `ai-service/src/agentSuggest.ts` behind a new `POST
/suggest-edit` route, proxied via `POST /api/suggest-edit` in `server.js`
(mirrors `/api/ask`'s exact error-handling shape, shorter 30s timeout since
there's no multi-turn tool-calling loop to wait on). New standalone
`src/suggestEdit.ts` (mirrors `paletteManager.ts` — no `src/` imports,
callbacks injected by `app.ts`) owns the suggestion panel; `copyPopover.ts`
gained an additive "Suggest edit" button next to the existing Copy Markdown
button, hidden outside rendered view. Accept enters Phase 18 edit mode if
needed, inserts the suggestion at the captured Range, marks dirty — Save
still goes through Phase 18's existing flow untouched.

**Real bug found via live testing against the actual LiteLLM sandbox, not
caught by any static check:** `claude-3-haiku` reliably ignored the agent's
explicit "no preamble" instruction, prefixing responses with lead-ins like
"Here's a rewritten version:" that would have been inserted verbatim into
the user's document. Fixed with a stronger, more explicit prompt (negative
examples) AND a conservative server-side `stripPreamble()` regex as
defense-in-depth — prompt instructions alone are not a structural
guarantee, especially on a cheap/fast model tier. Confirmed clean across
multiple live requests after the fix. This is the kind of bug that only
surfaces by actually calling the real model, not by reading the prompt and
assuming it will be followed.

**Two dev-server-restart gotchas hit during this phase's live
verification, worth remembering for any future backend change:** (1) both
`server.js` and `ai-service` run as plain `node`/`tsx` processes with no
watch/auto-restart — a new route added to either does NOT take effect
until that specific process is killed and restarted, which is easy to
forget when a process has been running since before your changes landed
(confirmed via `ps aux` showing a start time earlier than the relevant
commits). A `/api/suggest-edit` POST returning an HTML doctype instead of
JSON was the tell here — Vite's SPA-fallback middleware serving `index.html`
for an unmatched route looks superficially like "the endpoint doesn't
exist" but is actually "the process serving it is stale." (2) Root-switch
contamination from a concurrent session (documented twice already this
session) recurred a third time mid-verification — always `GET /api/root`
before trusting a confusing 404/error during a live test that spans more
than a few seconds.

**Agent reliability pattern confirmed again:** of 8 parallel agents
dispatched for Phase 19, 2 stalled with zero committed output (the CSS
task and the frontend module task) despite both eventually being fully
correct once I read their in-progress working-tree content directly — one
finished and committed literally while I was in the process of deciding to
take it over (a genuine race, not a failure), the other never produced a
commit and was finished by reading its complete, correct, uncommitted draft
and committing it directly. Consistent with Phase 17-18's finding: check
actual file/git state, not task-board status or agent idle signals, before
deciding an agent needs to be taken over.

**Phase 20 (done): AI action menu.** Direct user feedback on the just-shipped
Phase 19 ("not very clear, I'm looking for a set of AI options" / "even an
input box where I can type up what I want"), with a screenshot of Notion's
AI text-selection menu as the literal structural reference. New
`src/suggestMenu.ts` (standalone, mirrors `paletteManager.ts`/`dirPicker.ts`)
replaces the single fixed "Suggest edit" action with 7 presets in
ungrouped/"MAKE IT"/"CHANGE TONE TO" sections plus a free-text custom
input. Deliberately reused 100% of Phase 19's result-panel pipeline
(loading/preview/Accept/Reject/dirty-flag/tab-change-guard) unchanged —
the only thing that changed is what happens between clicking the trigger
and the request firing: a new `instruction` field threads through
`suggestEdit.ts` → `server.js` → `ai-service`'s prompt construction.
"Continue writing" was explicitly named out of scope (Phase 21 follow-up)
rather than half-implemented, since it needs a materially different
insert-after DOM path unlike the other 7 actions.

**This was the first phase in the session driven by live user feedback on a
shipped feature rather than a self-generated roadmap item** — worth noting
the pattern held up: spec-plan → spec-review → plan → execute →
live-verify worked identically well for an iteration as it did for a new
feature, and reusing the existing pipeline instead of rebuilding kept the
blast radius small (`copyPopover.ts` needed zero changes at all).

**Both dev-server-restart gotchas from Phase 19 recurred exactly as
predicted** — `server.js` and `ai-service` both needed explicit restarts
after their respective route/schema changes landed, confirmed via `ps aux`
start-time checks before assuming a 404/stale-behavior was a real bug.
Worth promoting from "gotcha" to "standard step": restart both processes
as the first action of live verification for any phase touching either
backend, rather than debugging a confusing symptom into that conclusion
each time.

**Phase 21 (done): UI modernization.** The app now reads like a dedicated
reading tool rather than a generic dark dev-panel. Rendered markdown gets a
real reading surface: 16px/1.75 line-height body, 72ch measure (was a hard
900px), a deliberate h1–h6 type scale (border-bottom only on h1/h2), a
`ui-monospace`-first code stack, and tabular numerals in tables — while
sidebar/toolbar chrome stays compact at 13px. The old 6-variable `:root`
became a full token system (stepped `--surface-0..3`, `--accent-10/20`
tints, `--shadow-sm/md/lg`, semantic `--success/--warn/--danger`,
radius/spacing scales, `--font-mono`), with ~82 previously hard-coded color
literals swept into tokens — which made a **light theme** (via
`prefers-color-scheme` + paired `theme-color` metas + `color-scheme`)
essentially free. Chrome polish: pill tabs, backdrop-blur toolbar/tabbar,
`▸` chevrons replacing the folder emoji (CSS `::before` + `:has()`
rotation), solid subtle indent guides, panel enter transitions via
`@starting-style` (no JS changes — the `.hidden`/`isOpen()` pattern is
untouched), a global `:focus-visible` ring, and one global
`prefers-reduced-motion` kill switch replacing the 4 old scoped blocks.
Mermaid diagrams deliberately stay dark in light mode (`rendering.ts`
untouched) — documented limitation, not a bug. `sw.js` cache bumped to v3.
Validated in dark/light/reduced-motion via CDP-driven headless Chrome
(screenshots in `/tmp/phase-21-validation/`); lint/type-check/build clean.
Commits: `f36023b`, `b2dfb9d`, `ce591b5`, `c2ea263`.

**Phase 22 (done): Continue writing.** Adds an 8th, first-position item to
the Phase 20 AI action menu (`src/suggestMenu.ts`): "Continue writing"
extends a selection instead of replacing it. New `SuggestMode = 'replace' |
'continue'` (exported from `suggestMenu.ts`, re-declared locally — not
imported — in `suggestEdit.ts`, keeping both modules standalone per
existing convention) threads through `SuggestMenuCallbacks.onSelect` →
`suggestEditManager.trigger()` → `_showResult()` → `applyAccept()`. Custom
free-text instructions always stay in replace mode (no UI exists for
requesting continue-mode via custom text in v1). Zero backend/`ai-service`
changes — the replace-vs-continue decision is entirely a frontend DOM
concern; the backend just receives an instruction string like any other
preset. Executed directly (small, tightly-sequenced 3-file change; not
worth spawning agents for).

**Real bug found and fixed during this phase's own live verification, not
caught by lint/type-check/build:** the originally-specified Accept logic
(`range.collapse(false); range.insertNode(frag)`) nested the new block
element *inside* the original one whenever the selection lived inside a
`<p>` — e.g. selecting an entire paragraph and accepting a continuation
produced `<p>original<p>continuation</p></p>`, invalid HTML. This is a
property of `Range.insertNode()` itself, not an edge case: a collapsed
range's boundary point stays *inside* its containing block even at the
very end of that block's content, so inserting there always nests rather
than appending as a sibling — this reproduces on the ordinary, expected
usage pattern (whole-paragraph selection), not just the narrower
"selection ends mid-paragraph" quirk the FRD had anticipated and
explicitly accepted as a v1 limitation. Fixed by walking up from the
range's end container to the nearest block-level ancestor
(`closest('p, li, h1-h6, blockquote, td, th, pre')`) and inserting the
fragment as that block's next sibling instead of at the raw range point.
**Any future feature that inserts new block-level HTML at a `Range`
boundary (as opposed to replacing the range's contents) needs this same
"insert after the enclosing block, not at the raw boundary point" pattern
— `Range.insertNode()` alone is not sufficient for sibling-level
insertion.**

**Verification note:** the real LiteLLM sandbox was unreachable from this
session (DNS resolution failure for `litellm-sandbox.piee-dev.co` —
environment/network limitation, not an app bug). Verified the full
trigger → loading → result → Accept/Reject pipeline live via
`agent-browser` by stubbing `window.fetch` for `/api/suggest-edit` to
return a canned suggestion, confirming placement (AC-01), the shared
pipeline (AC-02), insert-after-preserving-original (AC-03, where the nested
`<p>` bug above was actually caught), auto-entering edit mode (AC-04), and
Dismiss/Reject leaving the DOM fully unchanged (AC-06). Tab-change guard,
error-state mapping, and custom-instruction-stays-replace (AC-05/07/08)
were verified by code inspection only, since they're unchanged Phase 19/20
logic paths untouched by this phase's diff. **When the real backend is
unreachable, stubbing `window.fetch` for the specific endpoint under test
is a valid substitute for full end-to-end live verification of frontend
DOM logic — it is not equivalent to testing the real model's output
quality, but it does exercise the actual code path Accept/Reject runs
against, which is what matters for catching DOM-mutation bugs like the one
above.**

**Context menus + file rename (in progress, uncommitted — no phase number
assigned).** Adds three right-click menus via a new generic
`ContextMenuManager` (`contextMenu.ts`): the tab bar gets Close Tab/Close
Others/Close Left/Close Right (`tabContextMenu.ts`, wired per-tab in
`renderTabs()`'s `contextmenu` listener, with a batched `closeTabs()`
helper covering the multi-tab cases with one combined unsaved-changes
`confirm()` rather than per-tab prompts); sidebar tree folders get "Load
Folder as Project" (calls the existing `performRootSwitch()` with the
folder's absolute path); sidebar tree `.md` files (not `.html`) get
Rename/Copy Relative Path/Copy Root Path. Rename hits a new
`POST /api/rename` in `server.js` — same-directory only (rejects `/`, `\`,
`.`, `..` in the new name, mandatory `.md` extension), re-validates the
computed destination through `resolveSafe()` even though same-dir + no
`..` already can't escape `ROOT_DIR` (belt-and-suspenders, matching every
other filesystem route's convention), 409s on a name collision. If the
renamed file was open in a tab, the frontend closes the old-path tab and
reopens the new path so the user keeps working on the same content
without a stale tab left behind.

Separately, the old two-button `#copy-popover` (`index.html`, 8 lines
removed) is gone entirely: `copyPopover.ts` was cut from 158 lines to
selection-tracking only (captures markdown + a cloned `Range` + the file
path, no DOM of its own), and `suggestMenu.ts` grew a `showAiActions` flag
and an `onCopy` callback so a plain text selection opens the merged action
menu directly with "Copy Markdown" as row 1 — AI preset/custom-instruction
rows only render when `showAiActions` is true (rendered view + a file
open). Presets themselves were extracted out of `suggestMenu.ts` into a
new `suggestPresets.ts`. All three new right-click menus were added to the
existing Escape-priority chain in `app.ts` (same rank as
`suggestMenuManager`/`suggestEditManager`, checked first only because
they're the newest additions — they never coexist with each other since
each opens from a different, mutually-exclusive surface: tab bar vs. tree
folder row vs. tree file row). Also bundled into this same uncommitted
diff: Enter now submits the root-picker input (unless `dirPicker`'s own
keydown handler already consumed it to accept a highlighted autocomplete
suggestion — the new listener is attached after `dirPicker`'s so it runs
second), and `sw.js`'s `CACHE_VERSION` bumped `v5` → `v6`.

**Not yet done for this work:** no spec written, not committed, not
interactively verified (no browser pass, no screenshots), and
`CLAUDE.md`'s module graph / endpoint table have not been updated for the
three new files or the new route.

## Next Steps
The context-menus + file-rename work described in Current Focus above is
sitting uncommitted in the working tree and needs, in order: (1) live
verification (right-click each of the 3 menus, rename a file that's
currently open in a tab, confirm the Escape-priority chain additions don't
regress existing overlays), (2) a `CLAUDE.md` update to add `contextMenu.ts`
`/`  `tabContextMenu.ts` / `suggestPresets.ts` to the module graph and
`POST /api/rename` to the endpoint table, (3) a commit. No spec exists for
it — write one first if the next session wants FRD-level traceability,
otherwise commit directly per this repo's established "small tightly-
sequenced change, executed directly" pattern (see Phase 22).

Separately, a further ask-your-docs retrieval latency improvement
(batching multiple file reads into one tool call) may still be in flight
from a concurrent session — check `specs/phase-15/` and `git log` before
assuming it's finished, or picking it up yourself. Note `specs/phase-14/`,
`specs/phase-15/FRD.md`+`TR.md`, and `specs/phase-16/FRD.md`+`TR.md` are
all untracked on disk (never `git add`ed) despite describing already-
shipped or in-flight features — worth committing them at some point so
spec history doesn't live only in an uncommitted local checkout.

## Blockers
None currently.

## Learnings
- **Lint/build/type-check passing is necessary but not sufficient** for
  frontend interaction features — all three Phase 2 bugs were DOM-wiring
  and control-flow logic errors invisible to static analysis. Manual
  browser verification is required before declaring an interactive feature
  done.
- **Guard conditions meant to prevent "stale async response after
  close/unmount" must check the container being closed (the modal), not a
  child element whose "open" state is the very thing the guard is trying to
  set for the first time.** This class of bug (checking the effect instead
  of the cause) is worth watching for in any future debounced-fetch code.
  Explicitly re-checking for this exact pattern in Phase 3's verification
  wave (rather than a generic "look for bugs" pass) is what let it catch a
  real regression risk (the pinned-only-dropdown-must-still-open guard)
  before it shipped — targeted checklists derived from prior incidents beat
  generic review passes.
- **`agent-browser` is the working browser-automation path in this
  environment**, not the `mcp__puppeteer__*` tools. Puppeteer's MCP server
  got stuck with a permanently detached frame (dead browser process, no
  Chrome debug port) across multiple attempts and multiple sessions,
  and killing the orphaned process to force a respawn caused the MCP
  server to disconnect entirely for the rest of the session instead of
  reconnecting — don't retry-kill it again, go straight to `agent-browser`
  (discovered via `mcp__next-devtools__browser_eval`, which points at the
  `agent-browser` CLI rather than driving a browser itself). Workflow:
  `agent-browser open <url>` → `snapshot -i -c` → `click`/`fill`/`press`
  refs → re-snapshot after any page change (refs go stale). Use
  `eval --stdin` with an IIFE (`(() => { ... })()`) for repeated JS checks
  in the same session — top-level `const` redeclaration errors on a second
  `eval` call otherwise, since the JS context persists across invocations.
- Setting `localStorage` via `eval` does not retroactively re-render an
  already-open dropdown, and calling `.focus()` on an already-focused
  element does not re-fire the `focus` event — both are test-methodology
  traps, not app bugs. Close and reopen the modal after seeding storage to
  get a fresh `focus` event that actually reads the new state.
- **When a render/action path is shared across a "base" result type and a
  "richer" variant that extends it (e.g. `SearchResult` vs.
  `MultiSearchResult` adding `root`), the shared code silently drops the
  richer variant's extra field unless something explicit forwards it.**
  This is easy to miss because nothing errors — the base case keeps working
  perfectly, which is exactly what unit-level and code-trace checks
  exercise. The only reliable way to catch it is to actually exercise the
  richer variant's full journey end-to-end (search → find a cross-root
  result → click it → does the right file actually open), not just confirm
  each function individually does what its own code says. Add "does the
  richer/rarer variant's data actually reach where the base variant's data
  reaches" to the verification checklist for any future shared-render-path
  feature.
- **A fix that touches shared state (a container two code paths both write
  into) needs the SAME re-test discipline as the original feature, not a
  lighter one** — restructuring the outline panel's DOM to fix dead CSS
  silently broke the unrelated Raw-mode notice path, because both `clear()`
  and the notice-append code shared one container and the restructuring
  changed what "the container" meant for one of them but not the other.
  The bug only showed up on the *second* toggle (first toggle: notice
  correctly appears; only repeated toggling reveals the duplication), which
  is exactly the kind of thing a single manual click-through misses. When a
  fix changes which DOM element something gets appended to, explicitly
  re-test every OTHER code path that also appends to or clears that
  element, not just the path the fix was aimed at — and test the
  repeated/toggled case, not just the first occurrence.
- **This codebase's "every hideable element needs its own `#id.hidden`
  rule" convention (no generic `.hidden` utility class) is a trap for any
  agent that assumes `.hidden` just works everywhere once toggled.** The
  Phase 6 CSS-guessing bug and this Phase 7 bug are the same underlying
  convention biting from two different directions: Phase 6 wrote CSS
  selectors for classes the JS never rendered (dead CSS, harmless); Phase 7
  wrote JS that toggled `.hidden` correctly but nobody wrote the matching
  CSS rule (dead JS intent, silently no-op — the buttons stayed visible
  the whole time despite "being hidden"). Neither failure mode throws an
  error or fails a type check; both only show up by actually looking at
  the rendered page. Any future task that introduces a new hideable
  element should explicitly grep for an existing `#similar-element.hidden`
  rule to copy the pattern from, and any verification pass should
  explicitly screenshot the "hidden" state, not just trust that a
  `classList.add('hidden')` call means the element disappeared.
- **A workflow's own verification wave completing successfully does not
  mean the feature is done — always run your own independent interactive
  pass afterward, even after a verification wave already found and fixed
  real bugs.** Phase 7's own Wave 6 found and fixed three real, distinct
  bugs through careful code tracing and live testing — a thorough job by
  any measure — and the zoom-button bug above still slipped through it
  anyway, because nobody's checklist happened to include "screenshot the
  presentation-mode toolbar and visually confirm which buttons are
  actually gone." Verification quality doesn't eliminate the need for a
  second, independent look; it just raises the bar for what the second
  look needs to catch.
- **Satisfying a spec's ordering constraint literally ("after X, before Y")
  is not the same as satisfying it correctly when a third, pre-existing
  element sits between X and Y.** Phase 9's task spec said to insert
  `chat.isOpen()` "after `palette.isOpen()`, before `rootModal`" in the
  Escape chain; the implementation did exactly that, but landed the new
  branch ahead of the pre-existing `dirPicker.isDropdownOpen()` branch,
  which the spec never mentioned at all. The two elements can be open
  together in practice (chat is a persistent panel, the dropdown a
  transient one), so the omission only surfaces as a bug in that combined
  state — invisible to a code trace that reads the diff in isolation and
  confirms it matches the literal spec wording. Only actually opening both
  at once and pressing Escape (this session's second Escape-priority
  finding, after the Phase 5 palette/Escape bug) revealed it. When a spec
  says "insert branch B between A and C" in an existing priority chain,
  explicitly check every *other* branch already in that chain for whether B
  can coexist with it, not just whether the two branches the spec named are
  satisfied.
- **A phase can pass every static gate (lint/tsc/build) and every
  code-trace check the task explicitly listed, and still ship with real
  bugs that only interactive, both-things-open-at-once testing catches.**
  Phase 9's own explicit verification checklist (generation-counter guard,
  path-traversal rejection, empty-corpus short-circuit, single Escape
  listener, clean error shapes) was thorough and every item on it was
  correct — the Escape-ordering bug above was a case the checklist's own
  wording didn't cover, not a checklist item done sloppily. Reinforces the
  Phase 7 zoom-button lesson from the opposite angle: even a *good*
  checklist needs a live "drive the actual UI, try to break combined
  states" pass on top of it, because a checklist enumerates known risks and
  combined-state bugs are, by nature, the ones nobody thought to enumerate.
- **This same "continue Phase 10-11" instruction was picked up by two
  separate concurrent Claude Code sessions against this exact repo** (one
  resumed from a prior interrupted run, one fresh) — confirmed via
  `git log` showing commits (`2040cd2`, `08bdc02`) appear mid-session that
  neither session's own turn had explicitly run `git commit` for yet, and
  via `Edit` failing with "file has been modified since read" on
  `activeContext.md` itself. This is the git-level counterpart to the
  browser-tab-contamination finding above (same root cause: two live
  agents sharing one dev server + one working tree, not an app bug).
  Landed safely here only because both sessions independently converged on
  near-identical code for the shared items (chat close button, outline
  icon — the spec text is unambiguous enough that independent
  implementations matched almost verbatim) and the remaining item (Motion
  animations) was cleanly separable, so the two sessions' commits stacked
  without conflict rather than diverging. **Before committing, always
  `git log --oneline -5` immediately beforehand (not just once at session
  start) to catch a concurrent session's commits landing mid-turn** — and
  before any memory-bank edit, expect an occasional stale-read error from
  the other session's own concurrent write, which just means: re-read and
  retry, don't assume corruption.
- **A function that mutates shared state as a side effect (e.g. an
  `openXFile()` that sets `currentPath` as part of "open this") is unsafe
  to call in a loop over multiple items when only one of them should
  "win."** Startup rehydration of persisted ad-hoc tabs needed to loop over
  every open ad-hoc tab to repopulate its content cache, but naively
  calling the same "make this the active tab" function for each one left
  `currentPath` pointing at whichever tab happened to be last in the loop —
  silently overriding whatever was actually persisted as current (which
  could have been a different tab entirely). Fixed by capturing the true
  original value before the loop and explicitly restoring it afterward.
  Any future startup-rehydration code that reuses a single-item "this is
  now the current thing" setter across multiple items should apply the
  same pattern.
- **A shared reset function needs re-auditing every time a new category of
  "thing that shouldn't be reset" is introduced.** `resetStateForRootChange()`
  unconditionally wiped `openTabs`/`currentPath` on every root switch —
  correct when every tab was root-scoped, but silently wrong once
  root-independent ad-hoc tabs existed, since it would drop them from the
  tab bar even though their cached content survived. Found by reading the
  function directly before relying on it, not by testing after the fact —
  worth a deliberate check any time a new tab/data category is added to a
  codebase with an existing "reset everything" function.
