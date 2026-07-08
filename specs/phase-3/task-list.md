# Task List — Dir-Picker Polish Pass (md-reader Phase 3)

Affected files: `src/dirPicker.ts` and `public/style.css` only.
No other files require edits.

Agent assignments: **frontend-developer** for TypeScript logic; **ui-developer** for CSS/visual work.
Phases 1–2 must complete before Phase 4. Phase 3 (CSS) can begin after T5.

---

## Phase 1 — Data Model (frontend-developer)

Prerequisite for all TypeScript phases.

- [ ] **T1** Add `PINS_KEY = 'md-reader-dir-pins'` and `NEARBY_FAIL_THRESHOLD = 2` constants at
  the top of `src/dirPicker.ts`, alongside `HISTORY_KEY` and `MAX_RECENT`.
  Ref: TR.md §2. Verify: `npx tsc --noEmit` passes; `npm run lint` has no unused-variable errors.

- [ ] **T2** Add `private _nearbyFailCount: number = 0` and `private _lastNearby: string[] = []`
  fields to the `DirPickerManager` class body.
  Ref: TR.md §2. Verify: `npx tsc --noEmit` passes.

- [ ] **T3** Add `readPins()` and `writePins()` private helpers. Pattern must mirror
  `readHistory()` / `writeHistory()` (lines 280–305) exactly — same silent-catch, same `[]` fallback.
  Ref: TR.md §3. Verify: `npx tsc --noEmit` passes.

---

## Phase 2 — TypeScript Logic (frontend-developer)

Depends on Phase 1.

- [ ] **T4** Update `renderDropdown()` signature to
  `(pinned: string[], recent: string[], nearby: string[], nearbyError?: boolean): void`.
  Update `showRecent()` and both call sites inside `fetchNearby()` to pass `this.readPins()` as the
  first argument. Add deduplication: `recentFiltered = recent.filter(p => !pinned.includes(p))`.
  Ref: TR.md §4.1–4.3. Verify: `npx tsc --noEmit`; no call-site argument-count mismatches.

- [ ] **T5** Change row elements from `<button class="dir-suggestion">` to
  `<div class="dir-suggestion" data-path="…">` with an explicit selection click listener.
  Confirm `querySelectorAll('.dir-suggestion')` in the ArrowUp/ArrowDown/Enter handlers (lines
  70–93) still resolves correctly and Enter still populates the input via `dataset.path`.
  Ref: TR.md §4.4. Verify: manual browser — arrow keys and Enter select a directory correctly.

- [ ] **T6** Implement Pinned section in `renderDropdown()`: render above Recent/Nearby; omit
  entirely when `pinned.length === 0`; group header has class `dir-suggestion-group--pinned`;
  each row has class `dir-suggestion--pinned` and an `is-pinned` pin button.
  Ref: TR.md §4.5. Verify: set `localStorage['md-reader-dir-pins'] = JSON.stringify(['/tmp'])`
  in DevTools, open modal — "Pinned" section appears above "Recent".

- [ ] **T7** Implement Nearby error-state branch in `renderDropdown()`: when `nearbyError === true`,
  render the "Nearby" group header + `<div class="dir-suggestion-error">Could not load
  suggestions</div>` instead of nearby rows. Update the dropdown-visibility guard to include
  `|| nearbyError`.
  Ref: TR.md §4.8–4.9. Verify: call `renderDropdown([], [], [], true)` from DevTools console;
  error message appears inside the open dropdown.

- [ ] **T8** Wire pin button click handlers for all row categories (Pinned, Recent, Nearby):
  `e.stopPropagation()` → toggle in `readPins()` array → `writePins()` → `renderDropdown(…)`.
  Wire remove button click handler for Recent rows:
  `e.stopPropagation()` → filter `readHistory()` → `writeHistory()` → `renderDropdown(…)`.
  Store nearby slice into `this._lastNearby` before each `renderDropdown` call in `fetchNearby()`
  so button handlers can re-render without refetching.
  Ref: TR.md §5.1–5.2. Verify: click pin icon — dropdown stays open, input unchanged, dir moves
  to Pinned. Click × — row disappears, dropdown stays open, input unchanged.

