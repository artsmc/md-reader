# FRD — Chat Answer Markdown Rendering (md-reader Phase 16)

## Feature ID: chat-answer-markdown | Date: 2026-07-08

---

## 1. Overview

The ask-your-docs chat panel (Phase 9) displays AI-generated answers as plain text.
`chatManager.ts`'s `renderAnswer()` calls `document.createTextNode()`, which means any
markdown the LLM writes — numbered lists, bold text, headings — is displayed as raw
literal characters (`**text**`, `1.`, `##`) rather than formatted content. This is
visually incorrect and inconsistent with the app's core purpose: rendering markdown.

Phase 16 fixes this by introducing a minimal escape-then-parse pipeline that converts
LLM answer text into properly formatted HTML, scoped tightly to the chat context and
without reusing the main document viewer's `RenderingEngine` (see §2 for rationale).
A companion CSS update styles the newly-rendered constructs inside the chat bubble to
match the app's existing dark theme.

---

## 2. Background: Why `RenderingEngine` Is Not Reused

`RenderingEngine` (in `rendering.ts`) is the app's existing markdown-to-HTML pipeline.
It cannot be reused for chat answers for three confirmed reasons.

**Reason 1 — Path-relative renderer overrides.** `configureMarked()` installs custom
`image` and `link` renderer overrides that call `resolveAssetUrl` and
`normalizeRelativePath` against `stateManager.getState().currentPath` — the currently-
open file in the main viewer. An LLM answer is not relative to any open file. These
overrides produce meaningless paths for answer content.

**Reason 2 — `data-doc-link` wiring requires `app.ts`.** The custom link renderer
emits `data-doc-link` attributes that only function because `app.ts` registers a click
handler wired into the sidebar/tab system. `chatManager.ts` has no such wiring and,
per this repo's module graph rules, must never import `app.ts` (the leaf composition
root). Reusing `RenderingEngine` would either require an illegal `app.ts` import or
silently produce non-functional doc-link anchors.

