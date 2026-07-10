# Sidebar Layout Preferences: Technical Requirements

**Date:** 2026-07-10
**References:** FRD.md (read that document first)

> **Retargeting note (2026-07-10):** This document was originally written against the old
> `StateManager` API in `src/state.ts`. The `tanstack-store-migration` spec has since
> replaced that module with `src/store.ts` (TanStack Store) and `src/storePersistence.ts`.
> All references to `state.ts`, `StateManager`, `state.getState()`, `state.setState()`,
> and `state.persist()` have been updated to use the new store API. Do not implement this
> feature before the tanstack-store-migration is merged.

---

## 1. Dependencies Decision

**Zero new npm packages.** This is a hard constraint.

- **Drag-and-drop:** Native HTML5 Drag and Drop API (`draggable`, `dragstart`, `dragover`, `drop`, `dragend`, `DataTransfer`). All event types and interfaces are present in TypeScript's built-in `lib.dom.d.ts` — no `@types` package is needed.
- **Resize divider:** Hand-rolled pointer-delta drag (`pointerdown` / `pointermove` / `pointerup` on a `~5px` divider element) — the standard vanilla implementation for resizable panes. No library.

**Flagged fallback (requires explicit user sign-off before use):** If the native DnD API proves insufficient for the drop-indicator/ghost-preview UX during implementation — specifically if the drag ghost cannot be suppressed or the `dragover` mid-point calculation produces poor UX on Linux/WSL2 — `interact.js` is a known capable alternative. It must NOT be added silently; it requires a separate user decision before `npm install`.

---

## 2. AppState Schema Extension

### 2.1 New types (defined in `src/sectionRegistry.ts`, exported)

```typescript
export type SectionColumn = 'primary' | 'secondary';

export interface SectionLayout {
  id: string;        // stable identifier matching SectionDefinition.id
  column: SectionColumn;
  order: number;     // 0-based sort key within its column
}

export interface SidebarLayoutState {
  sections: SectionLayout[];
  secondaryColumnWidth: number;    // px; minimum 120; default 280
  secondaryColumnCollapsed: boolean; // default false
}
```

### 2.2 `AppState` (src/store.ts)

The `tanstack-store-migration` has already added a `sidebarLayout` placeholder field to
`AppState` in `src/store.ts`, typed as `SidebarLayoutPlaceholder | null`. Task 1 of
this spec replaces that placeholder type with the proper `SidebarLayoutState` type:

```typescript
// In src/store.ts — change:
// sidebarLayout: SidebarLayoutPlaceholder | null;
// To:
sidebarLayout: SidebarLayoutState | null;
```

The field is **persisted** (not transient — unlike `isEditing`/`dirtyPaths`). The field
is already present in the store schema and in the `storePersistence.ts` serialization;
only the TypeScript type changes.

Import `SidebarLayoutState` and `defaultSidebarLayout` from `./sectionRegistry` in
`store.ts`. This is the only new import arc: `store.ts → sectionRegistry.ts`. Verify it
does not create a cycle: `sectionRegistry.ts` imports from `store.ts` for types — this
is a mutual import and is acceptable so long as there are no circular value dependencies
(only type imports circulate). If TypeScript's `--verbatimModuleSyntax` or the type-check
reports a cycle, restructure by moving shared type definitions to a new standalone
`src/layoutTypes.ts` leaf module with no src/ imports.

### 2.3 `PersistedState` (src/store.ts)

The `PersistedState` interface in `src/store.ts` already contains:
```typescript
sidebarLayout?: SidebarLayoutPlaceholder | null;
```

Update the type annotation to:
```typescript
sidebarLayout?: SidebarLayoutState | null;
```

No other changes to `PersistedState`.

### 2.4 `createDefaultState()` (src/store.ts)

Update the `sidebarLayout` field from `null` to the proper default:

```typescript
// In store.ts createDefaultState():
sidebarLayout: defaultSidebarLayout(),   // was: null
```

`defaultSidebarLayout()` is exported from `sectionRegistry.ts` and imported in `store.ts`.

```typescript
// sectionRegistry.ts
export function defaultSidebarLayout(): SidebarLayoutState {
  return {
    sections: [
      { id: 'files',     column: 'primary', order: 0 },
      { id: 'outline',   column: 'primary', order: 1 },
      { id: 'backlinks', column: 'primary', order: 2 },
    ],
    secondaryColumnWidth: 280,
    secondaryColumnCollapsed: false,
  };
}
```

