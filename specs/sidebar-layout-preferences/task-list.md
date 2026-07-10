# Sidebar Layout Preferences: Task List

**Feature:** `sidebar-layout-preferences`
**Spec docs:** `specs/sidebar-layout-preferences/FRD.md`, `specs/sidebar-layout-preferences/TR.md`
**Target files:** `src/store.ts`, `src/storePersistence.ts`, `src/sectionRegistry.ts` (new),
`src/secondaryColumn.ts` (new), `src/app.ts`, `index.html`, `public/style.css`

> **Prerequisite:** The `tanstack-store-migration` spec must be fully merged (quality gate
> passed, `src/state.ts` deleted) before implementing any task in this list. `src/state.ts`
> no longer exists; all state operations use `appStore` from `src/store.ts` and
> `storePersistence.ts`.
>
> **Sequencing note:** Tasks 1–2 (schema update) must complete before Task 3 (registry)
> because the registry imports `SidebarLayoutState` and `defaultSidebarLayout` from
> `sectionRegistry.ts`, which `store.ts` will import back. Tasks 3–5 (registry module)
> must complete before Task 10 (app.ts wiring) because wiring registers sections via the
> new class. Tasks 6–7 (secondary column) must also complete before Task 10. CSS (Task 9)
> and HTML (Task 8) can be done in parallel with Tasks 3–6 but must be present before
> manual browser validation (Task 12).

---

## Phase A — State schema extension (`src/store.ts` + `src/storePersistence.ts`)

### Task 1 — Export new layout types from `src/sectionRegistry.ts` and update `src/store.ts`
**Files:** `src/sectionRegistry.ts` (create), `src/store.ts` | **Size:** Small

- Create `src/sectionRegistry.ts` with only the type exports and default factory for this task:
  `SectionColumn`, `SectionLayout`, `SidebarLayoutState`, and the `defaultSidebarLayout()` function
  (see TR.md §2.1 and §2.4 for the exact shape and default values).
- In `src/store.ts`:
  - Add `import { SidebarLayoutState, defaultSidebarLayout } from './sectionRegistry'`
  - Replace the `SidebarLayoutPlaceholder` type alias with the proper `SidebarLayoutState` type
    (remove the old `type SidebarLayoutPlaceholder = Record<string, unknown>` line)
  - Update `AppState.sidebarLayout` field type from `SidebarLayoutPlaceholder | null` to
    `SidebarLayoutState | null`
  - Update `PersistedState.sidebarLayout` field type to `SidebarLayoutState | null`
  - Update `createDefaultState()`: change `sidebarLayout: null` to `sidebarLayout: defaultSidebarLayout()`
- If `npm run type-check` reports a circular dependency between `store.ts` and
  `sectionRegistry.ts`, extract the shared types to a new `src/layoutTypes.ts` leaf module
  (no src/ imports), import from there in both `store.ts` and `sectionRegistry.ts`

**References:** TR.md §2.1–§2.4
**Verify:** `npm run type-check` — no errors from `store.ts` or `sectionRegistry.ts`

---

### Task 2 — Update `storePersistence.ts` hydration for `sidebarLayout`
**File:** `src/storePersistence.ts` | **Size:** Small

- In `hydrateFromLocalStorage()`: replace the current `sidebarLayout: persisted.sidebarLayout ?? null`
  line with the clamped restoration (see TR.md §2.6 — if `secondaryColumnWidth` is falsy or 0,
  substitute 280 as default):
  ```typescript
  sidebarLayout: persisted.sidebarLayout
    ? {
        ...persisted.sidebarLayout,
        secondaryColumnWidth: persisted.sidebarLayout.secondaryColumnWidth > 0
          ? persisted.sidebarLayout.secondaryColumnWidth
          : 280,
      }
    : defaultSidebarLayout(),
  ```
- Import `defaultSidebarLayout` from `./sectionRegistry` in `storePersistence.ts`
  (or from `./layoutTypes` if the cycle-avoidance approach was used in Task 1)
