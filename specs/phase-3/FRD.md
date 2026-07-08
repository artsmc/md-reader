# FRD — Dir-Picker Polish Pass (md-reader Phase 3)

## 1. Feature Overview

Phase 2 shipped a working autocomplete dropdown for the root-directory modal: recent directories
(localStorage) and nearby directories (server) are merged under separate group headers. Four gaps
remain in the shipped implementation:

- No way to keep a frequently-used directory accessible once it is bumped out of the 10-entry
  Recent cap.
- No way to remove a single stale entry from history without wiping the whole list.
- Silent failures: when `/api/nearby-dirs` keeps returning errors, the UI closes the dropdown
  with no feedback and looks broken to the user.
- Category distinction relies solely on small uppercase group-header text; once a third "Pinned"
  section is added, visual scanning becomes harder.

Phase 3 is an additive polish pass. All changes are confined to `src/dirPicker.ts` and
`public/style.css`. No new backend endpoints, npm packages, or public API surface changes are
introduced. The four public methods — `init`, `recordSelection`, `isDropdownOpen`, `closeDropdown`,
`reset` — remain unchanged.

---

## 2. User Stories

**US-1 — Pin a Directory**
As a user who navigates to the same project root repeatedly, I can pin a directory from the dropdown
so it is always visible at the top of the list, even after being bumped out of the 10-entry Recent
cap or evicted by a history clear.

**US-2 — Remove a Single Recent Entry**
As a user who moved or deleted a project directory, I can remove just that entry from my Recent list
without clearing all history or closing the dropdown, so I keep the rest of my history intact.

**US-3 — Inline Error Feedback for Nearby Fetch**
As a user who types a path while the server is unavailable, I can see an inline "Could not load
suggestions" message after repeated failures, so the UI does not appear broken or unresponsive.

**US-4 — Visual Category Distinction**
As a user scanning the dropdown, I can tell Pinned, Recent, and Nearby entries apart at a glance
without relying on small header text, even when the list is long or scrolled.

---

## 3. Acceptance Criteria

### US-1 — Pin / Unpin

- AC-1.1: A pin icon button is revealed on hover over any suggestion row in any category (Pinned,
  Recent, Nearby).
- AC-1.2: Clicking the pin icon on an unpinned row pins the directory. The dropdown re-renders
  immediately with the item in the "Pinned" section at the top. The dropdown does NOT close and the
  input value does NOT change.
- AC-1.3: Clicking the pin icon on an already-pinned row unpins it. The "Pinned" section updates
  immediately. The dropdown does NOT close.
- AC-1.4: Pinned directories are stored in a separate localStorage key (`md-reader-dir-pins`,
  shape `string[]`, most-recently-pinned first). They persist across sessions and page reloads.
- AC-1.5: Pinned directories are excluded from the rendered Recent list to avoid duplicate rows.
  The underlying history `string[]` is not modified; only the rendered output deduplicates.
- AC-1.6: The "Pinned" section renders above "Recent" and "Nearby". When no directories are pinned
  the section is omitted entirely; no empty placeholder is shown.
- AC-1.7: There is no hard cap on the number of pinned directories.
- AC-1.8: Pinned directories are NOT subject to the `MAX_RECENT` (10-entry) cap.

### US-2 — Per-Entry Removal

- AC-2.1: A remove (×) button is revealed on hover over every "Recent" row only. Pinned rows and
  Nearby rows do not show a remove button.
- AC-2.2: Clicking × removes that single entry from localStorage history. The dropdown re-renders
  immediately without closing. The input value does NOT change.
- AC-2.3: Clicking × does NOT trigger the row's selection handler. `event.stopPropagation()` is
  called on the button's click event before any state mutation.
- AC-2.4: If the removed row was the currently keyboard-highlighted item, `_activeIndex` resets to
  -1 after re-render (this is already guaranteed because `renderDropdown` always resets
  `_activeIndex` to -1 on rebuild).
- AC-2.5: Removing the last Recent entry hides the "Recent" section. Pinned and Nearby sections,
  and any active error message, are unaffected.

### US-3 — Inline Error State

- AC-3.1: `DirPickerManager` tracks consecutive `fetchNearby` failures in a private
  `_nearbyFailCount: number` field, initialised to 0.
- AC-3.2: A failure is any non-2xx HTTP response or a caught network/parse exception inside
  `fetchNearby`.
- AC-3.3: On the first consecutive failure (count reaches 1) the current behavior is preserved:
  the dropdown closes silently.
- AC-3.4: On the second or subsequent consecutive failure (count >= `NEARBY_FAIL_THRESHOLD = 2`)
  an inline "Could not load suggestions" message renders inside the dropdown in place of the Nearby
  section. The dropdown does NOT close.
- AC-3.5: The error message element has class `dir-suggestion-error`. It is not focusable and is
  not a `.dir-suggestion` item, so keyboard navigation skips it entirely.
- AC-3.6: On the next successful `fetchNearby` call, `_nearbyFailCount` resets to 0 and the normal
  Nearby section renders, replacing the error message.

### US-4 — Visual Category Distinction

- AC-4.1: Each suggestion row carries a 3 px left-border colored by category: amber for Pinned,
  blue (`var(--accent)`) for Recent, teal for Nearby.
- AC-4.2: Each group header label color matches its category accent color.
- AC-4.3: The distinction is visible in the current dark theme without requiring separate
  light-theme overrides.

---

## 4. Edge Cases and Error Scenarios

| Scenario | Expected Behavior |
|---|---|
| Rapid pin → unpin → pin of the same dir | Each toggle writes to localStorage synchronously; final state reflects the last click. No race condition. |
| Keyboard-highlighted row is pinned via its pin button | Row moves to Pinned section; `_activeIndex` resets to -1 (renderDropdown rebuild); no item is highlighted after re-render. |
| Keyboard-highlighted Recent row is removed via × | Row is removed; `_activeIndex` resets to -1 (AC-2.4). |
| Pin a dir that is still in Recent history | Dir appears in Pinned section only; excluded from rendered Recent (AC-1.5). Underlying history array is unchanged. |
| Unpin a dir that is still in Recent history | Dir moves back into the rendered Recent section on next re-render. |
| `fetchNearby` succeeds after inline error was showing | `_nearbyFailCount` resets to 0; Nearby section renders normally; error message is gone. |
| `localStorage` unavailable for pins | `readPins()` returns `[]`; `writePins()` swallows the error. Pins do not persist but the UI renders without crashing. |
| Empty dropdown (zero pinned, zero recent, zero nearby, no error) | Dropdown remains hidden. No empty-section placeholders are shown. |
| Dropdown re-opens after all Recent entries removed | Shows Pinned section if pins exist; no Recent section; no crash. |
| `fetchNearby` generation counter fires on stale response | Existing guard (`generation !== this._generation`) discards the response before any fail-count mutation. |

---

## 5. Success Metrics

- All four refinements pass manual browser verification: pin/unpin, per-entry remove, inline error
  display after two failures, and distinct left-border colors per category.
- Zero new event-propagation bugs: clicking a pin or × button never populates the input field or
  closes the dropdown unexpectedly.
- `npm run lint` (oxlint), `npx tsc --noEmit`, and `npm run build` all exit 0 with no new errors
  or warnings.
- Public API of `DirPickerManager` (`init`, `recordSelection`, `isDropdownOpen`, `closeDropdown`,
  `reset`) is unchanged; `app.ts` requires no edits.
