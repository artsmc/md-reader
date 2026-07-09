# Phase 20 — AI Action Menu: Feature Requirement Document

**Date:** 2026-07-08
**Status:** Approved for implementation
**Feature identifier:** `suggest-edit-menu`
**Iteration of:** Phase 19 (`ai-suggest-edit`) — shipped same session, no external consumers

---

## 1. Background and User Feedback

Phase 19 shipped a single "Suggest edit" button in the copy popover that fires a generic rewrite request. Direct user feedback after testing:

> "The button is not very clear, I'm looking for a set of AI options"
> "Even an input box where I can type up what I want"

This phase replaces the single fixed action with a structured action menu, using Notion's AI text-selection menu as the **literal structural reference** — replicate its actual shape, not a reinvented layout:
- An icon + dropdown-chevron trigger button (replaces the plain text button)
- Ungrouped top actions: Rewrite, Check grammar
- A **MAKE IT** labeled section: Shorter, Descriptive, Detailed
- A **CHANGE TONE TO** labeled section: Friendly, Professional
- A free-text custom-instruction input at the bottom (Enter or send button to submit)

The entire existing result-panel pipeline (loading state → suggestion preview → Accept/Reject → DOM insertion → dirty flag) is **preserved as-is** from Phase 19. Only the trigger path changes.

---

## 2. User Stories and Acceptance Criteria

### US-01 — Open the AI action menu from a selection

> As a user who has selected text in rendered view, I want to click an AI icon+chevron button in the copy popover and see a structured action menu appear, so I can choose what kind of edit to make.

**Acceptance criteria:**
- The plain "Suggest edit" text button is replaced with an icon+chevron trigger (label: "✦ AI edits ▾" or equivalent).
- Clicking the trigger closes the copy popover and opens the action menu anchored near the selection.
- The trigger button is hidden (not merely disabled) when `viewMode !== 'rendered'` — same rule as Phase 19.
- The menu is hidden for ad-hoc and HTML tab types (same exclusion as Phase 19's suggest button).

### US-02 — Execute a preset AI action

> As a user with the action menu open, I want to click a preset item (Rewrite, Check grammar, Shorter, Descriptive, Detailed, Friendly, Professional) and have that specific edit type applied to my selection.

**Acceptance criteria:**
- Each of the 7 preset items maps to a distinct, predefined instruction string (see TR.md §5).
- Clicking any preset closes the menu and enters the existing Phase 19 loading → result → Accept/Reject flow.
- The suggestion panel behavior (result preview, Accept DOM insertion, Reject/Dismiss, error states) is unchanged from Phase 19 FRD US-02 through US-05.

### US-03 — Execute a custom instruction

> As a user who wants a specific edit not covered by the presets, I want to type a free-text instruction and submit it, so the AI follows my exact direction.

**Acceptance criteria:**
- A text `<input>` is present at the bottom of the menu with placeholder "Custom instruction…".
- Pressing **Enter** on a non-empty input submits the typed text as the instruction and closes the menu.
- Clicking the **send button** (↵ icon) on a non-empty input does the same.
- Pressing Enter or clicking send on an **empty input** is a no-op (no request fired, menu stays open).
- Input is capped at **500 characters** (prevents prompt ballooning; `maxlength` attribute).
- The input is cleared when the menu closes by any means.

### US-04 — Dismiss the menu without taking action

> As a user who opened the menu by mistake, I want to close it without firing any request.

**Acceptance criteria:**
- Clicking anywhere outside the menu closes it; no request is fired.
- Pressing **Escape** while the menu is open closes it (handled via app.ts Escape priority chain — `suggestMenuManager` checked before `suggestEditManager`).
- The document DOM and dirty state are unchanged after dismiss.

---

## 3. Explicit Scope Decision: "Continue writing" Descoped from v1

**Continue writing is explicitly out of scope for Phase 20.**

Reason: "Continue writing" requires a fundamentally different DOM manipulation path — insert-after-selection rather than replace-in-place (`Range.deleteContents()` + fragment) — plus different Accept logic and a different prompt framing ("extend" rather than "rewrite"). This is non-trivial additional scope relative to the other preset actions, all of which reuse the existing Replace pipeline identically. It is formally named a **Phase 21 follow-up** to be implemented in isolation once the menu framework from this phase ships.

---

## 4. Out of Scope (Inherited from Phase 19 + New)

- **Continue writing** — descoped as above.
- **Raw-mode selections** — trigger button hidden in raw view; applying to CodeMirror model is future work.
- **Model tier selection** — always `cheap` (claude-3-haiku) in v1.
- **Streaming responses** — full completion only.
- **Tone submenus** (Notion's "Choose a tone" nested chevron) — flat list only in v1; nested submenus are a future enhancement.
- **Menu persistence/history** — no memory of last-used action between sessions.

---

## 5. Security Notes

All Phase 19 security properties are preserved:
- `POST /api/suggest-edit` is still a free-text pass-through — no filesystem access.
- The `instruction` field added to the request body is forwarded to ai-service; it is a prompt-construction input, not a filesystem path, so `resolveSafe()` is not relevant.
- LiteLLM API key stays in ai-service's process environment; the browser never sees it.
- The 500-character cap on custom instructions is the only new server-side input constraint added.

---

## 6. Success Metrics

| Metric | Target |
|---|---|
| All 7 preset actions produce suggestions (valid rendered-view selection) | 100% |
| Custom instruction (non-empty) produces a suggestion | 100% |
| Empty custom input: menu stays open, no request fired | 100% |
| Menu closes on outside-click | 100% |
| Menu closes on Escape | 100% |
| All Phase 19 AC still pass (Accept, Reject, error states, tab-change guard) | 100% |
| Trigger button hidden in raw view | 100% |