- The `writePersisted()` function already serializes `sidebarLayout: state.sidebarLayout` —
  confirm it compiles without changes after the type update in Task 1

**References:** TR.md §2.5–§2.6
**Verify:** Open browser console after a reload; confirm
`JSON.parse(localStorage.getItem('md-reader-state'))` includes a `sidebarLayout` key with
the default three sections in primary column and `secondaryColumnWidth: 280`.

---

## Phase B — Registry module (`src/sectionRegistry.ts`)

### Task 3 — Implement `SectionRegistryManager` skeleton and `applyLayout()`
**File:** `src/sectionRegistry.ts` | **Size:** Medium

- Flesh out `sectionRegistry.ts` with the `SectionDefinition` interface and `SectionRegistryManager`
  class (constructor, `register()`, `applyLayout()`, `onLayoutChange` callback).
- `register()`: create the `.sidebar-section` wrapper with `.section-header`, `.section-drag-handle`
  (`draggable="true"`), and `.section-title`; append `def.element` into wrapper; store wrapper in
  internal `Map<id, HTMLElement>`; call `applyLayout()`.
- `applyLayout()`: read `appStore.state.sidebarLayout`, sort by column + order, re-append all
  known wrappers into `primaryContainer` or `secondaryContainer` in order (see TR.md §3.3).
  Unknown `id`s in persisted state are ignored; unrecognized registered sections (not in persisted
  layout) default to primary, appended last.
- Constructor no longer takes a `StateManager` argument — uses `appStore` directly

**References:** TR.md §3.1–§3.3
**Verify:** Temporarily register a dummy section in `app.ts` and confirm its wrapper appears
in `.sections-primary` in the DOM.

---

### Task 4 — Implement drag-to-reorder (intra-column DnD)
**File:** `src/sectionRegistry.ts` | **Size:** Medium

- In `register()`, after creating the wrapper, attach `dragstart` on `.section-drag-handle`
  and `dragover` + `drop` + `dragend` on the wrapper element.
- `dragstart`: set `dataTransfer.setData('text/plain', def.id)`, `effectAllowed = 'move'`,
  store `this._draggedId`.
- `dragover`: call `e.preventDefault()`, compute mid-Y, add `drop-above` or `drop-below`
  class to the wrapper, clear those classes from all other wrappers.
- `drop` on a section wrapper: prevent default, **call `e.stopPropagation()`** (the wrapper is a
  DOM child of `primaryContainer`/`secondaryContainer`, so without this the drop also bubbles to
  the container-level cross-column handler from Task 5 and corrupts sibling order), compute
  above/below, recompute `order` values for all sections in the same column (insert dragged
  before or after target):
  ```typescript
  appStore.setState(s => ({ ...s, sidebarLayout: newLayout }));
  applyLayout();
  onLayoutChange?.(appStore.state.sidebarLayout!);
  ```
  No explicit persist call — automatic via subscription.
- `dragend`: clear `_draggedId`; remove all `drop-above`/`drop-below` classes.

**References:** TR.md §3.4
**Verify:** Drag the Outline handle above Files — Outline appears above Files in sidebar;
persisted `sidebarLayout.sections` reflects the new order after reload.

---

### Task 5 — Implement drag-to-pop-out (cross-column DnD)
**File:** `src/sectionRegistry.ts` | **Size:** Medium

- In the constructor, attach `dragover` and `drop` on both `primaryContainer` and `secondaryContainer`.
- `dragover` on a container: prevent default, add `.drop-target-active`; remove it from the
  other container.
- `drop` on `secondaryContainer`: move the dragged section to `column: 'secondary'`,
  `order: (max secondary order) + 1`; renumber primary sections;
  `appStore.setState(s => ({ ...s, sidebarLayout: newLayout }))`;
  call `applyLayout()` and `onLayoutChange`.
- `drop` on `primaryContainer`: move from secondary to primary at the end; renumber secondary;
  same state update pattern.