### 2.5 Persistence serialization (src/storePersistence.ts)

The `writePersisted()` function in `storePersistence.ts` already includes
`sidebarLayout: state.sidebarLayout` in its payload. The TypeScript type of that field
will automatically narrow once `store.ts`'s `AppState.sidebarLayout` is updated in Task 1.
No functional change is needed in `storePersistence.ts` — only verify that
`npm run type-check` continues to pass.

### 2.6 Hydration restore with fallback (src/storePersistence.ts)

Update the `hydrateFromLocalStorage()` function in `storePersistence.ts` to replace:
```typescript
sidebarLayout: persisted.sidebarLayout ?? null,
```
With the clamped restoration:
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

---

## 3. New Module: `src/sectionRegistry.ts`

**Responsibility:** Owns the registry of sidebar sections, their wrapper chrome (drag handle header), and all drag-and-drop event handling. Provides `applyLayout()` to physically move section wrappers between containers in the correct order. Calls `onLayoutChange` whenever the user commits a layout change.

**Imports:** Imports `appStore` from `./store` and the `SidebarLayoutState` / `SectionLayout` / `SectionColumn` types (which may be from `./store` or co-located in `./layoutTypes` if a cycle must be avoided — see §2.2). Must not import from `app.ts`, `secondaryColumn.ts`, or any manager module.

**Estimated size:** ~140 lines. If it exceeds 150 lines during implementation, extract the drop-indicator helpers into `domHelpers.ts`.

### 3.1 Public interface

```typescript
export interface SectionDefinition {
  id: string;
  title: string;
  element: HTMLElement;   // the panel content element; registry wraps it
}

export class SectionRegistryManager {
  constructor(
    primaryContainer: HTMLElement,    // .sections-primary in #sidebar
    secondaryContainer: HTMLElement,  // #secondary-column
  )

  /** Register a section. Wraps element in .sidebar-section chrome, applies current layout. */
  register(def: SectionDefinition): void

  /** Force re-application of the current layout (e.g. after external state change). */
  applyLayout(): void

  /**
   * Called by the registry when the user commits a drag that changes layout.
   * App.ts assigns this to update state and re-apply secondaryColumn visibility.
   */
  onLayoutChange: ((layout: SidebarLayoutState) => void) | null
}
```

Note: `StateManager` is no longer passed to the constructor. The registry accesses state
directly via `appStore` (imported from `./store`).

### 3.2 Section wrapper structure

`register()` creates this DOM structure for each section and stores it internally:

```html
<div class="sidebar-section" data-section-id="{id}">
  <div class="section-header">
    <span class="section-drag-handle" draggable="true" title="Drag to reorder">⠿</span>
    <span class="section-title">{title}</span>
  </div>
  <!-- element injected here -->
</div>
```

The `draggable="true"` attribute is on the `.section-drag-handle` span, not the entire wrapper. This keeps click events on the header title inert and prevents the entire section from becoming an accidental drag source on click.

**Important:** `register()` appends the section's `element` into the wrapper, then calls `applyLayout()` to place the wrapper in the correct container at the correct position. Callers in `app.ts` must NOT also `appendChild` the element to `#sidebar` — the registry owns placement entirely once `register()` is called.

### 3.3 `applyLayout()` implementation

```
1. Collect currentLayout = appStore.state.sidebarLayout
2. Sort sections assigned to 'primary' by order asc.
3. Sort sections assigned to 'secondary' by order asc.
4. For each primary section (sorted): append its wrapper to primaryContainer
   (DOM append is idempotent-by-effect when already last child, but ordering
   requires clearing and re-appending if order changed).
5. For each secondary section (sorted): append its wrapper to secondaryContainer.
6. Any registered section whose id is not in the layout defaults to primary, appended last.
```

