# Sidebar Layout Preferences: Feature Requirement Document

**Date:** 2026-07-10
**Status:** Approved for implementation
**Feature identifier:** `sidebar-layout-preferences`

---

## 1. Background

The sidebar currently stacks three panels in a fixed order — Files (the file tree), Outline (heading TOC), and Backlinks — with no mechanism to reorder them or promote any one panel to a persistent, always-visible position. As the active file's heading outline can be long, users who rely on the outline for navigation must scroll past the entire file tree to reach it. The app is expected to gain additional sidebar panels over time (the brief explicitly notes this), making a hardcoded stacking order increasingly untenable.

This feature generalizes the sidebar layout into a registry-driven system: any panel registered with the system gains drag-to-reorder and drag-to-secondary-column affordances automatically, without requiring changes to the registry mechanism itself when new panels are added.

---

## 2. Feature Summary

Introduce a **sidebar section registry** that tracks all registered sidebar panels as generic "sections." Users can:

1. **Drag sections to reorder** them within the primary sidebar column.
2. **Drag a section to the secondary column** to pop it out beside the main content area.
3. **Resize the secondary column** by dragging its border with the main area.
4. **Collapse and expand the secondary column** without losing its section assignments.
5. **Have layout persist** across reloads via the existing `md-reader-state` localStorage key.

The three initially registered sections are **Files**, **Outline**, and **Backlinks**. Future sections slot into the registry with no changes to the drag/reorder/pop-out mechanism.

---

## 3. Core Abstraction: Sidebar Section

A **sidebar section** is any discrete panel in the sidebar that the registry manages. Each section has:

- A stable **identifier** (e.g. `"files"`, `"outline"`, `"backlinks"`) used for persistence.
- A human-readable **title** shown in its drag handle header.
- A **content element** — the panel's DOM node, owned and provided by the caller (app.ts).
- A **column assignment** (`primary` or `secondary`) and an **order index** within that column.

The registry is agnostic to what a section renders. It does not inspect section content. It only owns the wrapper chrome (drag handle header, section border) and the placement logic. Sections may be added to the registry at any time; the registry re-applies the persisted layout after each registration, inserting sections whose persisted `id` matches and assigning defaults for any newly registered section whose `id` is not yet in the persisted layout.

---

## 4. User-Facing Behaviors

### 4.1 Drag to Reorder (Intra-Column)

Each section header displays a **drag handle icon** on its left side. The user grabs the handle and drags vertically. As they drag over sibling sections within the same column, a 2px horizontal **drop indicator** line appears between sections to show where the dragged section will land. On drop, sections reorder instantly and the new order persists.

- The **Files section header** always renders its drag handle. There is no notion of a "pinned" or "immovable" section — all registered sections are reorderable. However, the `.sidebar-top` area (search input, hamburger, root-switcher, filter button) is not a section; it lives outside the registry and is never draggable.
- Dragging is initiated via the handle icon only, not the entire section header, so clicks on the title remain inert.
- If the user drags to where the section already is, no change is committed.

### 4.2 Drag to Pop Out (Cross-Column)

When the user drags a section's handle toward the **secondary column drop zone**, the secondary column (if hidden) becomes visible as a highlighted target region. Dropping the section into the secondary column:

1. Moves the section's wrapper from the primary sidebar into the secondary column.
2. Reveals the secondary column (if it was hidden) at its last-saved width (default 280 px).
3. Persists the new column assignment.

The secondary column may hold **one or more sections**. Sections within the secondary column can also be reordered among themselves by dragging their handles vertically.

To **return a section to the primary sidebar**, the user drags its handle from the secondary column and drops it onto any position in the primary sidebar, or onto the primary column drop zone that appears during the drag.

### 4.3 Secondary Column Layout

The secondary column appears as a **vertically-scrolling panel to the right of the main content area** — the layout order left-to-right is primary sidebar → main content → secondary column, i.e. the secondary column is the rightmost (tertiary) panel, not sandwiched between the sidebar and main content. Its width is user-adjustable via a thin (~5 px) **resize divider** on its left edge (between it and the main content area). Dragging the divider left/right resizes the column; the main content area takes the remaining width.

A **collapse/expand toggle button** sits in the secondary column's top bar. When collapsed, the column shrinks to a narrow strip (showing only the toggle button) and section content is hidden; the section assignments are unchanged in persisted state. Expanding restores the column to its last saved width.

The secondary column is hidden entirely (zero width, no strip) when no sections are assigned to it. It appears automatically when the first section is dragged into it.

