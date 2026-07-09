# Phase 22 — Continue Writing: Feature Requirement Document

**Date:** 2026-07-09
**Status:** Approved for implementation
**Feature identifier:** `continue-writing`
**Iteration of:** Phase 20 (`suggest-edit-menu`) — formally descoped at that phase; see §2

---

## 1. Background

Phase 20 shipped an AI action menu with 7 presets (Rewrite, Check grammar, Shorter, Descriptive, Detailed, Friendly, Professional) plus a custom instruction input. All 7 presets and custom instructions share one DOM operation: **replace** the selected text with the AI's response (`Range.deleteContents()` + fragment insertion).

"Continue writing" — present in the Notion reference menu that shaped Phase 20's design — was explicitly named out of scope in Phase 20 FRD §3 because it requires a materially different DOM operation: **insert-after-selection**, extending the document rather than replacing text. This is now the only remaining item from the Notion reference menu, and the Phase 20 framework makes it a self-contained follow-up.

---

## 2. Feature Summary

Add **Continue writing** as the 8th item in the AI action menu. When selected, the AI generates a natural continuation of the selected passage (1–3 sentences, same voice and style). **Accept inserts the new content after the selection without modifying the original text.**

---

## 3. User Story and Acceptance Criteria

### US-01 — Continue writing from a selection

> As a user reading a rendered markdown file, I want to select a passage and choose "Continue writing" from the AI action menu so the AI extends my text naturally after the selection — without replacing it.

**Acceptance criteria:**

- **AC-01 Placement:** "Continue writing" is the **first** item in the ungrouped top section of the action menu — before Rewrite and Check grammar, before the MAKE IT and CHANGE TONE TO labeled sections. This mirrors the Notion reference layout that originally shaped Phase 20.
- **AC-02 Trigger flow:** Selecting "Continue writing" enters the same loading → result → Accept/Reject pipeline as every other preset. No new UI states are introduced.
- **AC-03 Accept — insert after:** On Accept, the original selected text is **preserved unchanged**. The AI's continuation is inserted immediately after the end of the selection. The file is marked dirty; the Phase 18 Save/Cancel flow owns persistence.
- **AC-04 Accept — enter edit mode:** If the tab is not in WYSIWYG edit mode, Accept enters it automatically (same rule as all other presets).
- **AC-05 Tab-change guard:** If the active tab changed since the suggestion was requested, Accept is disabled and a notice is shown ("Tab changed — cannot apply suggestion") — identical to all other presets.
- **AC-06 Reject/Dismiss:** Reject, ×, or Escape closes the panel; document DOM and dirty state are both unchanged. If the user was not in edit mode before triggering, they remain out of edit mode after Reject.
- **AC-07 Error states:** All Phase 19/20 error states (AI service unavailable, request timeout) apply identically.
- **AC-08 Custom instruction mode:** The custom-instruction input always operates in replace mode. No UI exists for requesting continue-mode via a custom instruction in v1; this is an explicit scope boundary, not an oversight.

---

## 4. Explicit Scope Boundaries (Out of Scope)

- **Continue mode for custom instructions** — requires a UI affordance not designed in this phase.
- **Raw-mode selections** — trigger button hidden in raw view (inherited Phase 19 rule, unchanged).
- **Model tier selection** — always `cheap` (claude-3-haiku); smart-tier selection is future work.
- **Streaming** — full completion only; no SSE streaming UI.
- **AI service or schema changes** — the backend receives an instruction string like any other preset; the entire replace-vs-continue decision lives in the frontend.

---

## 5. Edge Cases

| Edge case | Specified behavior |
|---|---|
| Selection ends mid-paragraph | Continuation is inserted as block-level HTML (via `marked.parse()` — see TR.md §4.4). This may introduce a paragraph break at the insertion point; acceptable for v1 and noted as a known quirk. |
| Selection at the very end of the document | `range.collapse(false)` positions at the document's last character; fragment insertion appends normally. No special handling required. |
| AI continuation includes the original text verbatim | The instruction string explicitly says "do not repeat any part of the original." If it occurs despite the instruction, Reject and retry. |
| Tab change between trigger and Accept | Accept is disabled; notice shown. Inherited from Phase 19 — no new handling. |
| Empty or whitespace-only suggestion returned | Panel shows the raw empty content; Accept inserts nothing visible. AI quality issue, not a spec failure. |

---

## 6. Success Metrics

| Metric | Target |
|---|---|
| "Continue writing" visible as first item in ungrouped menu section | 100% |
| Accept: original text preserved, continuation inserted after | 100% |
| Accept: file marked dirty; Phase 18 Save persists appended content | 100% |
| Reject: document DOM unchanged, dirty state unchanged | 100% |
| Tab-change guard fires correctly for continue-mode suggestions | 100% |
| All Phase 19/20 ACs still pass (all other presets, error states, Escape chain) | 100% |
| Custom instructions remain in replace mode | 100% |
