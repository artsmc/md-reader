# Phase 19 — AI-Assisted Snippet Editing: Feature Requirement Document

**Date:** 2026-07-08
**Status:** Approved for implementation
**Feature identifier:** `ai-suggest-edit`

---

## 1. Business Objective

md-reader's daily-driver loop is: read a passage → notice it needs work → switch to an external editor to rewrite it. Phase 18 removed one context-switch by making the rendered view directly editable. Phase 19 removes the cognitive load of the edit itself: select a passage, ask the AI to rewrite it, and accept or reject the result before any change touches the document.

This phase wires two already-shipped subsystems — the Phase 1-era copy-selection popover (`copyPopover.ts`) and the Phase 13 AI service (`ai-service/`) — through a new, tools-free snippet-rewriting agent route. No new npm packages are required in either runtime.

---

## 2. Target Users

md-reader is a **single-user local tool**. All requirements target that single user working with local markdown files. The new AI route is loopback-only (`127.0.0.1:4401`), consistent with the existing `/ask` route.

---

## 3. User Stories & Acceptance Criteria

### US-01 — Trigger AI Suggestion from a Selection

> As a user reading a rendered markdown file, I want to select a passage, see a **Suggest edit** button in the existing copy popover, and click it to ask the AI to rewrite the selection.

**Acceptance criteria:**
- The existing copy-selection popover gains a second button labelled **Suggest edit**.
- The button is visible **only** when `viewMode === 'rendered'`; it is hidden (not just disabled) in raw view.
- Clicking the button captures the current DOM Range and selected markdown, then posts to `POST /api/suggest-edit`.
- The popover transitions to a **loading state** ("Generating…") for the duration of the request; the user is not left with a stale UI.
- A click-away while loading does NOT cancel the in-flight request; the suggestion panel appears when the response arrives.

### US-02 — Review and Accept a Suggestion

> As a user who has requested a suggestion, I want to see the AI's rewrite in a preview panel and accept it with one click to replace the original passage in-document.

**Acceptance criteria:**
- On a successful response, a **suggestion panel** (fixed-position overlay, not cursor-following) appears showing the suggested markdown in a read-only `<pre>`.
- The panel shows **Accept** and **Reject** buttons.
- Clicking **Accept**:
  - If the tab is not yet in WYSIWYG edit mode, enters it automatically (`editManager.enterEditMode()`).
  - Parses the suggestion via the existing `marked` UMD global and inserts the resulting HTML into the document at the originally-captured DOM Range (`Range.deleteContents()` + fragment insertion).
  - Marks the file dirty — the Phase 18 Save/Cancel flow then owns persistence; no automatic write occurs.
  - Closes the suggestion panel.
- If the current tab path has changed since the suggestion was requested, **Accept is disabled** and a notice is shown ("Tab changed — cannot apply suggestion"); only Dismiss is available.

### US-03 — Reject a Suggestion

> As a user who has reviewed a suggestion, I want to reject it so the document is left completely unchanged.

**Acceptance criteria:**
- Clicking **Reject**, the panel's close (×) button, or pressing Escape while the panel is open closes the panel.
- The document DOM is unchanged.
- The file's dirty state is unchanged.
- If the user was not in edit mode before the suggestion was requested, they remain out of edit mode after Reject.

### US-04 — AI Service Unavailable

> As a user whose ai-service process is not running, I want a clear inline error rather than a hang or crash.

**Acceptance criteria:**
- `POST /api/suggest-edit` returns `503 { error: 'service_unavailable' }` on ECONNREFUSED — identical pattern to `/api/ask`.
- The suggestion panel shows an error message ("AI service unavailable") with a **Dismiss** button.
- No unhandled rejection; no JavaScript console error.
- All other app features continue working.

### US-05 — Request Timeout

> As a user whose suggestion request exceeds the server timeout, I want a clear error rather than an indefinite spinner.

**Acceptance criteria:**
- `POST /api/suggest-edit` in `server.js` uses `AbortSignal.timeout(30_000)` (30 s).
- On timeout, server returns `503 { error: 'proxy_error' }`.
- Suggestion panel shows "Request timed out" with a Dismiss button.

---

## 4. Explicit Scope Boundaries (Out of Scope)

- **Raw-mode selections** — "Suggest edit" is hidden when `viewMode === 'raw'`. Applying a suggestion into CodeMirror's document model is deferred to a future phase.
- **Model tier selection UI** — the frontend always sends `model: 'cheap'` (claude-3-haiku) in v1; smart-tier selection is a future enhancement.
- **Streaming responses** — the panel waits for the full completion before rendering.
- **Multi-turn or iterative suggestions** — one round-trip per trigger; re-triggering after Reject is the iteration path.
- **Undo past the Phase 18 boundary** — accepted suggestions become part of the dirty WYSIWYG document; undo is limited to the contenteditable undo stack (browser built-in) and the Phase 18 Cancel button (full discard).
- **Ad-hoc or HTML tabs** — the "Suggest edit" button should be suppressed for these tab types (no editable path to apply the result to).

---

## 5. Security Notes

- `POST /api/suggest-edit` is a free-text pass-through — no filesystem access, so `resolveSafe()` is not required for this route.
- The LiteLLM API key stays in ai-service's process environment; the browser never sees it.
- ai-service continues binding `127.0.0.1:4401` only.

---

## 6. Success Metrics

| Metric | Target |
|---|---|
| Suggestion returned and displayed for a valid rendered-view selection | Within 30 s timeout, panel visible with result |
| Accept: dirty flag set, Phase 18 Save persists the change | 100% of accepted suggestions |
| Reject: document DOM unchanged, dirty flag unchanged | 100% |
| AI service down: clean `503` error, no crash or console error | 100% |
| "Suggest edit" hidden in raw view | 100% |
| Tab-change guard: Accept disabled after tab switch during request | 100% |
