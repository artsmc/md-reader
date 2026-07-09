# Phase 22 — Continue Writing: Task List

**Feature:** `continue-writing`
**Spec docs:** `specs/phase-22/FRD.md`, `specs/phase-22/TR.md`
**Target files:** `src/suggestMenu.ts`, `src/suggestEdit.ts`, `src/app.ts`

> **Sequencing note:** All three target files touch the same `onSelect` callback
> contract. Complete Phase A (menu) and Phase B (accept logic) before Phase C
> (wiring) — `app.ts` will fail `type-check` after Task 3 until Task 6 is also done.
> Do not parallelize across phases.

---

## Phase A — Data model and menu changes (`src/suggestMenu.ts`)

### Task 1 — Export `SuggestMode` type and update PRESETS shape
**File:** `src/suggestMenu.ts` | **Size:** Small

- Add `export type SuggestMode = 'replace' | 'continue'` near the top of the file
- Change `const PRESETS: Record<string, string>` to `Record<string, { instruction: string; mode: SuggestMode }>`
- Wrap all 7 existing preset values as `{ instruction: "...", mode: 'replace' }`
- Add `continue` entry: `{ instruction: "<TR.md §6 string>", mode: 'continue' }`

**References:** TR.md §2, §3.1, §6

---

### Task 2 — Add "Continue writing" to SECTIONS and update menu construction loop
**File:** `src/suggestMenu.ts` | **Size:** Small

- Add `["continue", "Continue writing"]` as the **first** item in SECTIONS's null-label array
- In `_ensureMenu()` item-construction loop:
  - `btn.dataset.instruction = PRESETS[action].instruction` (was `.instruction` directly on the string)
  - Click handler: `this._submit(PRESETS[action].instruction, PRESETS[action].mode)`

**References:** TR.md §3.2, §3.4
**Verify:** Menu renders 8 items; "Continue writing" is first; existing 7 items present and in original order

---

### Task 3 — Update `SuggestMenuCallbacks.onSelect` signature and `_submit()`
**File:** `src/suggestMenu.ts` | **Size:** Small

- Change `onSelect` in `SuggestMenuCallbacks`: `(instruction: string, mode: SuggestMode) => void`
- Change `_submit(instruction: string)` to `_submit(instruction: string, mode: SuggestMode)`
- Update `_submit` body: `this._currentCallbacks.onSelect(trimmed, mode)`
- Custom input submit calls: `this._submit(input.value, 'replace')`

**References:** TR.md §3.3, §3.4
**Note:** `app.ts` will fail `type-check` at this point until Task 6 — expected; proceed.

---

## Phase B — Accept logic change (`src/suggestEdit.ts`)

### Task 4 — Add local `SuggestMode` type and thread through `trigger()` and `_showResult()`
**File:** `src/suggestEdit.ts` | **Size:** Small

- Add local `type SuggestMode = 'replace' | 'continue'` (no import — module stays standalone)
- Add `mode: SuggestMode` as 5th parameter of `trigger()`
- Thread `mode` to `_showResult()` call inside `trigger()`
- Add `mode: SuggestMode` as 4th parameter of `_showResult()`; thread to `applyAccept()` in the Accept button closure

**References:** TR.md §4.1, §4.2, §4.3

---

### Task 5 — Implement mode-aware `applyAccept()`
**File:** `src/suggestEdit.ts` | **Size:** Small

- Add `mode: SuggestMode` as 4th parameter of `applyAccept()`
- Replace unconditional `range.deleteContents()` with:
  ```ts
  if (mode === 'replace') {
    range.deleteContents();
  } else {
    range.collapse(false);
  }
  ```
- All other `applyAccept()` logic (tab-change guard, `enterEditMode`, `marked.parse`, fragment insertion, `markDirty`, `closePanel`) is unchanged

**References:** TR.md §4.4
**Verify:** `npm run type-check` on this file in isolation — no errors from `suggestEdit.ts` itself

---

## Phase C — Wiring (`src/app.ts`)

### Task 6 — Thread `mode` through the `onSelect` callback
**File:** `src/app.ts` | **Size:** Small

- In the `SuggestMenuManager.open()` call, update `onSelect`:
  ```ts
  onSelect: (instruction, mode) =>
    void suggestEditManager.trigger(snippet, range, path, instruction, mode),
  ```

**References:** TR.md §5
**Verify:** `npm run type-check` — all three modified files compile cleanly

---

## Phase D — Quality gate

### Task 7 — Full quality gate
**Files:** All modified files

- `npm run lint` — clean
- `npm run type-check` — clean
- `npm run build` — clean

---

### Task 8 — Manual browser validation
**References:** FRD.md §3 (all ACs), §5 (edge cases)

- Open menu → "Continue writing" is the first item, ungrouped, above Rewrite
- Select a mid-document passage → Continue writing → Accept: original text intact, continuation appended after; file dirty
- Select last paragraph → Continue writing → Accept: continuation appended at document end
- Reject after continue-mode suggestion: document unchanged, no dirty flag
- Trigger → switch tab → Accept shows "Tab changed" notice (disabled)
- All 7 existing presets still replace as before; custom instruction still replaces
- Escape priority chain: menu closes before panel; panel closes before other Escape handlers

**Status: Done.** Verified live against a running dev server (`agent-browser`), with `window.fetch` stubbed for `/api/suggest-edit` since the LiteLLM sandbox was unreachable from this environment (DNS resolution failure for `litellm-sandbox.piee-dev.co` — pre-existing infra issue, unrelated to this phase). Confirmed AC-01 (placement), AC-02 (trigger/loading/result pipeline), AC-04 (auto-enters edit mode), AC-06 (Dismiss/Reject leaves DOM unchanged). AC-05/AC-07/AC-08 verified by code inspection only (unchanged Phase 19/20 logic paths).

**Bug found and fixed during this verification:** the originally-specified `applyAccept()` (TR.md §4.4, initial version) nested the inserted `<p>` inside the original `<p>` for the ordinary case of a whole-paragraph selection — not just the narrow mid-paragraph edge case the FRD anticipated. Fixed by inserting the fragment as a sibling after the nearest block ancestor instead of at the raw collapsed range point. See TR.md §4.4 for the revised code and rationale. Quality gate (lint/type-check/build) re-run clean after the fix.
