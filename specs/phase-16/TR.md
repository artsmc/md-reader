# TR — Chat Answer Markdown Rendering (md-reader Phase 16)

## Feature ID: chat-answer-markdown | Date: 2026-07-08

---

## 1. Architecture Overview

This phase changes three `src/` files and one `public/` file. No backend changes.

```
Browser → POST /api/ask → server.js → ai-service   [unchanged]
                                          │
                                   answer: string  [unchanged]
                                          │
                              chatManager.ts
                                renderAnswer()      [MODIFIED]
                                      │
                                      │  import
                              chatMarkdown.ts       [NEW]
                                parseChatMarkdown(raw)
                                      │
                               1. escapeHtml()
                                  & → &amp;
                                  < → &lt;
                                  > → &gt;
                                      │
                               2. chatMarked.parse()
                                  (new marked.Marked() — isolated,
                                   default renderer only)
                                      │
                               3. return string
                                      │
                            el.innerHTML = result
```

The `marked` UMD global exposes the `Marked` constructor class as `marked.Marked`
(confirmed: the vendored UMD build assigns the full module namespace to the global).
`chatMarkdown.ts` creates ONE isolated `chatMarked = new marked.Marked()` instance at
module scope. This instance uses only default renderer options — `configureMarked()` in
`RenderingEngine` mutates the shared `marked` singleton only, not independently
constructed instances. The isolated instance renders plain, clean HTML with no
path-relative link rewriting or `data-doc-link` attributes. See §5 for link-handling
details.

---

## 2. File Change Summary

```
src/
├── chatMarkdown.ts    (NEW — standalone, zero src imports, ~25 lines)
├── chatManager.ts     (MODIFIED — one new import, one line changed in renderAnswer(),
│                       one delegated click handler for relative-link interception)
├── types.d.ts         (MODIFIED — one-line addition to expose Marked class type)
└── [all other src/ files unchanged]

public/
└── style.css          (MODIFIED — new rules for markdown inside .chat-msg--ai)

[Everything else unchanged: server.js, ai-service/, index.html, vite.config.ts, ...]
```

No new npm dependencies.

---

## 3. New Module: `src/chatMarkdown.ts`

Standalone module, zero `src/` imports (mirrors `outlineManager.ts`, `dirPicker.ts`,
`paletteManager.ts` convention). Uses only the `marked` UMD global declared in
`src/types.d.ts`.

**Module placement rationale:** A separate module rather than a private helper inside
`chatManager.ts` because `chatManager.ts` is already 319 lines (pre-Phase 16), above
the repo's ~150-line guideline. Adding the escape+parse function inline would make it
longer, not shorter. A standalone module also follows this codebase's compositional
pattern (single-purpose utilities in their own files) and makes `parseChatMarkdown` a
named, stable extension point for future chat-rendering utilities.

```typescript
/**
 * chatMarkdown.ts - Minimal markdown renderer for chat panel answers (Phase 16).
 *
 * Standalone module (zero src imports). Creates an isolated `marked.Marked()` instance
 * (NOT the shared singleton mutated by `rendering.ts`'s `configureMarked()`) and calls
 * its `parse()` method with a pre-escape sanitization step that prevents raw HTML echoed
 * by the LLM from executing as live markup.
 *
 * Using an isolated instance means `configureMarked()`'s custom link/image renderer
 * overrides do NOT apply here — chat answers render with the default marked renderer,
 * producing plain HTML without `data-doc-link` attributes or path-relative rewrites.
 *
 * Does NOT reuse RenderingEngine: that class also installs diagram-fence wiring that is
 * meaningless and non-functional in the chat context (see FRD.md §2 for full rationale).
 *
 * The chat panel intentionally does NOT support live embedded HTML in answers.
 * See FRD.md §3 for the documented rationale and TR.md §4 for a before/after example.
 */

/**
 * Escapes raw `<`, `>`, and `&` characters in `text` before markdown parsing.
 * Prevents any literal HTML the LLM echoed from being interpreted as markup by
 * `chatMarked.parse()`. Markdown syntax (`**`, `#`, `-`, backticks, `[text](url)`)
 * does not use angle brackets and is unaffected.
 *
 * `&` MUST be replaced first to avoid double-escaping existing entities.
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Isolated marked instance — default renderer only, no configureMarked() overrides. */
const chatMarked = new marked.Marked();