Implementation note: rather than diffing, re-append all wrappers in sorted order on every call (safe since it only touches the layout containers, not the section's inner content). This is sufficient for the number of sections in scope (3–6 maximum).

### 3.4 Drag-and-Drop event wiring

Wire on the `.section-drag-handle` elements and the two containers. All wiring is done inside `register()` once per section, and once on `primaryContainer` / `secondaryContainer` in the constructor.

**On `.section-drag-handle` — `dragstart`:**
```
dataTransfer.setData('text/plain', sectionId)
dataTransfer.effectAllowed = 'move'
// Store draggedId in a private field for use during dragover/drop
// Optionally: create a custom drag image via dataTransfer.setDragImage()
//   to suppress the browser's default ghost (see §3.5 note on ghost)
```

**On each `.sidebar-section` wrapper — `dragover`:**
```
e.preventDefault()   // required to allow drop
e.dataTransfer.dropEffect = 'move'
Compute midY = wrapper.getBoundingClientRect().top + wrapper.offsetHeight / 2
if e.clientY < midY → show drop indicator ABOVE this wrapper
else               → show drop indicator BELOW this wrapper
Clear indicators on all other wrappers
```

**On each `.sidebar-section` wrapper — `drop`:**
```
e.preventDefault()
e.stopPropagation()   // required: wrapper is a DOM child of primaryContainer/secondaryContainer,
                       // so an unhandled drop here would also fire the container's cross-column
                       // drop handler (Task 5) and corrupt sibling order
targetId = wrapper.dataset.sectionId
draggedId = this._draggedId
if draggedId === targetId → return (dropped on self)
Compute midY again → determine if dropped above or below target
Recompute order values for all sections in same column: insert dragged before/after target
appStore.setState(s => ({ ...s, sidebarLayout: newLayout }))
applyLayout()
onLayoutChange?.(appStore.state.sidebarLayout)
```

**On `primaryContainer` and `secondaryContainer` — `dragover`:**
```
e.preventDefault()
e.dataTransfer.dropEffect = 'move'
Highlight container as drop target (add .drop-target-active class)
```

**On `secondaryContainer` — `drop` (cross-column):**
```
e.preventDefault()
draggedId = this._draggedId
Move dragged section to secondary column: column = 'secondary', order = (max secondary order) + 1
Remove dragged section from primary column; renumber remaining primary sections
appStore.setState(s => ({ ...s, sidebarLayout: newLayout }))
applyLayout()
onLayoutChange?.(appStore.state.sidebarLayout)
```

**On `primaryContainer` — `drop` (return from secondary):**
```
Same logic in reverse: move from secondary to primary, append at end of primary
```

**On `.section-drag-handle` — `dragend`:**
```
Clear _draggedId
Remove all .drop-indicator classes and .drop-target-active classes from all elements
```

### 3.5 Drag ghost note

The native DnD API produces a browser-styled ghost of the entire dragged element. For most use cases this is acceptable. If the ghost is visually jarring (e.g. the entire large panel appears as the ghost), suppress it during `dragstart`:

```typescript
const ghostEl = document.createElement('div');
ghostEl.textContent = def.title;
ghostEl.className = 'section-drag-ghost';
ghostEl.style.position = 'fixed'; ghostEl.style.top = '-9999px';
document.body.appendChild(ghostEl);
e.dataTransfer.setDragImage(ghostEl, 0, 0);
// ghostEl is cleaned up in dragend
```

This is an implementation-time decision; the TR flags it as an option, not a requirement.

---

## 4. New Module: `src/secondaryColumn.ts`

**Responsibility:** Owns the `#secondary-column` DOM element's visibility, the `#column-divider` resize interaction, and the collapse/expand toggle. Does NOT own section placement (that is the registry's concern).

**Imports:** None from `src/`. Standalone leaf.

**Estimated size:** ~110 lines.

### 4.1 Public interface

```typescript
export class SecondaryColumnManager {
  constructor(
    columnEl: HTMLElement,    // #secondary-column
    dividerEl: HTMLElement,   // #column-divider
    onWidthChange: (px: number) => void,   // called on resize commit
    onCollapsedChange: (collapsed: boolean) => void,  // called on toggle
  )

  /**
   * Show the column at the given pixel width. If `collapsed` is true, do NOT set an
   * inline width — only add `.secondary-collapsed` and let CSS own the collapsed width.
   * Setting inline `style.width` unconditionally here would win specificity over the
   * `.secondary-collapsed` class's `width: 28px` rule, so a persisted
   * `secondaryColumnCollapsed: true` layout would incorrectly render full-width on reload.
   */
  show(widthPx: number, collapsed: boolean): void

  /** Hide the column entirely (zero sections assigned). */
  hide(): void

  /** Update collapse state from external source (e.g. after reload). */
  setCollapsed(collapsed: boolean): void

  /** Returns true if the column is visible (>=1 sections assigned). */
  isVisible(): boolean
}
```

