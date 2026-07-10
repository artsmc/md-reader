/**
 * sectionRegistry.ts - Sidebar section layout types, defaults, and registry.
 * See specs/sidebar-layout-preferences/TR.md §2.1, §2.4, §3.1-3.4.
 */

import { appStore } from './store';
import { isAboveMidpoint, reorderByDrop, moveToColumn, splitByColumn } from './domHelpers';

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
 * Owns sidebar section DOM wrappers, their placement into the primary /
 * secondary layout containers per the persisted SidebarLayoutState, and the
 * drag-and-drop wiring for both intra-column reorder and cross-column moves.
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
    this.wireContainerDrop(this.primaryContainer, this.secondaryContainer, 'primary');
    this.wireContainerDrop(this.secondaryContainer, this.primaryContainer, 'secondary');
  }

  /**
   * Wires cross-column drop support on `container`: dragover highlights it
   * and un-highlights `other`; drop moves the dragged section into `column`
   * (a no-op if it's already there, e.g. the drag ended over a child
   * wrapper - see the wrapper `drop` handler's stopPropagation note).
   */
  private wireContainerDrop(container: HTMLElement, other: HTMLElement, column: SectionColumn): void {
    container.addEventListener('dragover', (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      container.classList.add('drop-target-active');
      other.classList.remove('drop-target-active');
    });

    container.addEventListener('drop', (e: DragEvent) => {
      e.preventDefault();
      container.classList.remove('drop-target-active');
      const layout = appStore.state.sidebarLayout;
      const draggedId = this._draggedId;
      if (!layout || !draggedId) return;
      const newSections = moveToColumn(layout.sections, draggedId, column);
      if (newSections !== layout.sections) this.persist(layout, newSections);
    });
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
      this.primaryContainer.classList.remove('drop-target-active');
      this.secondaryContainer.classList.remove('drop-target-active');
    });

    wrapper.addEventListener('dragover', (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      const above = isAboveMidpoint(wrapper, e.clientY);
      this.clearDropIndicators();
      wrapper.classList.toggle('drop-above', above);
      wrapper.classList.toggle('drop-below', !above);
    });

    wrapper.addEventListener('drop', (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation(); // wrapper is a child of primary/secondaryContainer - without this
      // the drop also bubbles to the container-level cross-column handler, corrupting order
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
    if (newSections) this.persist(layout, newSections);
  }

  /** Commits `newSections` to the store, re-applies the layout, and notifies `onLayoutChange`. */
  private persist(layout: SidebarLayoutState, newSections: SectionLayout[]): void {
    appStore.setState((s) => ({ ...s, sidebarLayout: { ...layout, sections: newSections } }));
    this.applyLayout();
    if (appStore.state.sidebarLayout) this.onLayoutChange?.(appStore.state.sidebarLayout);
  }

  /** Force re-application of the current layout (e.g. after external state change). */
  applyLayout(): void {
    const layout = appStore.state.sidebarLayout;
    const known = new Set(this.wrappers.keys());
    const { primaryIds, secondaryIds } = splitByColumn<SectionColumn, SectionLayout>(
      layout?.sections ?? [],
      known,
      'secondary'
    );

    for (const id of primaryIds) this.primaryContainer.appendChild(this.wrappers.get(id) as HTMLElement);
    for (const id of secondaryIds) this.secondaryContainer.appendChild(this.wrappers.get(id) as HTMLElement);

    // Any registered section not present in the persisted layout defaults to
    // primary, appended last, in registration order.
    const placed = new Set([...primaryIds, ...secondaryIds]);
    for (const [id, wrapper] of this.wrappers) {
      if (!placed.has(id)) this.primaryContainer.appendChild(wrapper);
    }
  }
}