/**
 * Converts an LLM answer string to safe rendered HTML.
 *
 * Pipeline: escape raw HTML characters → chatMarked.parse() → return HTML string.
 * Caller assigns the result to `element.innerHTML`.
 */
export function parseChatMarkdown(raw: string): string {
  if (!raw) return '';
  return chatMarked.parse(escapeHtml(raw)) as string;
}
```

**Key implementation notes:**

1. **`&` must be escaped first.** The `.replace()` chain runs `&` → `&amp;` before
   `<` → `&lt;` and `>` → `&gt;`. Reversing the order would double-escape already-escaped
   entities (e.g., `&lt;` in the input would become `&amp;lt;` — visually wrong). Always
   escape `&` first.

2. **`chatMarked.parse(escaped) as string`.** `chatMarked` is a `new marked.Marked()`
   instance at module scope. It is completely isolated from the shared `marked`
   singleton — `configureMarked()` in `rendering.ts` calls `marked.use()` on the shared
   singleton only; independently constructed `Marked` instances are unaffected. The `as
   string` cast is needed because `Marked.parse()` is typed as returning
   `string | Promise<string>` in marked v12; no async hooks are registered on this
   instance, so the call is synchronous. The cast matches the established pattern in
   `rendering.ts` line 73.

3. **Early return on falsy input.** `chatMarked.parse('')` is safe but the explicit guard
   avoids the function call overhead and makes the no-content case unambiguous.

4. **`src/types.d.ts` companion update.** The ambient declaration currently exposes
   `const marked: MarkedType`. To make `new marked.Marked()` type-safe, the `Marked`
   constructor class must also be declared on the global. See Task 1 in task-list.md
   and §5 below for the required declaration change.

---

## 4. XSS Pre-Escape: Concrete Before/After Example

**Input (LLM answer string, before any processing):**

```
**Agent Layer**: <script>alert('xss')</script>

The workflow is:
1. User submits a question
2. Agent reads relevant files
3. <img src=x onerror="alert(1)"> returns the answer
```

**After `escapeHtml()`:**

```
**Agent Layer**: &lt;script&gt;alert('xss')&lt;/script&gt;

