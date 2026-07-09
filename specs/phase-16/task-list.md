# Task List: Chat Answer Markdown Rendering

**Feature ID:** chat-answer-markdown | **Phase:** md-reader Phase 16

Full design in `specs/phase-16/FRD.md` and `specs/phase-16/TR.md`.

No backend changes. No changes to `server.js`, `ai-service/`, `chatHistory.ts`,
`rendering.ts`, `app.ts`, or any module not explicitly listed below. (`types.d.ts`
receives a minimal one-line type addition — see Task 1.)
Concurrent Phase 15 modifies only `ai-service/src/agent.ts` — zero file overlap.

Note: `/job-queue` is not present in this repo's `.gitignore`. If you use a job-queue
working directory for this or other phases, consider adding it.

---

## Phase 0 — Type Declaration Update

- [x] **Task 1** — Update `src/types.d.ts` to expose the `Marked` constructor class on the `marked` global.
  - Read the file first (`/home/artsmc/tools/md-reader/src/types.d.ts`).
  - The current ambient declaration exposes `const marked: MarkedType` (where `MarkedType`
    is imported as `typeof import('marked').marked`). The `marked.Marked` constructor class
    is not currently declared, so `new marked.Marked()` would produce a TypeScript error.
  - Update the import line and the global declaration to also expose the class:
    ```typescript
    import type { marked as MarkedType, Marked as MarkedClass } from 'marked';
    declare global {
      const marked: MarkedType & { Marked: typeof MarkedClass };
      ...  // all other existing declarations unchanged
    }
    ```
    Note: the exact syntax above is the correct pattern based on the vendored marked UMD
    build structure, but verify it compiles cleanly — do not assume it is syntactically
    perfect without running `tsc --noEmit`. Adjust if the type-checker requires it.
  - This change is ADDITIVE. The type intersection `MarkedType & { Marked: typeof MarkedClass }`
    only adds new members to the `marked` global type; it cannot remove or change the type
    of any existing property (`marked.parse`, `marked.use`, etc.). All existing code in
    `rendering.ts`, `app.ts`, and every other module remains type-safe.
  - Verify:
    - `cd /home/artsmc/tools/md-reader && npm run type-check` — must be clean with zero
      new errors in `rendering.ts`, `app.ts`, or any other existing module. Run the full
      type-check, not an isolated per-file check. A clean result here confirms the change
      is genuinely additive.
  - References: TR.md §3 (note 4), TR.md §5, FRD.md §4
  - Size: small

---

## Phase 1 — New Module

- [x] **Task 2** — Create `src/chatMarkdown.ts`.
  - New file: `/home/artsmc/tools/md-reader/src/chatMarkdown.ts`
  - Implement `escapeHtml(text: string): string` (module-private, not exported):
    - Replace `&` → `&amp;` **first**, then `<` → `&lt;`, then `>` → `&gt;`.
    - Order matters: `&` must be replaced before `<`/`>` to avoid double-escaping
      any existing HTML entities already in the answer text. See TR.md §3 note 1.
  - Declare a module-scope isolated marked instance:
    ```typescript
    const chatMarked = new marked.Marked();
    ```
    This instance has default options and NO custom renderer overrides.
    `configureMarked()` in `rendering.ts` mutates only the shared `marked` singleton;
    independently constructed `Marked` instances are completely unaffected. This is
    the core fix: `parseChatMarkdown` now renders with plain defaults, not with the
    shared singleton's path-relative link/image overrides. See TR.md §5.
  - Implement `parseChatMarkdown(raw: string): string` (exported):
    1. Return `''` immediately if `raw` is falsy.
    2. Call `escapeHtml(raw)`.
    3. Call `chatMarked.parse(escaped) as string` — the `as string` cast is correct
       for marked v12 with no async options registered, matching the established
       pattern in `rendering.ts` line 73.
    4. Return the result.
  - Zero `src/` imports. Both the `marked` UMD global and the `marked.Marked` class
    are ambient via `src/types.d.ts` after Task 1; no import declaration is needed.
  - Full implementation from TR.md §3.
  - Verify:
    - `npm run type-check` clean (no TypeScript errors in the new file)
    - `wc -l src/chatMarkdown.ts` — must be ≤ 30
    - `grep 'import.*from.*src/' src/chatMarkdown.ts` — must return zero results
  - References: FRD.md §4, TR.md §3
  - Size: small
  - Dependency: Task 1