- `dragend` (already wired in Task 4): also remove `.drop-target-active` from both containers.

**References:** TR.md §3.4 (cross-column drop events), FRD.md §4.2
**Verify:** Drag Backlinks handle into the secondary column area — secondary column becomes
visible (via `onLayoutChange` in app.ts wiring from Task 10) and Backlinks wrapper appears
inside it. Drag it back to primary — secondary column hides.

---

## Phase C — Secondary column module (`src/secondaryColumn.ts`)

### Task 6 — Implement `SecondaryColumnManager`: visibility, collapse toggle, and header
**File:** `src/secondaryColumn.ts` (create) | **Size:** Small

- Create `SecondaryColumnManager` class with constructor `(columnEl, dividerEl, onWidthChange, onCollapsedChange)`.
- In constructor, create and append the `.secondary-column-header` with
  `#secondary-column-collapse-btn` into `columnEl`.
- Implement `show(widthPx, collapsed)`: remove `hidden` from `columnEl` and `dividerEl`;
  apply `secondary-collapsed` class if `collapsed`. **Only set `columnEl.style.width = widthPx + 'px'`
  when `collapsed` is false** — if `collapsed` is true, leave inline `style.width` unset so the
  `.secondary-collapsed` CSS rule (`width: 28px`) applies. Setting inline width unconditionally
  would win over the class and break a persisted collapsed layout on reload (see TR.md §4.1).
- Implement `hide()`: add `hidden` to `columnEl` and `dividerEl`; clear `style.width`.
- Implement `setCollapsed(collapsed)` and the collapse button click handler (see TR.md §4.3).
- Implement `isVisible()`.

**References:** TR.md §4.1, §4.3

---

### Task 7 — Implement resize divider (pointer-delta drag)
**File:** `src/secondaryColumn.ts` | **Size:** Small

- In constructor (or `show()`), attach `pointerdown` on `dividerEl` to start a resize drag.
- Use `setPointerCapture` + `pointermove` + `pointerup` pattern (see TR.md §4.2 for the full
  implementation).
- Clamp new width to `[120, window.innerWidth * 0.5]`.
- On `pointerup`, call `onWidthChange(columnEl.offsetWidth)`.
- Add and remove `.resizing` class on `dividerEl` during the drag (for the CSS highlight).

**References:** TR.md §4.2
**Verify:** Drag the divider right and left — secondary column width changes smoothly;
releasing commits and persists the width (check localStorage after drag).

---

## Phase D — HTML and CSS

### Task 8 — Update `index.html` with new elements
**File:** `index.html` | **Size:** Small

- Add `<div id="sections-primary" class="sections-primary"></div>` inside `#sidebar`,
  after `#content-matches` and before the closing `</div>` of `#sidebar`.
  
  **Important:** Keep `<div id="tree"></div>` in place in the HTML. The registry's
  `register()` call in `app.ts` will move it (via standard DOM `appendChild` move semantics)
  into the `.sidebar-section` wrapper inside `#sections-primary`. Removing it from HTML
  would break `requireEl('tree')` at the top of `app.ts`.

- **Layout order correction (2026-07-10, applied post-hoc after Task 8 originally landed):**
  the secondary column is the rightmost (tertiary) panel, not sandwiched between `#sidebar`
  and `#main`. Add these two elements as the LAST two children of `#layout`, immediately
  after the closing `</div>` of `#main`:
  ```html
  <div id="column-divider" class="hidden"></div>
  <div id="secondary-column" class="hidden"></div>
  ```
  DOM order = visual order (`#layout` is `display:flex`), so left-to-right is
  `#sidebar` → `#main` → `#column-divider` → `#secondary-column`.

**References:** TR.md §5, §7.2

---

### Task 9 — Add CSS for sections, drop indicators, secondary column, divider, and collapse button
**File:** `public/style.css` | **Size:** Small

