/**
 * sectionRegistry.ts - Sidebar section layout types and defaults.
 *
 * Task 1 scope only: type exports + defaultSidebarLayout() factory. The
 * SectionRegistryManager class (DOM registry, drag-and-drop wiring) lands in
 * a later task.
 *
 * See specs/sidebar-layout-preferences/TR.md §2.1, §2.4.
 */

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
