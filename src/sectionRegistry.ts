/**
 * sectionRegistry.ts - Sidebar section layout types, defaults, and registry.
 *
 * Task 3 scope: SectionRegistryManager class (registration + layout
 * application only). Drag-and-drop event wiring lands in Tasks 4-5.
 *
 * See specs/sidebar-layout-preferences/TR.md §2.1, §2.4, §3.1-3.3.
 */

import { appStore } from './store';
import { isAboveMidpoint, reorderByDrop } from './domHelpers';

export type SectionColumn = 'primary' | 'secondary';

export interface SectionLayout {
  id: string; // stable identifier matching SectionDefinition.id
  column: SectionColumn;
  order: number; // 0-based sort key within its column
}

export interface SidebarLayoutState {
  sections: SectionLayout[];
  secondaryColumnWidth: number; // px; minimum 120; default 280
  secondaryColumnCollapsed: boolean; // default false
}

export function defaultSidebarLayout(): SidebarLayoutState {
  return {
    sections: [
      { id: 'files', column: 'primary', order: 0 },
      { id: 'outline', column: 'primary', order: 1 },
      { id: 'backlinks', column: 'primary', order: 2 },
    ],
    secondaryColumnWidth: 280,
    secondaryColumnCollapsed: false,
  };
}

/** A registrable sidebar section: an id, a display title, and its content element. */
export interface SectionDefinition {
  id: string;
  title: string;
  element: HTMLElement;
}

/**
 * Owns sidebar section DOM wrappers and their placement into the primary /
 * secondary layout containers, per the persisted SidebarLayoutState.
 *
 * Registration + layout application only in this task; drag-and-drop event
 * wiring (dragstart/dragover/drop/dragend, cross-column moves) lands in
 * Tasks 4 and 5.
 */
export class SectionRegistryManager {
  private readonly primaryContainer: HTMLElement;
  private readonly secondaryContainer: HTMLElement;
  private readonly wrappers = new Map<string, HTMLElement>();

  /** id of the section currently being dragged, or null when no drag is in progress. */
  private _draggedId: string | null = null;

  /** Called by drag handlers (Task 4/5) when the user commits a layout change. */
  onLayoutChange: ((layout: SidebarLayoutState) => void) | null = null;

  constructor(primaryContainer: HTMLElement, secondaryContainer: HTMLElement) {
    this.primaryContainer = primaryContainer;
    this.secondaryContainer = secondaryContainer;
  }

  /** Register a section. Wraps element in .sidebar-section chrome, applies current layout. */
  register(def: SectionDefinition): void {
    const wrapper = document.createElement('div');
    wrapper.className = 'sidebar-section';
    wrapper.dataset.sectionId = def.id;

    const header = document.createElement('div');
    header.className = 'section-header';

    const dragHandle = document.createElement('span');
    dragHandle.className = 'section-drag-handle';
    dragHandle.setAttribute('draggable', 'true');
    dragHandle.title = 'Drag to reorder';
    dragHandle.textContent = '⠿';

    const title = document.createElement('span');
    title.className = 'section-title';
    title.textContent = def.title;

    header.appendChild(dragHandle);
    header.appendChild(title);
    wrapper.appendChild(header);
    wrapper.appendChild(def.element);

    dragHandle.addEventListener('dragstart', (e: DragEvent) => {
      e.dataTransfer?.setData('text/plain', def.id);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      this._draggedId = def.id;
    });

    dragHandle.addEventListener('dragend', () => {
      this._draggedId = null;
      this.clearDropIndicators();
    });

    wrapper.addEventListener('dragover', (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      const above = isAboveMidpoint(wrapper, e.clientY);
      for (const other of this.wrappers.values()) {
        if (other === wrapper) continue;
        other.classList.remove('drop-above', 'drop-below');
      }
      wrapper.classList.toggle('drop-above', above);
      wrapper.classList.toggle('drop-below', !above);
    });

    wrapper.addEventListener('drop', (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation(); // required: wrapper is a DOM child of primaryContainer/secondaryContainer;
      // without this, the drop also bubbles to the container-level cross-column
      // handler that Task 5 will add, corrupting sibling order
      const targetId = wrapper.dataset.sectionId;
      const draggedId = this._draggedId;
      this.clearDropIndicators();
      if (!draggedId || !targetId || draggedId === targetId) return;
      const above = isAboveMidpoint(wrapper, e.clientY);
      this.reorderWithinColumn(draggedId, targetId, above);
    });

    this.wrappers.set(def.id, wrapper);
    this.applyLayout();
  }

  private clearDropIndicators(): void {
    for (const wrapper of this.wrappers.values()) {
      wrapper.classList.remove('drop-above', 'drop-below');
    }
  }

  /** Reorder dragged section relative to target, within target's column, and persist. */
  private reorderWithinColumn(draggedId: string, targetId: string, above: boolean): void {
    const layout = appStore.state.sidebarLayout;
    if (!layout) return;
    const targetEntry = layout.sections.find((s) => s.id === targetId);
    if (!targetEntry) return;

    const groupItems = layout.sections.filter((s) => s.column === targetEntry.column);
    const newSections = reorderByDrop(layout.sections, groupItems, draggedId, targetId, above);
    if (!newSections) return;

    appStore.setState((s) => ({ ...s, sidebarLayout: { ...layout, sections: newSections } }));
    this.applyLayout();
    if (appStore.state.sidebarLayout) this.onLayoutChange?.(appStore.state.sidebarLayout);
  }

  /** Force re-application of the current layout (e.g. after external state change). */
  applyLayout(): void {
    const layout = appStore.state.sidebarLayout;
    const known = new Set(this.wrappers.keys());
    const placed = new Set<string>();

    const primaryEntries: SectionLayout[] = [];
    const secondaryEntries: SectionLayout[] = [];

    if (layout) {
      for (const entry of layout.sections) {
        if (!known.has(entry.id)) continue;
        placed.add(entry.id);
        if (entry.column === 'secondary') {
          secondaryEntries.push(entry);
        } else {
          primaryEntries.push(entry);
        }
      }
    }

    primaryEntries.sort((a, b) => a.order - b.order);
    secondaryEntries.sort((a, b) => a.order - b.order);

    for (const entry of primaryEntries) {
      this.primaryContainer.appendChild(this.wrappers.get(entry.id) as HTMLElement);
    }
    for (const entry of secondaryEntries) {
      this.secondaryContainer.appendChild(this.wrappers.get(entry.id) as HTMLElement);
    }

    // Any registered section not present in the persisted layout defaults to
    // primary, appended last, in registration order.
    for (const [id, wrapper] of this.wrappers) {
      if (!placed.has(id)) {
        this.primaryContainer.appendChild(wrapper);
      }
    }
  }
}