### 4.2 Resize divider implementation

The divider is a `div#column-divider` placed between `#secondary-column` and `#main` in `#layout`.

```
dividerEl.addEventListener('pointerdown', (startEvent) => {
  dividerEl.setPointerCapture(startEvent.pointerId)
  const startX = startEvent.clientX
  const startWidth = columnEl.offsetWidth

  function onMove(e: PointerEvent) {
    const delta = e.clientX - startX
    const newWidth = Math.max(120, Math.min(startWidth + delta, window.innerWidth * 0.5))
    columnEl.style.width = newWidth + 'px'
  }

  function onUp(e: PointerEvent) {
    dividerEl.releasePointerCapture(e.pointerId)
    document.removeEventListener('pointermove', onMove)
    document.removeEventListener('pointerup', onUp)
    onWidthChange(columnEl.offsetWidth)
  }

  document.addEventListener('pointermove', onMove)
  document.addEventListener('pointerup', onUp)
})
```

`setPointerCapture` on the divider means `pointermove` tracks even when the pointer leaves the divider element, which is the standard approach for resize handles. Maximum width clamp is 50% of window width.

### 4.3 Collapse/expand toggle

The collapse toggle button (`#secondary-column-collapse-btn`) lives in the secondary column's top bar, created by `SecondaryColumnManager` during construction.

```
On click:
  collapsed = !collapsed
  if collapsed:
    savedWidth = columnEl.offsetWidth
    columnEl.classList.add('secondary-collapsed')   // CSS sets width to collapse-strip-width
    columnEl.style.width = ''   // let CSS own the collapsed width
  else:
    columnEl.classList.remove('secondary-collapsed')
    columnEl.style.width = savedWidth + 'px'
  onCollapsedChange(collapsed)
```

The collapsed strip width (e.g. 28 px, showing only the toggle button) is defined in CSS via `.secondary-collapsed { width: 28px; }`, not in JS.

---

## 5. HTML Changes (`index.html`)

### 5.1 New elements in `#layout`

**Layout order correction (2026-07-10):** the secondary column is the rightmost (tertiary)
panel — left-to-right order is `#sidebar` → `#main` → `#column-divider` → `#secondary-column`.
It is NOT sandwiched between `#sidebar` and `#main`. Since `#layout` is `display:flex`, DOM
order is visual order.

Add two elements immediately after the closing `</div>` of `#main`, as the last two children
of `#layout`:

```html
<div id="column-divider" class="hidden"></div>
<div id="secondary-column" class="hidden"></div>
```

The initial `hidden` class is correct — both are invisible until sections are popped into the
secondary column. `#secondary-column` uses `border-left` (not `border-right`) since it is now
the rightmost column and the divider sits on its left edge.

### 5.2 New element in `#sidebar`

Add a `.sections-primary` container immediately after `#content-matches`, before the closing `</div>` of `#sidebar`:

```html
<div class="sections-primary"></div>
```

The `SectionRegistryManager` receives this element as `primaryContainer`. The existing `#tree` element (currently a direct child of `#sidebar`) is removed from its current position by `app.ts` during init and registered as the Files section. The registry then places `#tree` inside a `.sidebar-section` wrapper inside `.sections-primary`.

**Note on `#content-matches`:** This element stays fixed in `#sidebar` above `.sections-primary` — it is always in the primary sidebar alongside the search input. It is NOT part of the Files section and does NOT move when the Files section is popped to the secondary column.

---

## 6. CSS Changes (`public/style.css`)

All additions go in `public/style.css`. No new preprocessor, no new files.

### 6.1 Layout adjustments

```css
/* #layout already has display:flex; no change needed */

#secondary-column {
  width: 280px;            /* initial/default; overridden by JS style.width */
  min-width: 120px;
  flex-shrink: 0;
  background: var(--surface-1);
  border-right: 1px solid var(--border);
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

#secondary-column.secondary-collapsed {
  width: 28px;
  overflow: hidden;
}

#column-divider {
  width: 5px;
  flex-shrink: 0;
  cursor: col-resize;
  background: var(--border-subtle);
  transition: background 0.15s;
}

#column-divider:hover,
#column-divider.resizing {
  background: var(--accent);
}
```