**Reason 3 — Diagram fence wiring.** `RenderingEngine.render()` wraps mermaid/
graphviz/d2 fences with target divs and coordinates `mermaid.run()` and lightbox setup.
`chatManager.ts` has none of that wiring. Fenced diagram blocks in a chat answer should
render as plain `<pre><code>` (marked's default with no extra wiring) — not as broken
partially-wired SVG targets.

**Decision:** Write a new small standalone module (`src/chatMarkdown.ts`) that creates
an isolated `marked.Marked()` instance (not the shared singleton mutated by
`configureMarked()`) and calls its `parse()` method with only a pre-escape sanitization
step. This achieves the original intent: no custom renderer overrides from
`RenderingEngine`, no diagram wiring, no path resolution. See §4 and TR.md §3 for
details.

---

## 3. XSS Threat Model and Sanitization Approach

The LLM may echo content from files it read via `ai-service`'s `readDocFiles` tool
(Phases 13/15). These files come from the full corpus root — potentially hundreds or
thousands of files the user never individually opened. If a source file contains
adversarial embedded HTML and the LLM quotes it verbatim in its answer, naively passing
the answer through `marked.parse()` and setting `innerHTML` would execute any raw HTML
the LLM echoed.

This is a real XSS vector distinct from the main document viewer's trust model. In the
main viewer, users deliberately open specific local files they own. In the chat panel,
the answer text is LLM-synthesized and may reflect files the user never chose to open.

**Chosen approach: pre-escape `<`, `>`, and `&` before calling `chatMarked.parse()`.**

Markdown syntax (`**`, `#`, `-`, `` ` ``, `[text](url)`) does not use angle brackets,
so escaping them first does not interfere with markdown parsing:

- `**bold**` → escaping leaves it unchanged → `chatMarked.parse()` parses it as `<strong>bold</strong>`
- `<script>alert(1)</script>` → `&lt;script&gt;alert(1)&lt;/script&gt;` before parse
  → `chatMarked.parse()` wraps it in a `<p>` as inert escaped text

This approach requires no new npm dependencies (no DOMPurify or similar) and aligns
with this repo's CLAUDE.md constraint.

**Deliberate documented limitation:** The chat panel intentionally does NOT support live
embedded HTML in LLM answers. If an LLM answer legitimately contains an HTML snippet as
an example (e.g., quoting code from a source file it read), the escape-then-parse
approach correctly shows that HTML as inert visible text or within a fenced code block —
both of which are the correct behaviors for a markdown-rendering chat panel. This is a
documented design decision, not an oversight. See TR.md §4 for a concrete before/after
example.

---

## 4. Scope

### In Scope

- **`src/chatMarkdown.ts`** (new) — A standalone `parseChatMarkdown(raw: string): string`
  function that pre-escapes `<`/`>`/`&`, creates a module-scope isolated
  `marked.Marked()` instance (`const chatMarked = new marked.Marked()`), calls
  `chatMarked.parse()`, and returns the HTML string. Zero src imports. Under 30 lines.

- **`src/chatManager.ts`** — Three targeted changes: (1) add the `parseChatMarkdown`
  import; (2) in `renderAnswer()`, replace `document.createTextNode()` with
  `el.innerHTML = parseChatMarkdown(...)`; (3) add a delegated click handler on the
  messages container that prevents browser navigation for relative links in AI answers
  (see TR.md §5–§6 for full rationale and implementation). `showHistoryEntry()` already
  delegates to `renderAnswer()` — no separate change needed; history replays get
  identical formatting automatically.

- **`src/types.d.ts`** — Minimal one-line type update to expose the `Marked` constructor
  class on the `marked` global, making `new marked.Marked()` type-safe. The existing
  `const marked: MarkedType` declaration is extended to
  `const marked: MarkedType & { Marked: typeof MarkedClass }`. This is additive and
  must not break any existing usage. See Task 1 in task-list.md.

- **`src/chatHistory.ts`** — Confirmed via reading the file: renders only
  `entry.question` (plain text via `.textContent`) and a timestamp. The `entry.answer`
  string is passed exclusively to the `_onRestore` callback injected by `chatManager.ts`,
  which maps to `showHistoryEntry()`. Answer text is never assigned to any DOM property
  inside `chatHistory.ts`. No change required.

- **`public/style.css`** — New rules for markdown constructs now appearing inside
  `.chat-msg--ai` (`strong`, `ul`/`ol`/`li`, inline `code`, `pre`/`pre code`,
  `h1`–`h4` sizing, `p` margin management, `a` link color). Uses only existing CSS
  custom properties.

### Out of Scope

- **Mermaid/graphviz/d2 diagram rendering inside chat answers.** Fenced diagram blocks
  (` ```mermaid `, ` ```dot `, ` ```d2 `) render as plain `<pre><code>` — marked's
  default with no wiring. No broken SVG targets. Deferred.
- **`.chat-sources` rendering.** The sources list stays plain text (`textContent`). It
  is a file-path list, not LLM prose; markdown rendering adds no value there.
- **Any change to `ai-service/`, `server.js`, or any other backend file.** This is
  100% a frontend change. Note: `ai-service/src/agent.ts` is being modified by the
  concurrent Phase 15 task — zero file overlap.
- **`RenderingEngine` or `configureMarked()` changes.** The main document viewer is
  unaffected.
- **Streaming responses.** The answer is still delivered as a single string at
  completion, unchanged from Phase 9.
- **Chat answer copy-as-markdown.** The rendered HTML inside `.chat-msg--ai` is not
  subject to the turndown-based copy popover. Deferred.

---

## 5. User Stories

**US-1 — Formatted answers (primary)**
As a user reading a chat answer, I want bold text, numbered lists, headings, and code
blocks to render as formatted HTML so the answer is as readable as any other markdown
document in this app.

Acceptance: An LLM answer containing `**text**`, `1.`, `#`, and backtick fences renders
as bold text, a numbered list, a heading, and a code block — no raw asterisks or pound
signs visible.

**US-2 — History entries formatted consistently**
As a user replaying a stored Q&A from the History tab, I want the restored answer to
render with the same markdown formatting as a freshly-submitted answer.

Acceptance: Clicking a History entry restores the answer as formatted HTML, identical
to the live submit rendering.

**US-3 — Adversarial HTML is inert**
As a user of a local tool that browses potentially large corpora, I want any HTML tags
the LLM echoed from source files to appear as inert visible text, not execute as markup
or script.

Acceptance: An answer containing `<script>alert(1)</script>` displays the literal text
`<script>alert(1)</script>` inside the bubble without executing the script.

---

## 6. Acceptance Criteria

| # | Criterion |
|---|---|
| AC-1 | LLM answer text with `**bold**` renders `<strong>bold</strong>` inside `.chat-msg--ai` |
| AC-2 | LLM answer text with a numbered list renders `<ol><li>` elements |
| AC-3 | LLM answer text with a bulleted list renders `<ul><li>` elements |
| AC-4 | LLM answer text with a fenced code block renders `<pre><code>` (no mermaid SVG wiring) |
| AC-5 | LLM answer text with `` `inline code` `` renders `<code>` with visually distinct styling inside the bubble |
| AC-6 | LLM answer text with a heading (`# Heading`) renders an `<h1>` with appropriate sizing inside the bubble |
| AC-7 | A history entry restored via the History tab renders with the same markdown formatting as a live submit |
| AC-8 | An answer containing `<script>alert(1)</script>` displays it as literal inert text, not an executed script |
| AC-9 | An answer containing `<img src=x onerror="alert(1)">` displays it as literal inert text |
| AC-10 | `.chat-sources` rendering is unchanged (plain text `textContent`) |
| AC-11 | `chatHistory.ts` is unchanged (no answer-text rendering in that module) |
| AC-12 | `chatMarkdown.ts` has zero src imports (standalone module convention) |
| AC-13 | `chatMarkdown.ts` is under 30 lines |
| AC-14 | `npm run lint`, `npm run type-check`, `npm run build` all clean |

---

## 7. Edge Cases

| Scenario | Expected Behavior |
|---|---|
| Empty answer string (`''`) | `parseChatMarkdown('')` returns `''`; `el.innerHTML = ''` is a no-op visually |
| Answer with only whitespace | `chatMarked.parse()` on whitespace-only text returns `''` or an empty paragraph; no crash |
| Answer with a bare URL (not a markdown link) | `chatMarked.parse()` may autolink it; rendered as a plain `<a>` — acceptable |
| Answer with a relative `.md` link `[text](README.md)` | Isolated `chatMarked` instance uses default renderer; emits a plain `<a href="README.md">text</a>` anchor (no `data-doc-link`). A delegated click handler in `chatManager.ts` intercepts the click and calls `e.preventDefault()`, preventing unintended browser navigation. The link text remains visible and accent-color styled. External `https://` links in answers are unaffected by the handler. |
| Answer with a markdown table | `chatMarked.parse()` renders a standard `<table>`; unstyled in Phase 16; acceptable |
| Answer with a blockquote (`>`) | `chatMarked.parse()` renders `<blockquote>`; unstyled in Phase 16; acceptable |
| Very long answer with many list items | Renders as a long scrollable bubble; no truncation |
| `data.answer` is `undefined` or `null` | `data.answer ?? ''` guard in `renderAnswer()` passes `''` to `parseChatMarkdown`; renders empty string |
| Fenced code block with language tag `mermaid` | Renders as `<pre><code class="language-mermaid">` — plain code display, no diagram. `wrapMermaidFences` is never called in the chat context. |
| History replay via the History tab | Calls `showHistoryEntry()` → `renderAnswer()` → same `parseChatMarkdown()` path; identical formatting |

---

## 8. Out of Scope (Phase 16 Boundary)

- Diagram rendering inside chat answers (mermaid / graphviz / d2 — deferred)
- Chat answer copy-as-markdown (deferred)
- Streaming responses (deferred)
- `chatManager.ts` module size cleanup (already 319 lines pre-Phase 16; this phase adds
  ~5 lines; a future SRP split is a separate concern)
- Removing dead-code "Indexing…" state from `chatManager.ts` (noted in Phase 13
  task-list Notes; still deferred)
- Any backend change (`ai-service/`, `server.js`)

---

## 9. Success Metrics

- All four markdown constructs (bold, lists, headings, code) render correctly in a live
  chat session and in a History tab replay (confirmed manually in Task 6)
- `<script>` / `<img onerror>` in answer text are inert (confirmed manually in Task 6)
- `npm run lint`, `npm run type-check`, `npm run build` all clean (Task 5)
- `chatMarkdown.ts` under 30 lines; zero src imports
- Zero changes to `ai-service/`, `server.js`, or `chatHistory.ts`
- `grep -n 'createTextNode' src/chatManager.ts` returns zero results after Phase 16