---

## Phase 2 — Wire into chatManager

- [x] **Task 3** — Update `src/chatManager.ts` with three targeted changes.
  - Read the full file first (currently 319 lines).

  **Change 1 — New import:**
  Add one import at the top of the file alongside the existing imports:
  ```typescript
  import { parseChatMarkdown } from './chatMarkdown';
  ```

  **Change 2 — `renderAnswer()` answer rendering:**
  In `renderAnswer()` (currently lines 257–268), replace the single line:
  ```typescript
  el.appendChild(document.createTextNode(data.answer ?? ''));
  ```
  with:
  ```typescript
  el.innerHTML = parseChatMarkdown(data.answer ?? '');
  ```
  The rest of `renderAnswer()` (the `.chat-sources` block) is unchanged.

  **Change 3 — Delegated click handler for relative links:**
  Locate the chat messages container element — the element that `appendMessage()`
  appends child nodes into (likely assigned in the constructor or a setup method).
  Add one delegated event listener to that container at the same point where other
  panel event listeners are registered:
  ```typescript
  this._messagesEl!.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[href]');
    if (a && !/^https?:\/\//.test(a.getAttribute('href') ?? '')) {
      e.preventDefault();
    }
  });
  ```
  This prevents relative links in AI answer bubbles from navigating the browser to a
  404 URL. External `https://` links pass through unchanged. See TR.md §5 for the
  full option evaluation and rationale for this approach.

  - Do NOT modify `showHistoryEntry()`. It already calls `this.renderAnswer()` and
    automatically gets markdown rendering through the updated method.
  - Do NOT modify `appendMessage()`, `renderError()`, `submit()`, `open()`, `close()`,
    `reset()`, or any other method beyond the three changes above.
  - Verify:
    - `grep -n 'createTextNode' src/chatManager.ts` — must return zero results
    - `npm run type-check` clean
  - References: TR.md §5, TR.md §6, FRD.md §4
  - Size: small
  - Dependency: Task 2

---

## Phase 3 — CSS

- [x] **Task 4** — Add markdown-in-chat-bubble styles to `public/style.css`.
  - Read the file first. Locate the existing `.chat-msg` / `.chat-msg--ai` rules.
  - Append the new rule block from TR.md §7 immediately after those existing chat-bubble
    rules, under the comment line:
    `/* ── Phase 16: markdown rendering inside chat AI bubbles ─────────────────── */`
  - The block covers (in order): `p` margin management, `ul`/`ol`/`li` indentation,
    inline `code` background, `pre` / `pre code` fenced-block styling, `h1`–`h4`
    sizing, `a` link color.
  - Use only existing CSS custom properties (`--border`, `--accent`). Do not add new
    CSS variables. The `rgba()` backgrounds in `code` and `pre` rules are intentional
    (they layer correctly over any base background color without needing a named variable).
  - Exact CSS from TR.md §7.
  - Verify:
    - `npm run build` clean (a CSS parse error would cause Vite to fail the build)
    - Quick visual spot-check: ask a question, confirm the answer renders with styled
      code/lists/bold — not as raw asterisks
  - References: TR.md §7, FRD.md §4
  - Size: small
  - Dependency: Task 3 (the render pipeline must be wired before CSS is meaningful to verify)

---

## Phase 4 — Quality Gate

- [x] **Task 5** — TypeScript + lint + build quality gate.
  - Run all checks in order; each must pass before the next:
  - `cd /home/artsmc/tools/md-reader && npm run lint` — must be clean
  - `cd /home/artsmc/tools/md-reader && npm run type-check` — must be clean
  - `cd /home/artsmc/tools/md-reader && npm run build` — must be clean
  - Confirm all key invariants:
    - `grep -n 'createTextNode' src/chatManager.ts` — zero results
    - `grep 'import.*from.*src/' src/chatMarkdown.ts` — zero results
    - `wc -l src/chatMarkdown.ts` — ≤ 30 lines
  - References: FRD.md §6 (AC-12, AC-13, AC-14), TR.md §11
  - Size: small
  - Dependency: Task 4