- [ ] **T9** Update `fetchNearby()` failure handling: increment `_nearbyFailCount` in both the
  `if (!res.ok)` branch and the `catch` block; if count < `NEARBY_FAIL_THRESHOLD` call
  `closeDropdown()` (unchanged), else call `renderDropdown(pins, recent, [], true)`.
  On success: `this._nearbyFailCount = 0` before calling `renderDropdown`.
  Ref: TR.md §6. Verify: DevTools → Network → Offline; type a path; first attempt closes dropdown
  silently; second attempt shows "Could not load suggestions" inside the dropdown.

---

## Phase 3 — CSS / Visual (ui-developer)

Depends on T5 (div rows must exist). Can run in parallel with T6–T9.

- [ ] **T10** Add `--dir-pin-accent`, `--dir-recent-accent`, and `--dir-nearby-accent` CSS
  variables to the "Root Dir Dropdown" section of `public/style.css`.
  Ref: TR.md §7.1. Verify: variables resolve in DevTools computed styles panel.

- [ ] **T11** Change `.dir-suggestion` from `display: block` to `display: flex; align-items:
  center`. Add `.dir-suggestion-label` rule (`flex: 1; overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap`). Remove `white-space`, `overflow`, `text-overflow` from `.dir-suggestion`.
  Ref: TR.md §7.2. Verify: long paths still truncate with ellipsis at the dropdown's right edge.

- [ ] **T12** Add `.dir-suggestion--pinned`, `--recent`, `--nearby` left-border accent rules
  (`border-left: 3px solid <var>; padding-left: 7px`).
  Ref: TR.md §7.3. Verify: visual — three categories show distinct left-border colors when all
  sections are populated.

- [ ] **T13** Add `.dir-suggestion-group--pinned`, `--recent`, `--nearby` color rules matching
  their respective accent variables.
  Ref: TR.md §7.4. Verify: group header text color matches the left-border color of its rows.

- [ ] **T14** Add `.dir-suggestion-pin` and `.dir-suggestion-remove` button rules: transparent,
  `opacity: 0`, `transition: opacity 0.1s`. Add hover/active reveal rules for both
  `.dir-suggestion:hover` and `.dir-suggestion.active`. Add `.dir-suggestion-pin.is-pinned` rule
  (`opacity: 1; color: var(--dir-pin-accent)`).
  Ref: TR.md §7.5. Verify: hover a Recent row — both buttons appear; hover away — they disappear;
  a pinned row's pin icon remains visible without hovering.

- [ ] **T15** Add `.dir-suggestion-error` rule (`padding`, italic, `var(--text-dim)`,
  `pointer-events: none`).
  Ref: TR.md §7.6. Verify: error message renders inside the dropdown without hover or focus state.

---

## Phase 4 — Final Verification (frontend-developer)

Depends on all previous phases.

- [ ] **T16** Run full quality gate: `npm run lint` (oxlint), `npx tsc --noEmit`, `npm run build`.
  Fix any errors before marking complete.

- [ ] **T17** Manual browser test checklist (all must pass):
  - Pin a directory; confirm it appears in Pinned, is absent from Recent, and survives a page reload.
  - Unpin; confirm it returns to Recent (if still in history) and the Pinned section disappears when empty.
  - Click × on a Recent row; confirm the row disappears, the dropdown stays open, and other rows are unaffected.
  - Arrow-key to highlight a Recent row, then click its × button; confirm no row is highlighted after re-render.
  - DevTools → Network → Offline; type a path twice; confirm first attempt closes silently, second shows inline error.
  - Go back online; type again; confirm inline error is gone and Nearby results appear normally.
  - Confirm clicking a pin or × button never writes to the input or closes the dropdown.
  - Confirm arrow keys + Enter still select directories correctly after the button → div refactor.