The workflow is:
1. User submits a question
2. Agent reads relevant files
3. &lt;img src=x onerror=&quot;alert(1)&quot;&gt; returns the answer
```

**After `chatMarked.parse()` (the final `innerHTML` value):**

```html
<p><strong>Agent Layer</strong>: &lt;script&gt;alert('xss')&lt;/script&gt;</p>
<p>The workflow is:</p>
<ol>
<li>User submits a question</li>
<li>Agent reads relevant files</li>
<li>&lt;img src=x onerror=&quot;alert(1)&quot;&gt; returns the answer</li>
</ol>
```

The `<script>` and `<img onerror>` are inert escaped text. The `**bold**` and numbered
list are properly formatted. The `**Agent Layer**` — which does not contain angle
brackets — is unaffected by the escape step and parses to `<strong>` normally.

**Why quote escaping is not needed here:** The answer text is assigned directly to
`element.innerHTML` at element content level, not injected into HTML attribute values.
Single and double quotes only carry special meaning inside attribute values. They do not
need escaping in element text content.

**Deliberate limitation on display of HTML code examples:** If the LLM quotes an HTML
snippet as an example (e.g., "Here is how a `<script>` tag looks:"), the escape step
causes that HTML to display as escaped visible text (`&lt;script&gt;`) rather than as a
live tag — which is correct. If the LLM wraps it in a fenced code block, it displays as
code in a styled `<pre><code>` block — also correct. Neither outcome is a bug. The chat
panel is a markdown Q&A panel, not an HTML renderer.

---

## 5. Isolated `marked.Marked()` Instance and Link Handling

`chatMarkdown.ts` creates `const chatMarked = new marked.Marked()` at module scope.
This instance is completely isolated from the shared `marked` singleton that
`RenderingEngine`'s `configureMarked()` mutates via `marked.use()`. The custom `link`
and `image` renderer overrides installed by `configureMarked()` do NOT apply to
`chatMarked.parse()` calls — the isolated instance uses marked's default renderer only.

**Impact on chat answer rendering (isolated default renderer):**

| Construct in LLM answer | Effect with isolated default renderer |
|---|---|
| External URL in markdown link `[text](https://...)` | Default renderer emits a standard `<a href="https://...">` anchor — correct. External links work normally. |
| Relative `.md` link `[text](README.md)` | Default renderer emits `<a href="README.md">text</a>` (no `data-doc-link`). Without interception, clicking would navigate the browser to a relative URL (e.g., `http://localhost:4400/README.md`), causing a 404 or full-page reload. A delegated click handler in `chatManager.ts` prevents this — see below. |
| Markdown image `![alt](path.png)` | Default renderer emits `<img src="path.png">`. No path resolution — the image likely 404s silently. Acceptable: LLM answers rarely contain image syntax, and a missing image is not a crash or security issue. |
| Inline code, fenced code, bold, italic, lists, headings | No custom renderer override — marked's defaults apply. Rendered correctly. |

**Relative link interception — design decision:**

Three options were evaluated for relative links that appear in chat answers:

- **(a) Strip href via custom renderer override on `chatMarked`** — would require
  configuring `chatMarked` with a custom `link` renderer, increasing `chatMarkdown.ts`'s
  scope beyond its core purpose (escape + parse). Also silently removes visible link
  formatting from answer text: the user can no longer see that a link was present.

- **(b) Delegated click handler in `chatManager.ts`** — approximately 4 lines of
  idiomatic DOM event delegation, no configuration needed on `chatMarked`, external
  `https://` links still navigate normally, link text and accent-color styling remain
  visible to the user. **Selected.**

- **(c) Leave as plain `<a>` with no interception** — clicking any relative link in a
  chat answer navigates the browser to a relative URL (e.g.,
  `http://localhost:4400/README.md`), causing a 404 or full app reload. Unacceptable UX.
  Rejected.

**Implementation of the click handler (Change 3 in §6):**

Add one delegated event listener in `chatManager.ts` scoped to the chat messages
container (the element that `appendMessage()` appends messages into). Read the full
`chatManager.ts` to identify this container before adding the listener:

```typescript
this._messagesEl!.addEventListener('click', (e) => {
  const a = (e.target as Element).closest<HTMLAnchorElement>('a[href]');
  if (a && !/^https?:\/\//.test(a.getAttribute('href') ?? '')) {
    e.preventDefault();
  }
});
```

This intercepts all anchor clicks within the chat container. If the `href` does not start
with `http://` or `https://`, `e.preventDefault()` blocks navigation. External links pass
through unchanged. The listener fires at most once per click and is O(1) regardless of how
many messages are in the panel (delegation pattern, not per-message listeners).

**The pre-escape step is unaffected.** `escapeHtml()` runs on the raw text string before
`chatMarked.parse()` tokenizes it. Whether a default or custom renderer is used, the XSS
guard operates at a prior stage. The isolation change does not weaken it.

---

## 6. Modified Module: `src/chatManager.ts`

Three changes only. Read the full file (319 lines) before editing.

**Change 1 — New import at top of file:**

```typescript
import { parseChatMarkdown } from './chatMarkdown';
```

Place alongside the existing imports at the top of the file:

```typescript
import { animate } from 'motion';
import { ChatHistoryManager } from './chatHistory';
import { parseChatMarkdown } from './chatMarkdown';   // add this line
```

**Change 2 — `renderAnswer()` body (current lines 257–268):**

Replace:
```typescript
private renderAnswer(data: AskResponse): void {
  const el = this.appendMessage('chat-msg chat-msg--ai');
  el.appendChild(document.createTextNode(data.answer ?? ''));

  const sources = data.sources ?? [];
  if (sources.length > 0) {
    const sourcesEl = document.createElement('div');
    sourcesEl.className = 'chat-sources';
    sourcesEl.textContent = 'Sources: ' + sources.join(', ');
    el.appendChild(sourcesEl);
  }
}
```

With:
```typescript
private renderAnswer(data: AskResponse): void {
  const el = this.appendMessage('chat-msg chat-msg--ai');
  el.innerHTML = parseChatMarkdown(data.answer ?? '');

  const sources = data.sources ?? [];
  if (sources.length > 0) {
    const sourcesEl = document.createElement('div');
    sourcesEl.className = 'chat-sources';
    sourcesEl.textContent = 'Sources: ' + sources.join(', ');
    el.appendChild(sourcesEl);
  }
}
```

**`showHistoryEntry()` is unchanged.** It calls `this.renderAnswer({ answer, sources })`
at line 193 of the current file; the updated `renderAnswer()` automatically applies
to history replays. No separate code path for history answer rendering exists — both
live submits and history restores go through the same method.

**Change 3 — Delegated click handler for relative links:**

Read the full file to locate the chat messages container element — the element that
`appendMessage()` appends child nodes into (likely assigned in the constructor or an
`open()` / `init()` method). Add one delegated event listener to that container at the
same point where other panel event listeners are registered:

```typescript
this._messagesEl!.addEventListener('click', (e) => {
  const a = (e.target as Element).closest<HTMLAnchorElement>('a[href]');
  if (a && !/^https?:\/\//.test(a.getAttribute('href') ?? '')) {
    e.preventDefault();
  }
});
```

This prevents relative-link clicks from navigating the browser out of the app. See §5
for the full rationale and option evaluation. External `https://` links are explicitly
allowed through. The listener is scoped to the messages container only.

**No other changes to `chatManager.ts`.** `appendMessage()`, `renderError()`, `submit()`,
`open()`, `close()`, `reset()`, and all other methods are untouched.

---

## 7. CSS Changes: `public/style.css`

Add the following rule block immediately after the existing `.chat-msg` / `.chat-msg--ai`
rules. Use only existing CSS custom properties. No new variables.

```css
/* ── Phase 16: markdown rendering inside chat AI bubbles ─────────────────── */

/* Paragraph spacing: remove top margin on first child and bottom on last
   to avoid double-padding against the bubble's own padding. */
.chat-msg--ai p { margin: 0 0 0.6em; }
.chat-msg--ai p:last-child { margin-bottom: 0; }

/* Lists: standard indent; no extra top/bottom margin against the bubble edge. */
.chat-msg--ai ul,
.chat-msg--ai ol { margin: 0 0 0.6em 1.25em; padding: 0; }
.chat-msg--ai li { margin: 0.15em 0; }
.chat-msg--ai ul:last-child,
.chat-msg--ai ol:last-child { margin-bottom: 0; }

/* Inline code: slightly lighter dark background distinct from the bubble. */
.chat-msg--ai code {
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid var(--border);
  border-radius: 3px;
  padding: 0.1em 0.35em;
  font-size: 0.88em;
  font-family: monospace;
}

/* Fenced code blocks: deeper dark inset, full-width, scroll on overflow. */
.chat-msg--ai pre {
  background: rgba(0, 0, 0, 0.35);
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 0.6em 0.75em;
  margin: 0 0 0.6em;
  overflow-x: auto;
  font-size: 0.85em;
}
.chat-msg--ai pre:last-child { margin-bottom: 0; }

/* Inside a <pre>, reset inline-code overrides so the code element is unstyled. */
.chat-msg--ai pre code {
  background: none;
  border: none;
  padding: 0;
  font-size: inherit;
  border-radius: 0;
}

/* Headings: compact sizing scaled to the narrow bubble; no top margin when first. */
.chat-msg--ai h1 { font-size: 1.1em; margin: 0.5em 0 0.35em; }
.chat-msg--ai h2 { font-size: 1.05em; margin: 0.5em 0 0.3em; }
.chat-msg--ai h3,
.chat-msg--ai h4 { font-size: 1em; margin: 0.4em 0 0.25em; }
.chat-msg--ai h1:first-child,
.chat-msg--ai h2:first-child,
.chat-msg--ai h3:first-child,
.chat-msg--ai h4:first-child { margin-top: 0; }

/* Links: accent color, no underline by default. */
.chat-msg--ai a { color: var(--accent); text-decoration: none; }
.chat-msg--ai a:hover { text-decoration: underline; }
```

**What is intentionally not styled in Phase 16:** `<blockquote>`, `<table>`, `<hr>`,
`<h5>`, `<h6>`. These are uncommon in LLM prose answers and receive browser defaults.
They can be styled in a later phase if needed.

---

## 8. `chatHistory.ts` — Confirmed No Change Needed

Reading `chatHistory.ts` confirms: `_renderEntry()` sets only `entry.question` via
`.textContent` (a plain text question preview) and a relative timestamp via
`.textContent`. The `entry.answer` string is passed exclusively to
`this._onRestore(entry.question, entry.answer, entry.sources)` — a callback injected
by `chatManager.ts` at construction time that maps to `showHistoryEntry()`. No answer
text is ever assigned to any DOM property inside `chatHistory.ts`. No change required.

---

## 9. No Changes to Other Modules

| Module | Status | Reason |
|---|---|---|
| `src/chatHistory.ts` | Unchanged | Answer text never rendered in this module (§8) |
| `src/rendering.ts` | Unchanged | Not reused; `configureMarked()` is a pre-existing side effect on the shared singleton that Phase 16 neither requires nor avoids |
| `src/state.ts` | Unchanged | |
| `src/fileManager.ts` | Unchanged | |
| `src/viewModes.ts` | Unchanged | |
| `src/searchManager.ts` | Unchanged | |
| `src/copyPopover.ts` | Unchanged | |
| `src/dirPicker.ts` | Unchanged | |
| `src/paletteManager.ts` | Unchanged | |
| `src/outlineManager.ts` | Unchanged | |
| `src/app.ts` | Unchanged | `chatManager.ts` must not import `app.ts` (module graph rule) |
| `src/types.d.ts` | MODIFIED | Add `Marked` class type to ambient declaration: extend `const marked: MarkedType` to `const marked: MarkedType & { Marked: typeof MarkedClass }`. Makes `new marked.Marked()` type-safe. Change is additive — no breakage to existing `rendering.ts` usage. See Task 1 in task-list.md. |
| `server.js` | Unchanged | Frontend-only change |
| `ai-service/` | Unchanged | Frontend-only change. Concurrent Phase 15 modifies `ai-service/src/agent.ts` — zero file overlap confirmed. |
| `public/index.html` | Unchanged | No new UMD scripts; `marked` already loaded |
| `vite.config.ts` | Unchanged | |
| `tsconfig.json` | Unchanged | |

---

## 10. Error Handling

| Scenario | Handling |
|---|---|
| `parseChatMarkdown('')` called with empty string | Returns `''` immediately via the early-return guard; `el.innerHTML = ''` is a no-op |
| `data.answer` is `undefined` or `null` | `data.answer ?? ''` in `renderAnswer()` passes `''` to `parseChatMarkdown`; renders empty bubble |
| `marked` global unavailable at call time | Cannot happen in practice: `renderAnswer()` is only invoked after a successful `/api/ask` response, well after `index.html` has loaded all UMD scripts |
| LLM answer contains `<script>alert(1)</script>` | `escapeHtml()` converts to `&lt;script&gt;...` before `chatMarked.parse()`; inert in output |
| LLM answer contains `<img src=x onerror="...">` | Same: escaped before parse; inert |
| `chatMarked.parse()` throws | Uncaught — no try/catch needed. `marked.Marked.parse()` on a plain string does not throw for any valid input; malformed markdown is rendered as best-effort HTML |
| LLM answer contains only whitespace | `escapeHtml()` is a no-op; `chatMarked.parse()` returns `''` or an empty paragraph; no crash |
| LLM answer with relative `.md` link clicked | Click handler in `chatManager.ts` intercepts and calls `e.preventDefault()`; no browser navigation occurs |

---

## 11. Quality Gate

The following must all pass before Phase 16 is considered complete:

1. `npm run lint` — clean
2. `npm run type-check` — clean (must include zero new errors in `rendering.ts` or other existing modules from the `types.d.ts` change — run the full check, not an isolated file check)
3. `npm run build` — clean
4. `grep -n 'createTextNode' src/chatManager.ts` — zero results (old plain-text path gone)
5. `grep 'import.*from.*src/' src/chatMarkdown.ts` — zero results (standalone module)
6. `wc -l src/chatMarkdown.ts` — result is ≤ 30
7. Manual: live submit with a markdown-heavy answer → bold, list, heading, code all render as formatted HTML (Task 6 Test A)
8. Manual: answer containing a `<script>` tag displays as inert visible text (Task 6 Test B)
9. Manual: History tab replay renders with identical markdown formatting (Task 6 Test C)
10. Manual: `.chat-sources` line still renders as plain text (Task 6 Test D)
11. Manual: clicking a relative link in a chat answer does NOT navigate the browser; clicking an `https://` link DOES navigate normally (Task 6 Test E)