Add all CSS rules from TR.md §6.1–§6.5 (layout adjustments for `#secondary-column`,
`#column-divider`, `.sidebar-section`, `.section-header`, `.section-drag-handle`,
`.section-title`, drop indicator pseudo-elements, `.drop-target-active`, secondary column
header and collapse button, optional `.section-drag-ghost`).

**References:** TR.md §6
**Verify:** CSS classes render correctly in the browser with no visual regressions on the
existing sidebar appearance.

---

## Phase E — App.ts wiring

### Task 10 — Wire registry and secondary column into `app.ts`
**File:** `src/app.ts` | **Size:** Medium

- Add imports for `SectionRegistryManager`, `defaultSidebarLayout`, and `SecondaryColumnManager`
  (see TR.md §7.1). `appStore` is already imported.
- Add `requireEl` calls for `sections-primary`, `column-divider`, `secondary-column`.
- Instantiate `SecondaryColumnManager` and `SectionRegistryManager` (see TR.md §7.3 for
  full constructor arguments and `onLayoutChange` callback implementation). Note: no
  `state.persist()` calls in the callbacks — persistence is automatic.
- Replace the two `sidebarEl.appendChild(outlinePanelEl)` and
  `sidebarEl.appendChild(backlinksPanelEl)` calls with `registry.register(...)` calls for
  `outline` and `backlinks` sections.
- Register the `files` section using `treeEl` (already acquired by `requireEl('tree')`
  at the top of `app.ts`).
- Apply persisted secondary column visibility state on startup (see TR.md §7.5).
- Verify the existing outline and backlinks toolbar toggle buttons still work (TR.md §7.6
  — no change needed to those handlers, just confirm).

**References:** TR.md §7.1–§7.6
**Note:** After this task, `npm run type-check` must pass. The registry's `applyLayout()`
call during `register()` will place the `#tree`, outline, and backlinks wrappers into
`#sections-primary` in persisted order. Confirm the sidebar renders correctly before
proceeding to the quality gate.

---

## Phase F — Quality gate and validation

### Task 11 — Full quality gate
**Files:** All modified files | **Size:** Small

- `npm run lint` — clean
- `npm run type-check` — clean
- `npm run build` — clean

---

### Task 12 — Manual browser validation
**References:** FRD.md §6 (all ACs), FRD.md §7 (edge cases)

- **AC-01:** All three section headers show drag handle icons.
- **AC-02:** Drag Outline handle above Files → Outline repositions; drop indicator appears
  during drag; reloading preserves new order.
- **AC-03:** Drag Backlinks into secondary column area → secondary column appears; Backlinks
  renders inside it.
- **AC-04:** With two sections in secondary column, drag between them to reorder → reorder persists.
- **AC-05:** Drag a section from secondary back to primary → secondary column hides when
  last section is removed.
- **AC-06:** Drag resize divider → width changes; reload → width restored.
- **AC-07:** Collapse toggle → section content hides; expand → content and width restored;
  column assignment unchanged.
- **AC-08:** Remove last section from secondary → secondary column strip disappears entirely.
- **AC-09:** Reload with non-default layout → sections appear in correct columns and order
  without visible flash.
- **AC-10:** Register a temporary 4th dummy section (e.g. `registry.register({ id: 'test-panel', ... })`)
  in a scratch branch and confirm it appears with a working drag handle, reorders, and pops
  out to the secondary column with zero changes to `sectionRegistry.ts`, `secondaryColumn.ts`,
  or `public/style.css` beyond the one `register()` call. Revert the scratch change afterward.
- **AC-11:** Outline toolbar toggle hides/shows the outline panel regardless of which
  column it is in.
- **AC-12:** Quality gate from Task 11 already passed.
- **Edge case:** Pop all three sections into secondary → primary sidebar shows only
  `.sidebar-top` (no crash, no layout breakage).
- **Edge case:** Clear `localStorage` → layout defaults to Files/Outline/Backlinks in
  primary on next load.