### 6.2 Section wrappers

```css
.sidebar-section {
  border-bottom: 1px solid var(--border);
}

.section-header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  user-select: none;
}

.section-drag-handle {
  cursor: grab;
  color: var(--text-dim);
  font-size: 14px;
  flex-shrink: 0;
}

.section-drag-handle:active {
  cursor: grabbing;
}

.section-title {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-dim);
}
```

### 6.3 Drop indicators

```css
.sidebar-section.drop-above::before {
  content: '';
  display: block;
  height: 2px;
  background: var(--accent);
  margin: 0 4px;
}

.sidebar-section.drop-below::after {
  content: '';
  display: block;
  height: 2px;
  background: var(--accent);
  margin: 0 4px;
}

.sections-primary.drop-target-active,
#secondary-column.drop-target-active {
  outline: 2px dashed var(--accent);
  outline-offset: -4px;
}
```

### 6.4 Secondary column header and collapse button

```css
.secondary-column-header {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding: 4px 6px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

#secondary-column-collapse-btn {
  /* mirrors existing .icon-btn pattern */
  background: none;
  border: none;
  color: var(--text-dim);
  cursor: pointer;
  padding: 2px 4px;
  border-radius: var(--radius-sm);
}

#secondary-column-collapse-btn:hover {
  background: var(--surface-hover);
  color: var(--text);
}
```

### 6.5 Drag ghost (if implemented)

```css
.section-drag-ghost {
  background: var(--surface-3);
  color: var(--text);
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  pointer-events: none;
}
```

---

## 7. `app.ts` Wiring Changes

### 7.1 New imports

```typescript
import { SectionRegistryManager, defaultSidebarLayout } from './sectionRegistry';
import { SecondaryColumnManager } from './secondaryColumn';
```

Note: `appStore` is already imported in `app.ts` from `./store` (added during the
tanstack-store-migration). No additional store import is needed.

### 7.2 New `requireEl` calls

```typescript
const sectionsPrimaryEl = requireEl('sections-primary');   // .sections-primary
const secondaryColumnEl = requireEl('secondary-column');
const columnDividerEl   = requireEl('column-divider');
```

Wait — `requireEl` uses `getElementById`, so these elements need `id` attributes. Change the HTML to:

```html
<div id="sections-primary" class="sections-primary"></div>
<div id="column-divider" class="hidden"></div>
<div id="secondary-column" class="hidden"></div>
```

### 7.3 Registry and secondary column instantiation

```typescript
const secondaryColumn = new SecondaryColumnManager(
  secondaryColumnEl,
  columnDividerEl,
  (widthPx) => {
    appStore.setState(s => ({
      ...s,
      sidebarLayout: s.sidebarLayout
        ? { ...s.sidebarLayout, secondaryColumnWidth: widthPx }
        : defaultSidebarLayout(),
    }));
  },
  (collapsed) => {
    appStore.setState(s => ({
      ...s,
      sidebarLayout: s.sidebarLayout
        ? { ...s.sidebarLayout, secondaryColumnCollapsed: collapsed }
        : defaultSidebarLayout(),
    }));
  },
);

const registry = new SectionRegistryManager(sectionsPrimaryEl, secondaryColumnEl);

registry.onLayoutChange = (layout) => {
  appStore.setState(s => ({ ...s, sidebarLayout: layout }));
  // Show/hide secondary column based on whether any sections are assigned to it
  const hasSecondary = layout.sections.some(s => s.column === 'secondary');
  if (hasSecondary) {
    secondaryColumn.show(layout.secondaryColumnWidth, layout.secondaryColumnCollapsed);
    columnDividerEl.classList.remove('hidden');
  } else {
    secondaryColumn.hide();
    columnDividerEl.classList.add('hidden');
  }
};
```

Note: no explicit `state.persist()` calls — persistence happens automatically via the
`storePersistence.ts` subscription.

### 7.4 Replace direct `sidebarEl.appendChild` calls

**Before (current code):**
```typescript
sidebarEl.appendChild(outlinePanelEl);
// ... outline manager construction ...
sidebarEl.appendChild(backlinksPanelEl);
// ... backlinks manager construction ...
```

