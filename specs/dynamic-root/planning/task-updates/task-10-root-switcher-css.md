# Task 10: Add CSS for root switcher button and modal

**Status:** ✅ Complete  
**Agent:** ui-wave2  
**Date:** 2026-07-07  
**File:** `public/style.css`

---

## Gherkin Spec (Acceptance Criteria)

```gherkin
Feature: Root Switcher Button and Modal Styling

  Scenario: Button blends into h1 position visually
    Given the sidebar header is rendered
    Then #root-switcher-btn should look like the original h1 label
      (dim text, uppercase, no button chrome)
    And cursor should be pointer
    And on hover: color brightens to --text and underline appears
    And on focus-visible: cyan outline (--accent) for keyboard navigation

  Scenario: Modal overlays the full viewport when .hidden is removed
    Given #root-modal does NOT have class "hidden"
    Then it covers the full viewport (position: fixed; inset: 0)
    And has semi-transparent dark backdrop (rgba 0,0,0,0.6)
    And z-index 100 — above sidebar (z-5), filter-panel (z-20), tabbar (z-11)
      but below lightbox (z-1000)
    And centers #root-modal-inner card via flexbox
    And #root-modal-inner has card chrome: --bg background, border, 8px radius,
      deep drop shadow
    And #root-input uses monospace font with --accent border on :focus
    And action buttons have focus-visible outlines

  Scenario: Error message is hidden by default and red when visible
    Given #root-error has class "hidden"
    Then #root-error is not visible (display: none)
    When "hidden" class is removed from #root-error
    Then it renders in red (#e06c6c) italic 12px text

  Scenario: Reduced motion preference is respected
    Given @media (prefers-reduced-motion: reduce) is active
    Then all transitions on .root-switcher-btn, #root-cancel, #root-confirm
      are set to none
```

---

## Implementation Summary

All styles appended to `public/style.css` (lines 589–741):

| Selector | What it does |
|---|---|
| `.root-switcher-btn` | Strips button chrome; matches old `#sidebar h1` sizing (14px, 600w, uppercase, dim color); 0.15s color transition |
| `.root-switcher-btn:hover` | `color: var(--text)`, underline, 3px underline-offset |
| `.root-switcher-btn:focus-visible` | 2px `--accent` outline, 3px offset, 2px radius |
| `#root-modal` | `position: fixed; inset: 0; z-index: 100; display: flex; align/justify: center`; backdrop `rgba(0,0,0,0.6)` |
| `#root-modal.hidden` | `display: none` (matches folder-filter-panel and lightbox pattern) |
| `#root-modal-inner` | `background: var(--bg)`, border, 8px radius, `box-shadow: 0 16px 48px rgba(0,0,0,0.5)`, 420px max-width |
| `#root-modal-inner label` | 12px, uppercase, dim, 600w |
| `#root-input` | Monospace (Consolas/Menlo), `--bg-panel` bg, accent border on `:focus` |
| `.root-error` | 12px, italic, `#e06c6c` red, `margin: 0` |
| `#root-error.hidden` | `display: none` |
| `.root-modal-actions` | `display: flex; justify-content: flex-end; gap: 8px` |
| `#root-cancel` | `--bg-panel` bg, border, hover lightens; `focus-visible` outline |
| `#root-confirm` | `--accent` bg, dark text, 600w; hover `brightness(1.1)`; `focus-visible` outline |
| `@media (prefers-reduced-motion)` | Disables all transitions on button + action buttons |

---

## Verification

All CSS selectors verified against `index.html` HTML elements:

- `class="root-switcher-btn"` on `<button id="root-switcher-btn">` ✓
- `id="root-modal"` with initial `class="hidden"` ✓
- `id="root-modal-inner"` ✓
- `for="root-input"` label ✓
- `id="root-input"` ✓
- `class="root-error"` + `id="root-error"` with initial `class="root-error hidden"` ✓
- `class="root-modal-actions"` ✓
- `id="root-cancel"` ✓
- `id="root-confirm"` ✓

Z-index hierarchy respected:
- Sidebar sticky header: `z-index: 5`
- Tabbar: `z-index: 11`
- Toolbar: `z-index: 10`
- Folder filter panel: `z-index: 20`
- **Root modal: `z-index: 100`** ← covers all above ✓
- Lightbox: `z-index: 1000` ← still above modal ✓
- Copy popover: `z-index: 1100`

---

## Git Commit Required

```bash
git -C /home/artsmc/tools/md-reader add public/style.css
git -C /home/artsmc/tools/md-reader commit -m "feat: Add CSS for root switcher button and modal

- .root-switcher-btn: removes button chrome, inherits h1 sizing/case/weight,
  smooth color transition (0.15s ease-out) on hover (underline), focus-visible
  cyan outline for keyboard accessibility
- #root-modal: fixed full-viewport overlay (z-index 100, above sidebar z-5 /
  filter-panel z-20, below lightbox z-1000), flex-centered card; hidden via
  .hidden class matching folder-filter-panel / lightbox pattern
- #root-modal-inner: card with --bg bg, 1px border, 8px radius, 48px shadow
- #root-input: monospace (Consolas/Menlo), --bg-panel bg, accent border focus
- .root-error / #root-error.hidden: red italic 12px text, hidden by default
- #root-cancel / #root-confirm: transitions + focus-visible outlines (a11y)
- @media prefers-reduced-motion: all transitions disabled

Co-Authored-By: ui-wave2 <noreply@anthropic.com>"
```