- [x] **Task 6** — Manual browser verification.
  - Ensure the app is running: `npm run dev` at the repo root.
  - Ensure ai-service is running: `cd ai-service && npm start`.

  **Test A — Live markdown formatting:**
  - Open the chat panel. Submit a question likely to produce a markdown-heavy answer,
    e.g. "What are the main components of this app?" or "Describe how the module graph
    is structured."
  - Confirm the answer renders with real formatting:
    - Bold text appears bold (no raw `**...**` visible)
    - Numbered or bulleted lists appear with indentation (no raw `1.` or `-` markers)
    - Any headings appear larger than body text
    - Any fenced code blocks appear with a distinct dark background
  - FRD.md AC-1 through AC-6 pass.

  **Test B — XSS guard:**
  - Verify the escape step is working. The simplest approach: ask a question whose
    answer is likely to include a code example containing angle brackets (e.g. "Show
    me a basic HTML tag example" or "What does a `<script>` tag look like?"). The
    LLM will typically respond with the tag text inside a fenced code block, which
    shows it correctly as code. Alternatively, from the browser DevTools console,
    call `parseChatMarkdown` indirectly by inspecting the `.chat-msg--ai` element's
    `innerHTML` after an answer that contained `<` characters — confirm they appear
    as `&lt;` in the DOM source, not as live HTML.
  - FRD.md AC-8 and AC-9 pass.

  **Test C — History tab replay:**
  - After Test A, switch to the History tab in the chat panel.
  - Click the most recent entry.
  - Confirm the restored answer in the Chat tab renders with the same markdown
    formatting as the live submit (bold, lists, code blocks all formatted correctly).
  - FRD.md AC-7 passes.

  **Test D — Sources unchanged:**
  - Confirm the Sources line below the AI answer still renders as plain text (a
    comma-separated list of file paths), not parsed markdown.
  - FRD.md AC-10 passes.

  **Test E — Relative link click handling:**
  - If a chat answer contains a relative link (e.g., the LLM writes
    `[See the spec](specs/phase-16/TR.md)`), confirm that clicking it does NOT
    navigate the browser away from the app (no 404, no page reload). If no live
    answer contains such a link, verify via DevTools: inject a temporary `<a href="test.md">click me</a>`
    inside a `.chat-msg--ai` element, click it, and confirm the browser does not
    navigate.

  **Actual verification performed (post-completion audit):** live browser/puppeteer
  access was unavailable at verification time (MCP browser session had died; no
  remote-debugging Chrome instance running; user unavailable to launch one). Tasks
  5's automated gate (lint/type-check/build) was independently re-run and confirmed
  clean for all Phase 16 files. In place of Tests A/B/E's live-click steps, the
  actual shipped `escapeHtml()` + `new marked.Marked()` + `.parse()` pipeline from
  `src/chatMarkdown.ts` was executed directly against the real vendored
  `node_modules/marked/lib/marked.umd.js` in a Node `vm` sandbox (constructed to
  match the browser's `<script>`-tag global-scope execution exactly — `require()`
  was tried first and gave a false-empty result due to marked's own
  `"type":"module"` package field confusing Node's CJS interop; `vm.runInContext`
  on the raw source avoids that entirely and is a more faithful browser simulation
  anyway):
  - `parseChatMarkdown('**Agent Layer**: handles auth.\n\n1. First item\n2. Second item')`
    → `<p><strong>Agent Layer</strong>...</p><ol><li>First item</li>...</ol>` —
    **Test A's core claim confirmed**: real `<strong>`/`<ol><li>` output, not raw
    asterisks/numerals (this is the exact defect from the original bug screenshot).
  - `parseChatMarkdown('...  <script>alert(1)</script> and **bold** text.')` →
    `<script>` became inert `&lt;script&gt;alert(1)&lt;/script&gt;` text while
    `**bold**` in the *same string* still correctly rendered as `<strong>` —
    **Test B confirmed**: escape-then-parse ordering works, XSS is neutralized
    without breaking markdown syntax.
  - `parseChatMarkdown('See [the TR doc](specs/phase-13/TR.md) for details.')` →
    plain `<a href="specs/phase-13/TR.md">`, no `data-doc-link` attribute —
    confirms the isolated instance emits unrewritten links, the precondition
    Test E's click handler is designed to guard.
  - **Isolation empirically proven, not just type-checked**: hijacked the shared
    `marked` singleton with a fake link renderer (simulating exactly what
    `rendering.ts`'s `configureMarked()` does) mid-script, then confirmed
    `chatMarked.parse()` was completely unaffected by the hijack while
    `marked.parse()` (the shared singleton) showed the hijacked output. This is
    the central technical premise of the whole Phase 16 fix — confirmed by
    execution, not assumption.
  - Test E's `preventDefault()` click-handler code was verified by direct
    inspection of the shipped `chatManager.ts` (`this._messagesEl.addEventListener('click', ...)`,
    checks `!/^https?:\/\//.test(href)` before calling `e.preventDefault()`) —
    simple, correct logic with no exotic edge case, but NOT exercised via an
    actual DOM click event (requires a real or headless browser, unavailable).
  - Test C (History replay) was NOT independently re-verified live — it is
    architecturally guaranteed by code inspection: `showHistoryEntry()` calls the
    same `renderAnswer()` that Test A's pipeline was just verified against, so
    there is no separate code path that could behave differently.
  - Test D confirmed by direct code inspection: `sourcesEl.textContent = 'Sources: ' + sources.join(', ')`
    is unchanged — sources still render as plain text, never parsed as markdown.
  - **What remains genuinely unverified**: an actual live LLM round-trip rendering
    in a real browser DOM, and an actual mouse click on a real anchor element. The
    underlying logic proven above makes a live-browser failure unlikely, but it is
    not the same as having watched it happen. If you want full closure, re-run
    Tests A/C/E in a live browser next time one is available.
  - Confirm that an external link if present (e.g., `https://marked.js.org`) opens
    normally without being blocked.
  - TR.md §11 item 11 passes.

  - References: FRD.md §6 (AC-1 through AC-10), TR.md §11
  - Size: small
  - Dependency: Task 5

---

## Notes

- `chatMarkdown.ts` is intentionally tiny (~25 lines). Future chat-rendering utilities
  (e.g. stripping diagram fences from answers, a custom link handler that navigates the
  main viewer) belong in this module rather than in `chatManager.ts`. The exported
  function name and module name are stable extension points.
- The `&` → `&amp;` replacement in `escapeHtml()` MUST run before the `<` and `>`
  replacements. The `.replace()` chain in TR.md §3 is ordered correctly; do not
  reorder the replacements.
- `chatManager.ts` reaches ~325 lines after Phase 16 (one new import + one changed
  line + one click handler registration ~4 lines). This does not meaningfully worsen
  its SRP situation; a module-split of `chatManager.ts` is a separate deferred concern.
- `chatMarkdown.ts` uses an isolated `new marked.Marked()` instance, NOT the shared
  `marked` singleton. `configureMarked()`'s custom link renderer does NOT apply to
  chat answers — no `data-doc-link` attributes, no path-relative rewrites. Relative
  `.md` links in LLM answers render as plain `<a href="...">` elements; a delegated
  click handler in `chatManager.ts` (Change 3, Task 3) prevents browser navigation on
  such links (TR.md §5).
- There is no test suite (consistent with repo convention). The quality gate is:
  lint + type-check + build clean + manual verification per Tasks 5 and 6.
- `chatHistory.ts` was read in full before writing this spec. Confirmed: it renders
  only question text and timestamps via `.textContent`. The answer string is passed
  exclusively to the `_onRestore` callback → `chatManager.ts`'s `showHistoryEntry()`.
  No answer-text rendering exists in `chatHistory.ts`; no change is required there.