**After:**
```typescript
// Remove outlinePanelEl and backlinksPanelEl from #sidebar (they were static-appended)
// Instead, register them. The registry places them.
registry.register({ id: 'outline',   title: 'Outline',   element: outlinePanelEl });
registry.register({ id: 'backlinks', title: 'Backlinks', element: backlinksPanelEl });
```

**Files section:** Move `#tree` out of its static `#sidebar` position by registering it:
```typescript
// treeEl is already acquired via requireEl('tree')
// It is currently a direct child of #sidebar in index.html.
// The registry will adopt it: registry.register() appends it into a .sidebar-section wrapper.
// Remove it from #sidebar first (it will be re-placed by applyLayout via the registry).
registry.register({ id: 'files', title: 'Files', element: treeEl });
```

Because `treeEl` is already in the DOM (a child of `#sidebar`), `register()` calling `wrapper.appendChild(element)` will automatically move it out of `#sidebar` and into the wrapper — standard DOM `appendChild` move semantics. No explicit `removeChild` is needed.

### 7.5 Apply persisted secondary column state on startup

After all sections are registered:
```typescript
const layout = appStore.state.sidebarLayout;
if (layout) {
  const hasSecondary = layout.sections.some(s => s.column === 'secondary');
  if (hasSecondary) {
    secondaryColumn.show(layout.secondaryColumnWidth, layout.secondaryColumnCollapsed);
    columnDividerEl.classList.remove('hidden');
  }
}
```

### 7.6 Outline / Backlinks toolbar toggle button behavior

The existing `animateHeightToggle(outlinePanelEl, ...)` and `animateHeightToggle(backlinksPanelEl, ...)` calls in the toggle button event listeners require no change. `outlinePanelEl` and `backlinksPanelEl` are still the same elements (just now nested inside their `.sidebar-section` wrappers). The toggle operates on the inner panel element, which remains the same reference. No changes to those event listeners.

---

## 8. Updated Module Graph

```
sectionRegistry.ts  → store.ts (types + defaultSidebarLayout import; no circular value dep)
secondaryColumn.ts  (standalone — no src/ imports)
storePersistence.ts → store.ts (updated type annotations only; no new behavior)
app.ts              → sectionRegistry, secondaryColumn, store, storePersistence, fileManager,
                      rendering, viewModes, copyPopover, searchManager,
                      dirPicker, paletteManager, outlineManager,
                      backlinksManager, chatManager, adhocManager,
                      editManager, suggestEdit, suggestMenu,
                      tabContextMenu, contextMenu, themeManager,
                      domHelpers, htmlViewer
```

The new import arc is `store.ts → sectionRegistry.ts` (for `defaultSidebarLayout()`).
Additionally `sectionRegistry.ts → store.ts` exists for `appStore` and types. This mutual
import is acceptable if both directions are type-safe and no circular value initialization
occurs. Verify with `npm run type-check`. If a cycle is detected, extract shared types to
`src/layoutTypes.ts` (a leaf with no src/ imports) and import from there in both modules.

---

## 9. Backend Scope

**Zero changes to `server.js` or any backend file.** This feature is entirely frontend state and DOM layout. No new API endpoints, no filesystem access.

---

## 10. Known Risks and Implementation Notes

| Risk | Mitigation |
|---|---|
| Native DnD ghost image is the entire panel (large, visually heavy) | Use `dataTransfer.setDragImage()` with a small ghost element at `dragstart` (see §3.5) |
| `dragover` fires on the wrong element when cursor is over section content (not header) | Set `pointer-events: none` on section content during an active drag, or check `e.currentTarget` in handlers |
| `store.ts` importing from `sectionRegistry.ts` creates a circular dependency if `sectionRegistry.ts` is later extended to import `appStore` at module init | Keep `defaultSidebarLayout()` as a pure function with no `appStore` dependency; access `appStore` only inside class method bodies (not at module level) |
| `animateHeightToggle` on `outlinePanelEl` may conflict with section wrapper `display` rules | Ensure `.sidebar-section` does not set `display: none` on the section wrapper itself — hide/show the inner panel element only |
| `appStore.setState()` in `onLayoutChange` callback triggers storePersistence subscription immediately | This is correct behavior; no extra `persist()` call is needed or wanted |