### 4.4 Persistence

All layout state persists to `localStorage` under the existing `md-reader-state` key (inside the `AppState` payload), following the same silent-catch pattern used by all other `StateManager` reads/writes.

Persisted layout state includes:
- The column assignment and order index of every registered section.
- The secondary column's pixel width.
- Whether the secondary column is collapsed.

On first load (no persisted layout), sections default to the primary column in order: Files → Outline → Backlinks. Any future registered section not found in persisted state defaults to the end of the primary column.

If persisted state references a section `id` that is not registered in the current session (e.g. a panel removed in a future refactor), that entry is silently ignored. The remaining sections adopt the persisted order among themselves.

### 4.5 Extensibility

Registering a new section in the future requires only:

```
registry.register({ id: 'my-panel', title: 'My Panel', element: myPanelEl });
```

No changes to the drag mechanism, drop zone wiring, or persistence schema are needed.

---

## 5. Explicit Scope Boundaries

The following are **out of scope** for this feature:

- **Resizing sections within a column** (e.g. setting a pixel height for the outline vs. the file tree within the same stacked column). Sections fill available height proportionally; per-section height control is a separate future feature.
- **Collapsing individual sections within a stacked column.** The existing outline and backlinks toggle buttons in the toolbar continue to work as-is.
- **Drag-to-detach into a floating window.** Sections can only be in the primary sidebar or the secondary column — not free-floating.
- **Mouse-based sidebar width resizing** (the primary sidebar's fixed 320 px width). This is a separate, not-yet-requested feature.
- **Keyboard-driven reorder.** Drag is the only reorder affordance in v1.
- **Animating reorder transitions.** Sections snap to their new position on drop; no slide animation is specified.
- **Tab-specific layouts.** Layout is global, not per-tab.

---

## 6. Acceptance Criteria

| AC | Requirement |
|---|---|
| AC-01 | All three initial sections (Files, Outline, Backlinks) render drag handles in their headers. |
| AC-02 | Dragging a section handle within the sidebar repositions the section; drop indicator appears between siblings during drag. |
| AC-03 | Dropping a section onto the secondary drop zone moves it to the secondary column; secondary column becomes visible if previously hidden. |
| AC-04 | Sections within the secondary column are independently reorderable by drag. |
| AC-05 | Dragging a section from secondary back to primary sidebar moves it into primary at the drop position. |
| AC-06 | The resize divider on the secondary column right edge allows width adjustment; width persists across reloads. |
| AC-07 | The collapse toggle hides section content without changing column assignments; expand restores the prior width. |
| AC-08 | Removing all sections from the secondary column hides it entirely (no strip). |
| AC-09 | All layout state survives a page reload without visible flash (state applied before first paint is not required — applied immediately on DOMContentLoaded is sufficient). |
| AC-10 | Registering a 4th future section via `registry.register()` in app.ts requires no changes to the registry mechanism, drag wiring, or CSS. |
| AC-11 | Existing toolbar toggle buttons for Outline and Backlinks continue to show/hide those sections regardless of which column they occupy. |
| AC-12 | `npm run lint`, `npm run type-check`, and `npm run build` all pass clean. |

---

## 7. Edge Cases

| Edge case | Specified behavior |
|---|---|
| Drag section to its own position | No state change; drop indicator may appear but `onLayoutChange` is not called. |
| Secondary column collapsed; user drags a section into it | Section assignment moves to secondary; column expands from collapsed state (un-collapses) to show the newly added section at its saved width. |
| Persisted layout has `secondaryColumnWidth: 0` | Treated as missing; default 280 px is used. |
| Secondary column holds all three sections | Primary sidebar shows `.sidebar-top` and the primary sections area (empty). Allowed — no minimum section count in primary is enforced. |
| User resizes secondary column to very narrow width | Minimum secondary column width is 120 px (enforced by pointer-delta clamp during drag). |
| Outline/Backlinks hidden via toolbar toggle; user drags them to secondary column | Sections retain their hidden/visible state after moving columns. Show/hide is orthogonal to column placement. |
| `localStorage` unavailable | Layout defaults to primary-only on every reload; no error shown to user. |

---

## 8. Success Metrics

| Metric | Target |
|---|---|
| All six ACs involving drag interactions pass in browser validation | 100% |
| Layout survives reload: zero layout flash between DOMContentLoaded and section placement | 100% |
| Registering a 4th section (smoke test in a dev branch) requires ≤ 1 new line in app.ts | 100% |
| Quality gate (lint + type-check + build) clean | 100% |
