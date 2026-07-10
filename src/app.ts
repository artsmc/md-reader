/**
 * app.ts - Application entry point.
 *
 * Orchestrates every extracted module (StateManager, FileManager,
 * RenderingEngine, ViewModeManager, CopyPopoverManager, SearchManager) and
 * owns the DOM glue that was never split into its own module: the sidebar
 * file tree, the folder-visibility filter panel, the tab bar, and the
 * mermaid lightbox. See specs/FRS.md - "app.ts orchestrates all modules,
 * wires event listeners, calls init(); no module imports from app.ts."
 */
import { appStore } from './store';
import { hydrateFromLocalStorage, initPersistence } from './storePersistence';
import { FileManager } from './fileManager';
import { RenderingEngine } from './rendering';
import { ViewModeManager } from './viewModes';
import { CopyPopoverManager } from './copyPopover';
import { SearchManager } from './searchManager';
import { DirPickerManager } from './dirPicker';
import { PaletteManager } from './paletteManager';
import { OutlineManager } from './outlineManager';
import { BacklinksManager } from './backlinksManager';
import { ChatManager } from './chatManager';
import { AdhocManager } from './adhocManager';
import { EditManager } from './editManager';
import { SuggestEditManager } from './suggestEdit';
import { SuggestMenuManager } from './suggestMenu';
import { TabContextMenuManager } from './tabContextMenu';
import { ContextMenuManager } from './contextMenu';
import { ThemeManager } from './themeManager';
import { expandAncestors, animateHeightToggle, copyToClipboard, copySvgAsPng, copySvgAsJpeg } from './domHelpers';
import * as htmlViewer from './htmlViewer';
import { SectionRegistryManager, defaultSidebarLayout } from './sectionRegistry';
import { SecondaryColumnManager } from './secondaryColumn';

interface TreeNode {
  type: 'dir' | 'file';
  name: string;
  path: string;
  fileType?: 'md' | 'html';
  children?: TreeNode[];
}

interface TreeResponse {
  root: string;
  tree: TreeNode[];
}

function requireEl<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`app: #${id} not found`);
  return el as T;
}

if ('serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js');
}

const mainEl = requireEl('main');
const sidebarEl = requireEl('sidebar');
const treeEl = requireEl('tree');
const sectionsPrimaryEl = requireEl('sections-primary');
const columnDividerEl = requireEl('column-divider');
const secondaryColumnEl = requireEl('secondary-column');
const searchEl = requireEl<HTMLInputElement>('search');
const contentEl = requireEl('content');
const placeholderEl = requireEl('placeholder');
const tabbarEl = requireEl('tabbar');
const toolbarEl = requireEl('toolbar');
const toolbarPathEl = requireEl('toolbar-path');
// Phase 10: the two grouped containers on the toolbar's right side (view
// controls vs. action controls, separated by a divider in index.html). Every
// toolbar control created dynamically below (outline-toggle, present-btn,
// chat-toggle) is appended into one of these instead of directly into
// toolbarEl, so the DOM stays grouped no matter what order those controls
// happen to get created in during init - see specs/overnight-plan.md Phase 10.
const toolbarViewClusterEl = requireEl('toolbar-view-cluster');
const toolbarActionClusterEl = requireEl('toolbar-action-cluster');
const contentMatchesEl = requireEl('content-matches');
const folderFilterListEl = requireEl('folder-filter-list');
const folderFilterPanelEl = requireEl('folder-filter-panel');

const lightboxEl = requireEl('lightbox');
const lightboxCanvasEl = requireEl('lightbox-canvas');
let panZoomInstance: PanZoomInstance | null = null;

// --- Root switcher modal elements -----------------------------------------------------------

const rootSwitcherBtnEl = requireEl<HTMLButtonElement>('root-switcher-btn');
const rootLabelEl = requireEl<HTMLSpanElement>('root-label');
const rootModalEl = requireEl('root-modal');
const rootInputEl = requireEl<HTMLInputElement>('root-input');
const rootErrorEl = requireEl('root-error');
const rootCancelEl = requireEl<HTMLButtonElement>('root-cancel');
const rootConfirmEl = requireEl<HTMLButtonElement>('root-confirm');

const dirPicker = new DirPickerManager(rootInputEl, requireEl('root-input-wrap'));
const palette = new PaletteManager(document.body, (path) => {
  void fetch('/api/activity', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'quick_open',
      root: appStore.state.rootDir,
      data: { path },
    }),
  });
  return navigateToFile(path);
});

// Chat toggle button - created dynamically and appended to the toolbar,
// mirroring the outline-toggle / present-btn pattern below for how new
// toolbar buttons get added (see "Tree rendering" / "Present" sections).
const chatToggleBtn = document.createElement('button');
chatToggleBtn.id = 'chat-toggle';
chatToggleBtn.className = 'icon-btn';
chatToggleBtn.title = 'Ask your docs';
chatToggleBtn.textContent = '\u{1F4AC}';
toolbarActionClusterEl.appendChild(chatToggleBtn);
const chat = new ChatManager(requireEl('chat-panel'), chatToggleBtn);

hydrateFromLocalStorage();
initPersistence();

const fileManager = new FileManager();

const adhocMgr = new AdhocManager(
  sidebarEl,
  requireEl('adhoc-drop-error'),
  (id, filename, content, fileType) => void openAdhocTab(id, filename, content, fileType),
);
document.body.appendChild(adhocMgr.getFileInput());

// Hamburger menu: a small dropdown anchored under #sidebar-hamburger-btn
// (top-left of the sidebar) offering "Switch project/root..." (delegates to
// the existing root-switcher button/modal) and "Open file..." (delegates to
// AdhocManager's hidden file-picker input). Built dynamically, like the
// outline panel above, rather than hand-authored in index.html, since all of
// its wiring lives here anyway.
const hamburgerBtnEl = requireEl<HTMLButtonElement>('sidebar-hamburger-btn');
const hamburgerDropdown = document.createElement('div');
hamburgerDropdown.id = 'hamburger-dropdown';
hamburgerDropdown.className = 'hamburger-menu-dropdown hidden';

const switchItem = document.createElement('button');
switchItem.className = 'hamburger-menu-item';
switchItem.textContent = 'Switch project/root…';
switchItem.addEventListener('click', () => {
  hamburgerDropdown.classList.add('hidden');
  rootSwitcherBtnEl.click();
});

const openFileItem = document.createElement('button');
openFileItem.className = 'hamburger-menu-item';
openFileItem.textContent = 'Open file…';
openFileItem.addEventListener('click', () => {
  hamburgerDropdown.classList.add('hidden');
  adhocMgr.openFilePicker();
});

hamburgerDropdown.appendChild(switchItem);
hamburgerDropdown.appendChild(openFileItem);
document.body.appendChild(hamburgerDropdown);

hamburgerBtnEl.addEventListener('click', (e) => {
  e.stopPropagation();
  const isHidden = hamburgerDropdown.classList.contains('hidden');
  hamburgerDropdown.classList.toggle('hidden');
  if (isHidden) {
    const rect = hamburgerBtnEl.getBoundingClientRect();
    hamburgerDropdown.style.top = `${rect.bottom + 4}px`;
    hamburgerDropdown.style.left = `${rect.left}px`;
  }
});

document.addEventListener('click', () => {
  hamburgerDropdown.classList.add('hidden');
});

const renderingEngine = new RenderingEngine();
const viewModeManager = new ViewModeManager(renderingEngine);

// Phase 18: in-place editing. `reloadFileFromDisk` is injected as EditManager's
// "Reload" conflict-resolution callback - a fresh, cache-bypassing GET /api/file
// followed by a full re-render, since FileManager.openFile()/fetchAndCache()
// would just return the (now-stale) cached content instead of hitting the network.
const editManager = new EditManager(fileManager, reloadFileFromDisk);
editManager.setViewModeToggle(viewModeManager);

async function reloadFileFromDisk(path: string): Promise<void> {
  try {
    const res = await fetch('/api/file?path=' + encodeURIComponent(path));
    if (!res.ok) return;
    const data = (await res.json()) as { content: string; mtimeMs: number };
    fileManager.updateContent(path, data.content);
    fileManager.setMtime(path, data.mtimeMs);
    if (appStore.state.currentPath === path) {
      appStore.setState((s) => ({ ...s, currentRaw: data.content }));
      await renderActiveFile();
    }
  } catch {
    // Best-effort: on failure the user just stays on the (stale) prior content.
  }
}

// Outline panel: a second tree-like nav element, sibling of the file tree
// (Phase 6). Built up here rather than in index.html since OutlineManager
// only needs a container element to own, not any particular markup. The
// title header lives OUTSIDE the element passed to OutlineManager, since
// render()/clear() both do panelEl.innerHTML = '' - a header inside that
// same element would be wiped on every rebuild.
const outlinePanelEl = document.createElement('div');
outlinePanelEl.id = 'outline-panel';
outlinePanelEl.className = 'outline-panel hidden';

const outlineHeaderEl = document.createElement('div');
outlineHeaderEl.className = 'outline-header';
const outlineTitleEl = document.createElement('span');
outlineTitleEl.className = 'outline-title';
outlineTitleEl.textContent = 'Outline';
outlineHeaderEl.appendChild(outlineTitleEl);
outlinePanelEl.appendChild(outlineHeaderEl);

const outlineContentEl = document.createElement('div');
outlineContentEl.className = 'outline-content';
outlinePanelEl.appendChild(outlineContentEl);

const outlineManager = new OutlineManager(outlineContentEl);

// Backlinks panel: sibling of the outline panel, same construction shape
// (Phase 17). navigateToFile is defined further below in this file (function
// declarations are hoisted), so it's safe to reference it here in a closure.
const backlinksPanelEl = document.createElement('div');
backlinksPanelEl.id = 'backlinks-panel';
backlinksPanelEl.className = 'backlinks-panel hidden';

const backlinksHeaderEl = document.createElement('div');
backlinksHeaderEl.className = 'backlinks-header';
const backlinksTitleEl = document.createElement('span');
backlinksTitleEl.className = 'backlinks-title';
backlinksTitleEl.textContent = 'Backlinks';
backlinksHeaderEl.appendChild(backlinksTitleEl);
backlinksPanelEl.appendChild(backlinksHeaderEl);

const backlinksContentEl = document.createElement('div');
backlinksContentEl.className = 'backlinks-content';
backlinksPanelEl.appendChild(backlinksContentEl);

const backlinksManager = new BacklinksManager(backlinksContentEl, (path) => void navigateToFile(path));

// --- Sidebar layout (sections registry + secondary column) ---------------------------------
//
// The registry owns physical placement of section wrappers (Files, Outline,
// Backlinks) into #sections-primary / #secondary-column per the persisted
// SidebarLayoutState, plus all drag-and-drop wiring for reorder/pop-out. See
// specs/sidebar-layout-preferences/TR.md §7.

const secondaryColumn = new SecondaryColumnManager(
  secondaryColumnEl,
  columnDividerEl,
  (widthPx) => {
    appStore.setState((s) => ({
      ...s,
      sidebarLayout: s.sidebarLayout
        ? { ...s.sidebarLayout, secondaryColumnWidth: widthPx }
        : defaultSidebarLayout(),
    }));
  },
  (collapsed) => {
    appStore.setState((s) => ({
      ...s,
      sidebarLayout: s.sidebarLayout
        ? { ...s.sidebarLayout, secondaryColumnCollapsed: collapsed }
        : defaultSidebarLayout(),
    }));
  },
);

const registry = new SectionRegistryManager(sectionsPrimaryEl, secondaryColumnEl);

registry.onLayoutChange = (layout) => {
  appStore.setState((s) => ({ ...s, sidebarLayout: layout }));
  const hasSecondary = layout.sections.some((sec) => sec.column === 'secondary');
  if (hasSecondary) {
    secondaryColumn.show(layout.secondaryColumnWidth, layout.secondaryColumnCollapsed);
    columnDividerEl.classList.remove('hidden');
  } else {
    secondaryColumn.hide();
    columnDividerEl.classList.add('hidden');
  }
};

// treeEl/outlinePanelEl/backlinksPanelEl are already in the DOM as direct
// children of #sidebar (built statically in index.html / above) - register()
// moves each into a .sidebar-section wrapper via standard appendChild move
// semantics, no manual removeChild needed.
registry.register({ id: 'files', title: 'Files', element: treeEl });
registry.register({ id: 'outline', title: 'Outline', element: outlinePanelEl });
registry.register({ id: 'backlinks', title: 'Backlinks', element: backlinksPanelEl });

// Apply persisted secondary column visibility on startup, mirroring the
// show/hide branch in onLayoutChange above.
{
  const layout = appStore.state.sidebarLayout;
  if (layout) {
    const hasSecondary = layout.sections.some((sec) => sec.column === 'secondary');
    if (hasSecondary) {
      secondaryColumn.show(layout.secondaryColumnWidth, layout.secondaryColumnCollapsed);
      columnDividerEl.classList.remove('hidden');
    }
  }
}

// Phase 19: AI suggest-edit. Constructed before CopyPopoverManager since the
// latter's onSuggestEdit callback closes over this instance.
const suggestEditManager = new SuggestEditManager({
  enterEditMode: () => editManager.enterEditMode(),
  markDirty: () => {
    const p = appStore.state.currentPath;
    if (p) editManager.markDirtyForPath(p);
  },
  getCurrentPath: () => appStore.state.currentPath,
  getFileContent: (p) => fileManager.getContent(p) ?? undefined,
});

// The old two-button #copy-popover is gone: a settled text selection opens
// the action menu directly, with Copy Markdown as its first row and the AI
// rows (presets + custom instruction) shown only in rendered view with a
// file open. Picking a preset or submitting custom text calls trigger().
const suggestMenuManager = new SuggestMenuManager();

// Right-click menu for tab-bar tabs (Close Tab / Close Other Tabs / Close
// Tabs to the Left / Close Tabs to the Right) - separate from suggestMenuManager
// above, which is the text-selection action menu.
const tabContextMenu = new TabContextMenuManager();

// Right-click menu for tree folder rows - just "Load Folder as Project" for
// now, so a plain ContextMenuManager is used directly rather than a
// dedicated wrapper module (compare tabContextMenu.ts, which has 4 actions).
const folderContextMenu = new ContextMenuManager('folder-context-menu');

// Right-click menu for markdown file rows in the tree (Rename / Copy
// Relative Path / Copy Root Path) - not offered for .html tree entries.
const fileContextMenu = new ContextMenuManager('file-context-menu');

// Right-click menu for rendered diagrams (mermaid/graphviz/d2 wraps) - Copy
// as PNG / Copy as JPEG.
const diagramContextMenu = new ContextMenuManager('diagram-context-menu');

const copyPopover = new CopyPopoverManager(
  { contentEl, scrollEl: mainEl },
  {
    onSelection: (markdown, range, path) => {
      suggestMenuManager.open(range, {
        showAiActions: path !== null && appStore.state.viewMode === 'rendered',
        onCopy: () => copyToClipboard(markdown),
        onSelect: (instruction, mode) => {
          if (path) void suggestEditManager.trigger(markdown, range, path, instruction, mode);
        },
      });
    },
    // A collapsed selection closes the menu - unless focus is inside it
    // (typing in the custom-instruction input collapses the selection).
    onSelectionCleared: () => {
      if (!suggestMenuManager.hasFocus()) suggestMenuManager.close();
    },
  },
);

// Seed FileManager's in-memory scroll map from whatever was persisted last
// session, so getScrollPosition() has something to return before any tab
// switch in *this* session would otherwise populate it.
for (const [path, top] of Object.entries(appStore.state.scrollPositions)) {
  fileManager.setScrollPosition(path, top);
}

/** Syncs FileManager's live scroll positions into state, then writes everything to localStorage. */
function persistState(): void {
  appStore.setState((s) => ({ ...s, scrollPositions: fileManager.getAllScrollPositions() }));
}

// Keeps the active tab's scroll position current even if the user reloads
// without switching tabs first (openFile only captures the *previous*
// tab's position, not continuous updates to the active one).
let scrollPersistTimer: ReturnType<typeof setTimeout> | null = null;
mainEl.addEventListener(
  'scroll',
  () => {
    const { currentPath } = appStore.state;
    if (!currentPath) return;
    fileManager.setScrollPosition(currentPath, mainEl.scrollTop);
    if (scrollPersistTimer) clearTimeout(scrollPersistTimer);
    scrollPersistTimer = setTimeout(persistState, 300);
  },
  { passive: true },
);

let lastTreeJson: TreeResponse | null = null;

// --- Root switcher modal helpers -----------------------------------------------------------

function showRootModal(): void {
  rootInputEl.value = lastTreeJson?.root ?? '';
  rootErrorEl.textContent = '';
  rootErrorEl.classList.add('hidden');
  rootModalEl.classList.remove('hidden');
  dirPicker.reset();
  rootInputEl.focus();
}

function hideRootModal(): void {
  rootModalEl.classList.add('hidden');
  rootErrorEl.textContent = '';
  rootErrorEl.classList.add('hidden');
  dirPicker.reset();
}

const ROOT_SWITCH_ERRORS: Record<string, string> = {
  invalid_path: 'Please enter a valid directory path.',
  not_found: 'Directory not found.',
  not_a_directory: 'Path is not a directory.',
};

const RENAME_ERRORS: Record<string, string> = {
  invalid_path: 'That file could not be found.',
  invalid_name: 'Please enter a valid .md filename.',
  not_found: 'That file could not be found.',
  already_exists: 'A file with that name already exists.',
  rename_failed: 'Could not rename the file.',
};

/**
 * Resets tree-scoped state for a root switch. Ad-hoc tabs (see
 * FileManager.isAdhocPath) are root-independent - their content lives in
 * FileManager's cache and the /api/adhoc store, not under any root - so they
 * (and the currently-active one, if it was ad-hoc) survive this reset and
 * stay in the tab bar; every tree-based tab and the tree-based active tab do
 * not.
 */
function resetStateForRootChange(newRoot: string): void {
  fileManager.clearAll();
  const { openTabs, currentPath, currentRaw } = appStore.state;
  const survivingTabs = openTabs.filter((p) => FileManager.isAdhocPath(p));
  const survivingCurrentPath = currentPath && FileManager.isAdhocPath(currentPath) ? currentPath : null;

  appStore.setState((s) => ({
    ...s,
    rootDir: newRoot,
    openTabs: survivingTabs,
    currentPath: survivingCurrentPath,
    currentRaw: survivingCurrentPath ? currentRaw : null,
    search: '',
    expandedPaths: new Set<string>(),
    hiddenFolders: new Set<string>(),
    scrollPositions: {},
    // Phase 18: performRootSwitch() already guards+discards any dirty edit
    // before this runs, so this should already be empty - explicit reset
    // here anyway, since every OTHER "reset everything" field above is, and
    // this is exactly the kind of state that must never survive a root
    // switch (unlike ad-hoc tabs, which deliberately do).
    dirtyPaths: new Set<string>(),
  }));
  editManager.syncEditButtonState(survivingCurrentPath);
  searchEl.value = '';
  document.querySelectorAll('.tree-label.active').forEach((el) => el.classList.remove('active'));
  outlineManager.clear();
  backlinksManager.clear();
  chat.reset();

  if (survivingCurrentPath) {
    toolbarPathEl.textContent = survivingCurrentPath;
    toolbarEl.classList.remove('hidden');
    tabbarEl.classList.remove('hidden');
    void renderActiveFile();
  } else {
    toolbarEl.classList.add('hidden');
    contentEl.style.display = 'none';
    placeholderEl.style.display = 'block';
    if (survivingTabs.length === 0) tabbarEl.classList.add('hidden');
  }
  renderTabs();
  persistState();
}

rootSwitcherBtnEl.addEventListener('click', (e) => {
  e.stopPropagation();
  showRootModal();
});

rootCancelEl.addEventListener('click', hideRootModal);

rootConfirmEl.addEventListener('click', () => void handleRootConfirm());

type RootSwitchResult = { ok: true; root: string } | { ok: false; error: string };

/**
 * POSTs a root change and, on success, applies every side effect a root
 * switch requires (record selection, reset app state, reload the tree).
 * Shared by the root-modal confirm flow and cross-root search-result
 * navigation - both need the exact same sequence, just different error UI.
 */
async function performRootSwitch(newRoot: string): Promise<RootSwitchResult> {
  // Phase 18: a root switch implicitly navigates away from every open tab -
  // guard it exactly like openFile()'s single-file navigation guard.
  const currentPath = appStore.state.currentPath;
  if (currentPath && editManager.isDirty(currentPath)) {
    if (!confirm('Discard unsaved changes?')) return { ok: false, error: 'cancelled' };
    await editManager.exitEditMode({ discard: true });
  }

  try {
    const res = await fetch('/api/root', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: newRoot }),
    });

    if (res.ok) {
      const data = (await res.json()) as { root: string };
      dirPicker.recordSelection(data.root);
      resetStateForRootChange(data.root);
      await loadTree();
      return { ok: true, root: data.root };
    }
    const data = (await res.json()) as { error?: string };
    return { ok: false, error: data.error ?? 'invalid_path' };
  } catch {
    return { ok: false, error: 'network' };
  }
}

async function handleRootConfirm(): Promise<void> {
  const newRoot = rootInputEl.value.trim();
  const result = await performRootSwitch(newRoot);
  if (result.ok) {
    hideRootModal();
  } else if (result.error !== 'cancelled') {
    // 'cancelled' means the user declined the unsaved-changes prompt - a
    // deliberate choice, not a failure, so no error banner for it.
    const message =
      result.error === 'network'
        ? 'Could not reach server.'
        : (ROOT_SWITCH_ERRORS[result.error] ?? 'An unexpected error occurred.');
    rootErrorEl.textContent = message;
    rootErrorEl.classList.remove('hidden');
  }
}

/**
 * Switches root to a tree folder via performRootSwitch(), for the folder
 * context menu's "Load Folder as Project" item. 'cancelled' (user declined
 * the unsaved-changes prompt) is a deliberate no-op; any other failure gets
 * an alert since there's no modal open here to show ROOT_SWITCH_ERRORS in.
 */
async function loadFolderAsProject(absPath: string): Promise<void> {
  const result = await performRootSwitch(absPath);
  if (!result.ok && result.error !== 'cancelled') {
    alert(ROOT_SWITCH_ERRORS[result.error] ?? 'Could not switch to that directory.');
  }
}

/**
 * Renames a tree .md file in place (same directory) via the file context
 * menu's "Rename" item. Warns before renaming an unsaved edit, since the
 * rename only touches the on-disk filename - it doesn't save pending edits
 * first. If the file was open, closes its old-path tab and reopens the
 * renamed path so the user keeps working on the same file without a stale
 * tab left behind; otherwise just refreshes the tree.
 */
async function renameFile(oldPath: string, currentName: string): Promise<void> {
  if (editManager.isDirty(oldPath) && !confirm('This file has unsaved changes that will not be saved. Rename anyway?')) {
    return;
  }

  const input = prompt('Rename to:', currentName);
  if (input === null) return; // cancelled
  const newName = input.trim();
  if (!newName || newName === currentName) return;

  try {
    const res = await fetch('/api/rename', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: oldPath, newName }),
    });
    const data = (await res.json()) as { path?: string; error?: string };
    if (!res.ok || !data.path) {
      alert(RENAME_ERRORS[data.error ?? ''] ?? 'Could not rename the file.');
      return;
    }

    const { openTabs } = appStore.state;
    const wasOpen = openTabs.includes(oldPath);
    if (wasOpen) {
      if (editManager.isEditMode() && appStore.state.currentPath === oldPath) {
        await editManager.exitEditMode({ discard: true });
      }
      closeTab(oldPath);
    }
    await loadTree();
    if (wasOpen) await openFile(data.path);
  } catch {
    alert('Could not reach server.');
  }
}

// --- Tree rendering & folder visibility -------------------------------------------------

function renderTree(nodes: TreeNode[], container: HTMLElement): void {
  const list = document.createElement('div');
  list.className = 'tree-list';
  const { expandedPaths } = appStore.state;

  for (const node of nodes) {
    if (node.type === 'dir') {
      const wrap = document.createElement('div');
      wrap.className = 'tree-dir';
      wrap.dataset.path = node.path;

      const label = document.createElement('div');
      label.className = 'tree-label';
      label.textContent = node.name;

      const isExpanded = expandedPaths.has(node.path);
      const childrenWrap = document.createElement('div');
      childrenWrap.className = 'tree-children' + (isExpanded ? '' : ' collapsed');
      renderTree(node.children ?? [], childrenWrap);

      label.addEventListener('click', () => {
        const wasCollapsed = childrenWrap.classList.contains('collapsed');
        animateHeightToggle(childrenWrap, wasCollapsed, 'collapsed');
        appStore.setState((s) => {
          const expandedPaths = new Set(s.expandedPaths);
          if (wasCollapsed) expandedPaths.add(node.path);
          else expandedPaths.delete(node.path);
          return { ...s, expandedPaths };
        });
        persistState();
      });

      label.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const root = lastTreeJson?.root;
        if (!root) return;
        const absPath = `${root}/${node.path}`;
        folderContextMenu.open(e.clientX, e.clientY, [
          { label: 'Load Folder as Project', onClick: () => void loadFolderAsProject(absPath) },
        ]);
      });

      wrap.appendChild(label);
      wrap.appendChild(childrenWrap);
      list.appendChild(wrap);
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'tree-file';

      const label = document.createElement('div');
      label.className = 'tree-label';
      const icon = node.fileType === 'html' ? '\u{1F310}' : '\u{1F4C4}';
      label.textContent = icon + ' ' + node.name;
      label.dataset.path = node.path;
      label.addEventListener('click', () => void openFile(node.path));

      if (node.fileType === 'md') {
        label.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          const root = lastTreeJson?.root;
          if (!root) return;
          fileContextMenu.open(e.clientX, e.clientY, [
            { label: 'Rename', onClick: () => void renameFile(node.path, node.name) },
            { label: 'Copy Relative Path', onClick: () => void copyToClipboard(node.path) },
            { label: 'Copy Root Path', onClick: () => void copyToClipboard(`${root}/${node.path}`) },
          ]);
        });
      }

      wrap.appendChild(label);
      list.appendChild(wrap);
    }
  }
  container.appendChild(list);
}

function applyTreeFilters(): void {
  treeEl.replaceChildren();
  const { hiddenFolders } = appStore.state;
  const visible = (lastTreeJson?.tree ?? []).filter((n) => !hiddenFolders.has(n.path));
  renderTree(visible, treeEl);
}

function reapplySearchAndActive(): void {
  const { search, currentPath } = appStore.state;
  if (search.trim()) searchManager.filterTree(search);
  if (currentPath) setActiveLabel(currentPath);
}

function renderFolderFilterPanel(): void {
  folderFilterListEl.replaceChildren();
  if (!lastTreeJson) return;
  const { hiddenFolders } = appStore.state;

  for (const node of lastTreeJson.tree) {
    if (node.type !== 'dir') continue;

    const row = document.createElement('div');
    row.className = 'folder-filter-row';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = 'folder-filter-' + node.path;
    checkbox.checked = !hiddenFolders.has(node.path);

    const label = document.createElement('label');
    label.htmlFor = checkbox.id;
    label.textContent = node.name;

    checkbox.addEventListener('change', () => {
      appStore.setState((s) => {
        const hiddenFolders = new Set(s.hiddenFolders);
        if (checkbox.checked) hiddenFolders.delete(node.path);
        else hiddenFolders.add(node.path);
        return { ...s, hiddenFolders };
      });
      persistState();
      applyTreeFilters();
      reapplySearchAndActive();
    });

    row.appendChild(checkbox);
    row.appendChild(label);
    folderFilterListEl.appendChild(row);
  }
}

async function loadTree(): Promise<void> {
  const res = await fetch('/api/tree');
  lastTreeJson = (await res.json()) as TreeResponse;
  // Derive a human-readable base name and update the root-switcher label.
  if (lastTreeJson.root) {
    const parts = lastTreeJson.root.split('/').filter(Boolean);
    const baseName = parts[parts.length - 1] ?? lastTreeJson.root;
    rootLabelEl.textContent = baseName + '/';
  }
  applyTreeFilters();
  renderFolderFilterPanel();
}

async function refreshTree(): Promise<void> {
  const refreshBtn = requireEl('refresh-tree');
  refreshBtn.classList.add('spinning');
  try {
    await loadTree();
    reapplySearchAndActive();
  } finally {
    refreshBtn.classList.remove('spinning');
  }
}

function setActiveLabel(path: string): HTMLElement | null {
  document.querySelectorAll('.tree-label.active').forEach((el) => el.classList.remove('active'));
  for (const label of document.querySelectorAll<HTMLElement>('.tree-file .tree-label')) {
    if (label.dataset.path === path) {
      label.classList.add('active');
      return label;
    }
  }
  return null;
}

requireEl('filter-folders').addEventListener('click', (e) => {
  e.stopPropagation();
  folderFilterPanelEl.classList.toggle('hidden');
});

// Outline panel toggle button - mirrors the "filter-folders" toggle above
// exactly: a toolbar button that flips the panel's `.hidden` class, no
// other mechanism.
const outlineToggleBtn = document.createElement('button');
outlineToggleBtn.id = 'outline-toggle';
outlineToggleBtn.className = 'icon-btn';
outlineToggleBtn.title = 'Show/hide outline';
outlineToggleBtn.innerHTML =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="12" x2="15" y2="12"></line><line x1="3" y1="18" x2="9" y2="18"></line></svg>';
toolbarViewClusterEl.appendChild(outlineToggleBtn);

outlineToggleBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const wasHidden = outlinePanelEl.classList.contains('hidden');
  animateHeightToggle(outlinePanelEl, wasHidden, 'hidden');
});

// Backlinks panel toggle button - mirrors outline-toggle exactly (Phase 17).
const backlinksToggleBtn = document.createElement('button');
backlinksToggleBtn.id = 'backlinks-toggle';
backlinksToggleBtn.className = 'icon-btn';
backlinksToggleBtn.title = 'Show/hide backlinks';
backlinksToggleBtn.innerHTML =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17H7a5 5 0 0 1 0-10h2"></path><path d="M15 7h2a5 5 0 0 1 0 10h-2"></path><line x1="8" y1="12" x2="16" y2="12"></line></svg>';
toolbarViewClusterEl.appendChild(backlinksToggleBtn);

backlinksToggleBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const wasHidden = backlinksPanelEl.classList.contains('hidden');
  animateHeightToggle(backlinksPanelEl, wasHidden, 'hidden');
});

document.addEventListener('click', (e) => {
  if (
    !folderFilterPanelEl.classList.contains('hidden') &&
    e.target instanceof Node &&
    !folderFilterPanelEl.contains(e.target) &&
    e.target !== document.getElementById('filter-folders')
  ) {
    folderFilterPanelEl.classList.add('hidden');
  }
  // Close root modal on click-outside (clicking the backdrop, not the inner card).
  if (
    !rootModalEl.classList.contains('hidden') &&
    e.target instanceof Node &&
    e.target === rootModalEl
  ) {
    hideRootModal();
  }
});

requireEl('filter-select-all').addEventListener('click', () => {
  appStore.setState((s) => ({ ...s, hiddenFolders: new Set<string>() }));
  persistState();
  applyTreeFilters();
  reapplySearchAndActive();
  renderFolderFilterPanel();
});

requireEl('filter-select-none').addEventListener('click', () => {
  if (!lastTreeJson) return;
  const tree = lastTreeJson.tree;
  appStore.setState((s) => {
    const hiddenFolders = new Set(s.hiddenFolders);
    for (const node of tree) {
      if (node.type === 'dir') hiddenFolders.add(node.path);
    }
    return { ...s, hiddenFolders };
  });
  persistState();
  applyTreeFilters();
  reapplySearchAndActive();
  renderFolderFilterPanel();
});

requireEl('refresh-tree').addEventListener('click', () => void refreshTree());

const themeManager = new ThemeManager();
themeManager.init(requireEl('theme-toggle') as HTMLButtonElement);

// --- Tab bar ------------------------------------------------------------------------------

function renderTabs(): void {
  tabbarEl.replaceChildren();
  const { openTabs, currentPath, dirtyPaths } = appStore.state;
  if (openTabs.length === 0) {
    tabbarEl.classList.add('hidden');
    return;
  }
  tabbarEl.classList.remove('hidden');

  openTabs.forEach((path, index) => {
    const tab = document.createElement('div');
    // dirtyPaths is checked here (not just toggled ad-hoc by editManager's
    // markDirty/clearDirty) so the indicator survives a renderTabs() rebuild
    // that happens to fire mid-edit.
    tab.className = 'tab' + (path === currentPath ? ' active' : '') + (dirtyPaths.has(path) ? ' is-dirty' : '');
    tab.title = path;

    tab.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      tabContextMenu.open(e.clientX, e.clientY, {
        onCloseTab: () => void closeTabs([path]),
        onCloseOthers: () => void closeTabs(openTabs.filter((_, i) => i !== index)),
        onCloseLeft: () => void closeTabs(openTabs.slice(0, index)),
        onCloseRight: () => void closeTabs(openTabs.slice(index + 1)),
        disableOthers: openTabs.length <= 1,
        disableLeft: index === 0,
        disableRight: index === openTabs.length - 1,
      });
    });

    const label = document.createElement('span');
    label.className = 'tab-label';
    label.textContent = path.slice(path.lastIndexOf('/') + 1);

    const closeBtn = document.createElement('button');
    closeBtn.className = 'tab-close';
    closeBtn.textContent = '×';
    closeBtn.title = 'Close tab';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (dirtyPaths.has(path) && !confirm('Discard unsaved changes?')) return;
      if (editManager.isEditMode() && appStore.state.currentPath === path) void editManager.exitEditMode({ discard: true });
      closeTab(path);
    });

    tab.appendChild(label);

    if (FileManager.isAdhocPath(path)) {
      const removeBtn = document.createElement('button');
      removeBtn.className = 'tab-remove-btn';
      removeBtn.textContent = '\u{1F5D1}'; // 🗑
      removeBtn.title = 'Remove permanently';
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void removeAdhocTab(path);
      });
      tab.appendChild(removeBtn);
    }

    tab.appendChild(closeBtn);
    tab.addEventListener('click', () => void openFile(path));
    tabbarEl.appendChild(tab);
  });
}

/**
 * Closes a batch of tabs (used by the tab-bar context menu's Close Other/Left/
 * Right actions). One combined confirm covers the whole batch rather than
 * prompting per-tab; exits edit mode first if the active tab is among them -
 * mirrors the single-tab close button's guards in renderTabs() above.
 */
async function closeTabs(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const { dirtyPaths, currentPath } = appStore.state;
  if (paths.some((p) => dirtyPaths.has(p)) && !confirm('Discard unsaved changes?')) return;
  if (currentPath && paths.includes(currentPath) && editManager.isEditMode()) {
    await editManager.exitEditMode({ discard: true });
  }
  for (const p of paths) closeTab(p);
}

function closeTab(path: string): void {
  const wasActive = appStore.state.currentPath === path;
  fileManager.closeTab(path);
  const { currentPath } = appStore.state;

  if (wasActive) {
    if (currentPath === null) {
      toolbarEl.classList.add('hidden');
      tabbarEl.classList.add('hidden');
      contentEl.style.display = 'none';
      placeholderEl.style.display = 'block';
      document.querySelectorAll('.tree-label.active').forEach((el) => el.classList.remove('active'));
      outlineManager.clear();
      backlinksManager.clear();
    } else {
      toolbarPathEl.textContent = currentPath;
      setActiveLabel(currentPath);
      void renderActiveFile();
    }
    editManager.syncEditButtonState(currentPath);
  }

  renderTabs();
  persistState();
}

/**
 * Permanently deletes an ad-hoc file's server-side record (best-effort - a
 * failed DELETE still closes the tab locally, since the file was only ever
 * meant to live for this session anyway) and closes its tab. Reuses the
 * existing closeTab() fallback/render logic exactly rather than duplicating
 * its "was this the active tab" branching.
 */
async function removeAdhocTab(path: string): Promise<void> {
  const id = parseInt(path.slice(6, path.lastIndexOf('/')), 10);
  try {
    await fetch(`/api/adhoc/${id}`, { method: 'DELETE' });
  } catch {
    console.error('[app] removeAdhocTab: DELETE failed for id', id);
  }
  closeTab(path);
}

// --- File open / render --------------------------------------------------------------------

/**
 * Rebuilds the heading outline from whatever is currently in `contentEl`.
 * Raw mode shows source text in a <pre>, not a rendered DOM with real
 * heading elements to scroll to - so it gets an explicit "unavailable"
 * state instead of running querySelectorAll against it (which would just
 * silently find nothing). Called after every content swap - full file
 * (re)render, tab switch, and view-mode toggle - so a stale outline from
 * the previous state never survives.
 */
function updateOutline(): void {
  const { viewMode } = appStore.state;
  outlineManager.clear();

  if (viewMode === 'raw') {
    const notice = document.createElement('div');
    notice.className = 'outline-empty';
    notice.textContent = 'Not available in Raw mode.';
    outlineContentEl.appendChild(notice);
    return;
  }

  outlineManager.render(outlineManager.buildOutline(contentEl));
}

// Generalized beyond its original mermaid-only name/selector so Graphviz's `.graphviz-wrap` and
// D2's `.d2-wrap` (same click-to-zoom shape: a wrap div containing a rendered <svg>) can reuse
// the identical lightbox wiring rather than duplicating this loop for each diagram engine.
function wireDiagramLightbox(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('.mermaid-wrap, .graphviz-wrap, .d2-wrap').forEach((wrap) => {
    wrap.addEventListener('click', () => {
      const svg = wrap.querySelector('svg');
      if (svg) openLightbox(svg);
    });

    wrap.addEventListener('contextmenu', (e) => {
      const svg = wrap.querySelector<SVGSVGElement>('svg');
      if (!svg) return;
      e.preventDefault();
      diagramContextMenu.open(e.clientX, e.clientY, [
        { label: 'Copy as PNG', onClick: () => void copySvgAsPng(svg) },
        { label: 'Copy as JPEG', onClick: () => void copySvgAsJpeg(svg) },
      ]);
    });
  });
}

/**
 * Renders `path` (an `.html`/`.htm` tab) as a sandboxed iframe with a
 * trust-toggle banner, per htmlViewer.ts. Called fresh on every
 * open/tab-switch - the enabled-scripts state is never cached here, so
 * switching away and back always defaults back to sandboxed, as designed.
 */
function renderHtmlFile(path: string): void {
  contentEl.replaceChildren();
  outlineManager.clear();
  backlinksManager.clear();

  let iframe = htmlViewer.render(path, contentEl);
  const banner = htmlViewer.buildTrustBanner(() => {
    iframe = htmlViewer.enableScripts(iframe);
    htmlViewer.hideTrustBanner(banner);
  });
  // Defensive: the banner's button lives inside contentEl, which has its
  // own click listener (for [data-doc-link] navigation) that could in
  // principle sit alongside other delegated parent-element handlers (see
  // memory-bank/activeContext.md's history of Escape/event-handling bugs) -
  // stop the click from bubbling past the banner so no ancestor listener
  // ever mistakes this for a tab-switch/close/navigation click.
  banner.addEventListener('click', (e) => e.stopPropagation());
  contentEl.insertBefore(banner, iframe);
}

/**
 * Renders an ad-hoc (dropped/picked) `.html`/`.htm` tab as a sandboxed
 * `srcdoc` iframe built from in-memory `content`, mirroring `renderHtmlFile`
 * for tree-based HTML files but without any `/raw-html?path=` server
 * round-trip - ad-hoc content never lives under the active root.
 */
function renderAdhocHtmlFile(_path: string, content: string): void {
  contentEl.replaceChildren();
  outlineManager.clear();
  backlinksManager.clear();

  let iframe = htmlViewer.renderFromContent(content, contentEl);
  const banner = htmlViewer.buildTrustBanner(() => {
    // enableScripts() copies iframe.src, which is empty for a srcdoc iframe -
    // rebuild inline instead of reusing that helper for the ad-hoc path.
    const replacement = document.createElement('iframe');
    replacement.className = iframe.className;
    replacement.sandbox.value = 'allow-same-origin allow-scripts';
    replacement.srcdoc = content;
    iframe.replaceWith(replacement);
    iframe = replacement;
    htmlViewer.hideTrustBanner(banner);
  });
  banner.addEventListener('click', (e) => e.stopPropagation());
  contentEl.insertBefore(banner, iframe);
}

async function renderActiveFile(): Promise<void> {
  const { currentPath, currentRaw, viewMode } = appStore.state;
  placeholderEl.style.display = 'none';
  contentEl.style.display = 'block';
  suggestMenuManager.close();
  updatePresentButtonVisibility();
  editManager.syncEditButtonState(currentPath);

  if (currentPath && FileManager.isAdhocPath(currentPath)) {
    // currentRaw can be stale-null here: the generic fileManager.openFile()
    // path (used when re-clicking an already-open tab in the tab bar) only
    // populates currentRaw for paths literally ending in ".md" - ad-hoc
    // ".markdown"/".html"/".htm" tabs (any extension other than exactly
    // ".md") reselected that way get currentRaw reset to null even though
    // the real content is still sitting in FileManager's cache (which
    // clearAll() explicitly preserves for ad-hoc paths). Fall back to that
    // cache rather than treating this as "never loaded".
    const adhocContent = currentRaw ?? fileManager.getContent(currentPath);

    if (/\.html?$/i.test(currentPath)) {
      renderAdhocHtmlFile(currentPath, adhocContent ?? '');
      return;
    }

    if (adhocContent === null) {
      contentEl.replaceChildren();
      const p = document.createElement('p');
      p.textContent = 'Could not load file.';
      contentEl.appendChild(p);
      outlineManager.clear();
      backlinksManager.clear();
      return;
    }

    const rendered = renderingEngine.render(adhocContent, viewMode);
    contentEl.replaceChildren(rendered);
    updateOutline();
    // Ad-hoc paths (adhoc:<id>/<filename>) are not root-relative and have no
    // server-resolvable path for GET /api/backlinks - always clear, never fetch.
    backlinksManager.clear();
    await renderingEngine.runMermaid(rendered);
    await renderingEngine.runGraphviz(rendered);
    await renderingEngine.runD2(rendered);
    wireDiagramLightbox(rendered);
    mainEl.scrollTop = fileManager.getScrollPosition(currentPath);
    return;
  }

  if (currentPath && /\.html?$/i.test(currentPath)) {
    renderHtmlFile(currentPath);
    return;
  }

  if (currentRaw === null) {
    contentEl.replaceChildren();
    const p = document.createElement('p');
    p.textContent = 'Could not load file.';
    contentEl.appendChild(p);
    // A failed/never-loaded file still swaps out contentEl's children -
    // detaching whatever heading elements the outline's stale entries
    // pointed at - so the outline must be cleared here too, or its old
    // entries would silently scrollIntoView() on detached elements.
    outlineManager.clear();
    backlinksManager.clear();
    return;
  }

  const rendered = renderingEngine.render(currentRaw, viewMode);
  contentEl.replaceChildren(rendered);
  // rendered is now live in the DOM - heading elements are real and
  // scrollable, safe to hand to the outline builder (or clear it out, in
  // Raw mode - see updateOutline's doc comment).
  updateOutline();
  // Backlinks are file-level, not view-mode-dependent (unlike outline, which
  // rebuilds from the raw/rendered DOM) - fetch once per real file load here,
  // not from updateOutline()/afterModeChange(), so a Raw<->Rendered toggle on
  // the same file never re-fetches or clears the panel.
  if (currentPath) void backlinksManager.update(currentPath);
  await renderingEngine.runMermaid(rendered);
  await renderingEngine.runGraphviz(rendered);
  await renderingEngine.runD2(rendered);
  wireDiagramLightbox(rendered);

  if (currentPath) mainEl.scrollTop = fileManager.getScrollPosition(currentPath);
}

async function openFile(path: string): Promise<void> {
  // Phase 18: guard against navigating away from unsaved edits. Checked here
  // (rather than wrapping every caller - tree clicks, tab clicks, palette,
  // in-doc links, all ultimately call openFile()) since this is the one
  // function every navigation path already funnels through.
  const previousPath = appStore.state.currentPath;
  if (previousPath && previousPath !== path && editManager.isDirty(previousPath)) {
    if (!confirm('Discard unsaved changes?')) return;
    await editManager.exitEditMode({ discard: true });
  }

  const previousScrollTop = mainEl.scrollTop;
  await fileManager.openFile(path, previousScrollTop);

  const { currentPath } = appStore.state;
  if (currentPath) {
    toolbarPathEl.textContent = currentPath;
    toolbarEl.classList.remove('hidden');
    setActiveLabel(currentPath);
  }
  renderTabs();
  persistState();

  await renderActiveFile();
}

/**
 * Opens a newly-ingested ad-hoc file (from AdhocManager's drag-and-drop /
 * file-picker callback, or from rehydrateAdhocTabs() on startup) as a tab.
 * Synchronous handoff to fileManager.openAdhocFile() - content is already in
 * hand, no fetch needed - followed by the same toolbar/tab-bar/persist/render
 * bookkeeping openFile() does for tree-based files.
 */
async function openAdhocTab(
  id: number,
  filename: string,
  content: string,
  _fileType: 'md' | 'html',
): Promise<void> {
  const previousPath = appStore.state.currentPath;
  if (previousPath && editManager.isDirty(previousPath)) {
    if (!confirm('Discard unsaved changes?')) return;
    await editManager.exitEditMode({ discard: true });
  }

  const path = `adhoc:${id}/${filename}`;
  fileManager.openAdhocFile(path, content, mainEl.scrollTop);
  const { currentPath } = appStore.state;
  if (currentPath) {
    toolbarPathEl.textContent = currentPath;
    toolbarEl.classList.remove('hidden');
  }
  renderTabs();
  persistState();
  await renderActiveFile();
}

/**
 * Opens `path` in the current root, unless `root` is given and differs from
 * the active root - then switches root first (cross-root search results
 * carry the root they were found under; same-root results and every other
 * caller omit it and get today's exact behavior).
 */
async function navigateToFile(path: string, root?: string): Promise<void> {
  if (root && root !== appStore.state.rootDir) {
    const result = await performRootSwitch(root);
    if (!result.ok) {
      // 'cancelled' means the user declined the unsaved-changes prompt - a
      // deliberate choice, not a failure, so no error message for it.
      if (result.error === 'cancelled') return;
      placeholderEl.style.display = 'none';
      contentEl.style.display = 'block';
      contentEl.replaceChildren();
      const p = document.createElement('p');
      p.textContent = 'Could not switch to that directory.';
      contentEl.appendChild(p);
      return;
    }
  }

  const topLevel = path.split('/')[0];
  if (appStore.state.hiddenFolders.has(topLevel)) {
    appStore.setState((s) => {
      const hiddenFolders = new Set(s.hiddenFolders);
      hiddenFolders.delete(topLevel);
      return { ...s, hiddenFolders };
    });
    applyTreeFilters();
    renderFolderFilterPanel();
  }
  const expandedPaths = new Set(appStore.state.expandedPaths);
  expandAncestors(path, expandedPaths);
  appStore.setState((s) => ({ ...s, expandedPaths }));
  await openFile(path);
  const activeLabel = document.querySelector<HTMLElement>('.tree-label.active');
  activeLabel?.scrollIntoView({ block: 'center' });
}

contentEl.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  const link = target.closest<HTMLElement>('[data-doc-link]');
  if (!link) return;
  e.preventDefault();
  void navigateToFile(link.dataset.docLink ?? '');
});

toolbarPathEl.title = 'Reveal in folder tree';
toolbarPathEl.addEventListener('click', () => {
  const { currentPath } = appStore.state;
  if (!currentPath) return;
  const expandedPaths = new Set(appStore.state.expandedPaths);
  expandAncestors(currentPath, expandedPaths);
  appStore.setState((s) => ({ ...s, expandedPaths }));
  persistState();
  const activeLabel = document.querySelector<HTMLElement>('.tree-label.active');
  activeLabel?.scrollIntoView({ block: 'center' });
});

// --- View mode toggle (diagrams must be re-run/re-wired after a raw->rendered switch) --------

viewModeManager.init();

function afterModeChange(): void {
  // ViewModeManager has already swapped contentEl's children by the time
  // this runs (registered after its own click handler on the same
  // buttons) - rebuild/clear the outline from that fresh content before
  // doing anything diagram-specific.
  updateOutline();

  const { viewMode, currentRaw } = appStore.state;
  if (viewMode !== 'rendered' || currentRaw === null) return;
  void Promise.all([
    renderingEngine.runMermaid(contentEl),
    renderingEngine.runGraphviz(contentEl),
    renderingEngine.runD2(contentEl),
  ]).then(() => wireDiagramLightbox(contentEl));
}

requireEl('mode-rendered').addEventListener('click', afterModeChange);
requireEl('mode-raw').addEventListener('click', afterModeChange);

// --- Mermaid lightbox ------------------------------------------------------------------------

function openLightbox(svgEl: SVGElement): void {
  lightboxCanvasEl.replaceChildren();
  const clone = svgEl.cloneNode(true) as SVGElement;
  clone.removeAttribute('width');
  clone.removeAttribute('height');
  clone.style.width = '100%';
  clone.style.height = '100%';
  clone.style.maxWidth = 'none';
  clone.style.maxHeight = 'none';
  lightboxCanvasEl.appendChild(clone);
  lightboxEl.classList.add('open');

  panZoomInstance?.destroy();
  panZoomInstance = null;
  // svg-pan-zoom's fit/center options measure the container's live layout
  // box synchronously at construction time. The 'open' class toggle above
  // does not guarantee the browser has finished layout by the very next
  // line of JS, so defer construction to the next animation frame - after
  // the now-visible lightbox has been laid out and painted - to avoid an
  // off-center/wrongly-scaled initial fit that compounds into clipping on
  // subsequent zoom/pan.
  requestAnimationFrame(() => {
    panZoomInstance = svgPanZoom(clone, {
      zoomEnabled: true,
      controlIconsEnabled: false,
      fit: true,
      center: true,
      minZoom: 0.2,
      maxZoom: 20,
    });
  });
}

/**
 * Closes whatever the `#lightbox` overlay is currently showing. Shared by
 * the zoom-close button, backdrop click, and the Escape-key chain below -
 * a single generic "close the overlay" entry point that branches on which
 * of the two lightbox consumers (Mermaid zoom vs. presentation mode) is
 * currently active, rather than each caller needing to know which mode is
 * live.
 */
function closeLightbox(): void {
  if (presentationActive) {
    exitPresentation();
    return;
  }
  lightboxEl.classList.remove('open');
  panZoomInstance?.destroy();
  panZoomInstance = null;
  lightboxCanvasEl.replaceChildren();
}

requireEl('zoom-in').addEventListener('click', () => panZoomInstance?.zoomIn());
requireEl('zoom-out').addEventListener('click', () => panZoomInstance?.zoomOut());
requireEl('zoom-reset').addEventListener('click', () => {
  panZoomInstance?.resetZoom();
  panZoomInstance?.center();
});
requireEl('zoom-close').addEventListener('click', closeLightbox);

lightboxEl.addEventListener('click', (e) => {
  if (e.target === lightboxEl) closeLightbox();
});

// --- Markdown presentation mode ---------------------------------------------------------------
//
// Reuses the #lightbox overlay built above for Mermaid zoom - same fixed
// full-screen backdrop, same `.open` class, same closeLightbox()/Escape
// wiring - rather than building a second full-screen scaffold. The zoom
// controls and the presentation controls are mutually exclusive (only one
// mode ever has the lightbox open at a time), so they're swapped via
// hidden-class toggles on the same toolbar row instead of two competing
// overlays.

/**
 * Splits raw markdown into slide sections on lines that are exactly `---`
 * on their own line AND have a blank line (or the start/end of the file) on
 * BOTH sides - except when those delimiters are YAML frontmatter's
 * opening/closing markers. The blank-line requirement is what mirrors
 * Marp's own disambiguation rule and is load-bearing, not cosmetic: without
 * it, a Markdown setext H2 heading (`Heading\n---`, whose `---` sits
 * directly under the heading text with no blank line between them) would be
 * misread as a slide break, splitting the heading away from its own
 * content AND stripping the very `---` that makes it render as a heading at
 * all (it would fall back to a plain paragraph). The first `---` is a
 * frontmatter delimiter only if it is the file's very first line AND a
 * matching closing `---` appears later in the document; every other
 * blank-line-bounded bare `---` is a slide break. A document with zero
 * slide-break lines (frontmatter/setext headings aside) yields a single
 * slide containing the whole text - never an error/empty result.
 */
function splitIntoSlides(raw: string): string[] {
  const lines = raw.split('\n');

  let frontmatterEndIndex = -1;
  if (lines.length > 0 && lines[0].trim() === '---') {
    for (let i = 1; i < lines.length; i++) {
      if (lines[i].trim() === '---') {
        frontmatterEndIndex = i;
        break;
      }
    }
  }

  // Treats the file's start/end as an implicit blank line, so a delimiter
  // flush against either edge of the document still counts as bounded.
  const isBlank = (i: number): boolean => i < 0 || i >= lines.length || lines[i].trim() === '';

  const slides: string[] = [];
  let current: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const isFrontmatterDelimiter =
      frontmatterEndIndex !== -1 && (i === 0 || i === frontmatterEndIndex);
    const isSlideBreak =
      !isFrontmatterDelimiter && lines[i].trim() === '---' && isBlank(i - 1) && isBlank(i + 1);

    if (isSlideBreak) {
      slides.push(current.join('\n'));
      current = [];
    } else {
      current.push(lines[i]);
    }
  }
  slides.push(current.join('\n'));

  // A delimiter flush against the start/end of the file (treated as
  // "bounded" above) produces a purely-blank leading/trailing slide rather
  // than real content - drop those artifacts, but never past a single
  // element, so a genuinely empty file still yields exactly one (empty)
  // slide per this function's "never an empty result" contract.
  while (slides.length > 1 && slides[0].trim() === '') slides.shift();
  while (slides.length > 1 && slides[slides.length - 1].trim() === '') slides.pop();

  return slides;
}

// "Present" toolbar button - created dynamically (like outline-toggle above)
// rather than added to index.html, so this feature's whole footprint lives
// in this one module. Visible for markdown tabs with real content, and for
// HTML tabs (Task 7 - presenting a pre-built HTML deck full-screen); hidden
// only for the "Could not load file" markdown error state.
const presentBtn = document.createElement('button');
presentBtn.id = 'present-btn';
presentBtn.className = 'hidden';
presentBtn.title = 'Present as full-screen slides';
presentBtn.textContent = '▶ Present';
toolbarActionClusterEl.appendChild(presentBtn);

/** Shows/hides the Present button based on the active tab's file type and load state. */
function updatePresentButtonVisibility(): void {
  const { currentPath, currentRaw } = appStore.state;
  if (!currentPath) {
    presentBtn.classList.add('hidden');
    return;
  }
  const isHtml = /\.html?$/i.test(currentPath);
  const canPresent = isHtml || currentRaw !== null;
  presentBtn.classList.toggle('hidden', !canPresent);
}

// Presentation controls, injected into the existing #lightbox-toolbar ahead
// of the Mermaid zoom buttons (which get hidden for the duration of a
// presentation, per the mutual-exclusivity note above).
const lightboxToolbarEl = requireEl('lightbox-toolbar');
const zoomInBtn = requireEl<HTMLButtonElement>('zoom-in');
const zoomOutBtn = requireEl<HTMLButtonElement>('zoom-out');
const zoomResetBtn = requireEl<HTMLButtonElement>('zoom-reset');

const presentationControlsEl = document.createElement('div');
presentationControlsEl.id = 'lightbox-presentation-controls';
presentationControlsEl.classList.add('hidden');

const presentationPrevBtn = document.createElement('button');
presentationPrevBtn.id = 'presentation-prev';
presentationPrevBtn.type = 'button';
presentationPrevBtn.textContent = '← Prev';

const presentationCounterEl = document.createElement('span');
presentationCounterEl.id = 'presentation-counter';

const presentationNextBtn = document.createElement('button');
presentationNextBtn.id = 'presentation-next';
presentationNextBtn.type = 'button';
presentationNextBtn.textContent = 'Next →';

presentationControlsEl.appendChild(presentationPrevBtn);
presentationControlsEl.appendChild(presentationCounterEl);
presentationControlsEl.appendChild(presentationNextBtn);
lightboxToolbarEl.insertBefore(presentationControlsEl, lightboxToolbarEl.firstChild);

let presentationActive = false;
let presentationKind: 'markdown' | 'html' | null = null;
let presentationSlides: string[] = [];
let presentationIndex = 0;

function renderPresentationSlide(): void {
  lightboxCanvasEl.replaceChildren();
  const slideMarkdown = presentationSlides[presentationIndex] ?? '';
  const rendered = renderingEngine.render(slideMarkdown, 'rendered');
  lightboxCanvasEl.appendChild(rendered);
  void renderingEngine.runMermaid(rendered);
  void renderingEngine.runGraphviz(rendered);
  void renderingEngine.runD2(rendered);

  presentationCounterEl.textContent = `${presentationIndex + 1} / ${presentationSlides.length}`;
  presentationPrevBtn.disabled = presentationIndex === 0;
  presentationNextBtn.disabled = presentationIndex >= presentationSlides.length - 1;
}

/**
 * Presents `currentPath` as a full-screen HTML deck, reusing the same
 * `/raw-html` iframe route normal viewing uses but with `allow-scripts`
 * enabled by default (see htmlViewer.renderForPresentation's doc comment
 * for the rationale) - a plain-language note explains the difference to the
 * user. No slide nav controls: an HTML deck (e.g. reveal.js/Marp export)
 * drives its own navigation via its embedded JS, which is exactly what
 * enabling scripts unlocks.
 */
function openHtmlPresentation(path: string): void {
  lightboxCanvasEl.replaceChildren();
  const note = htmlViewer.buildPresentationNote();
  lightboxCanvasEl.appendChild(note);
  const iframe = htmlViewer.renderForPresentation(path, lightboxCanvasEl);

  // Real decks (reveal.js/Marp) commonly focus their own container on load
  // to capture arrow-key navigation - once that happens, keydown events
  // fire against the IFRAME'S OWN document, which never bubbles to this
  // page's document-level Escape chain (frame boundaries block event
  // propagation regardless of capture/bubble phase). `allow-same-origin`
  // (see htmlViewer.ts) makes `contentDocument` reachable, so mirror just
  // the Escape case here rather than leaving presentation un-exitable via
  // keyboard whenever the deck's content has focus. No explicit teardown
  // needed - this listener dies with the iframe itself, which
  // `lightboxCanvasEl.replaceChildren()` (here and in `exitPresentation()`)
  // always discards before the next presentation starts.
  iframe.addEventListener('load', () => {
    try {
      iframe.contentDocument?.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') exitPresentation();
      });
    } catch {
      // Cross-origin or otherwise inaccessible - the visible "Close" button
      // in the lightbox toolbar remains available as a mouse fallback.
    }
  });

  presentationControlsEl.classList.add('hidden');
}

function openPresentation(): void {
  const { currentPath, currentRaw } = appStore.state;
  if (!currentPath) return;

  const isHtml = /\.html?$/i.test(currentPath);
  if (!isHtml && currentRaw === null) return;

  presentationActive = true;
  presentationKind = isHtml ? 'html' : 'markdown';

  zoomInBtn.classList.add('hidden');
  zoomOutBtn.classList.add('hidden');
  zoomResetBtn.classList.add('hidden');

  lightboxEl.classList.add('open');
  lightboxEl.classList.add('presentation-mode');

  if (isHtml) {
    openHtmlPresentation(currentPath);
  } else {
    presentationSlides = splitIntoSlides(currentRaw as string);
    presentationIndex = 0;
    presentationControlsEl.classList.remove('hidden');
    renderPresentationSlide();
  }
}

function exitPresentation(): void {
  presentationActive = false;
  presentationKind = null;
  presentationSlides = [];
  presentationIndex = 0;

  lightboxEl.classList.remove('open');
  lightboxEl.classList.remove('presentation-mode');
  lightboxCanvasEl.replaceChildren();

  presentationControlsEl.classList.add('hidden');
  zoomInBtn.classList.remove('hidden');
  zoomOutBtn.classList.remove('hidden');
  zoomResetBtn.classList.remove('hidden');
}

function goToNextSlide(): void {
  if (presentationIndex >= presentationSlides.length - 1) return;
  presentationIndex += 1;
  renderPresentationSlide();
}

function goToPrevSlide(): void {
  if (presentationIndex <= 0) return;
  presentationIndex -= 1;
  renderPresentationSlide();
}

presentBtn.addEventListener('click', openPresentation);
presentationNextBtn.addEventListener('click', goToNextSlide);
presentationPrevBtn.addEventListener('click', goToPrevSlide);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    // Presentation mode is the new highest-priority check in this chain -
    // ahead of palette/dirPicker/chat/root-modal/lightbox - so Escape always
    // exits a live presentation first, no matter what else might also be
    // open. dirPicker's dropdown outranks chat (see below) since chat is a
    // persistent side panel that can stay open while the dropdown is shown;
    // every other case is unchanged from before this feature.
    if (presentationActive) {
      exitPresentation();
    } else if (tabContextMenu.isOpen()) {
      // Transient right-click popup, same rank as suggestMenuManager below -
      // checked first here only because it's the newer addition; the two
      // never coexist (one opens from the tab bar, the other from a text
      // selection inside #content).
      tabContextMenu.close();
    } else if (folderContextMenu.isOpen()) {
      // Same rank as tabContextMenu above - the two right-click popups never
      // coexist (one opens from the tab bar, the other from the tree).
      folderContextMenu.close();
    } else if (fileContextMenu.isOpen()) {
      // Same rank as folderContextMenu above - a tree row is either a file
      // or a folder, never both, so these two never coexist either.
      fileContextMenu.close();
    } else if (suggestMenuManager.isOpen()) {
      // Phase 20: the action menu opens BEFORE the result panel in the normal
      // flow (pick an action -> menu closes -> result panel opens), so it's
      // the outermost of the two and must be checked first here.
      suggestMenuManager.close();
    } else if (suggestEditManager.isOpen()) {
      // Phase 19: a transient, explicitly-triggered overlay - same rank as
      // palette below (both close before anything else), checked first here
      // only because it's the newer addition; the two never coexist in
      // practice since the suggest flow starts from the selection action
      // menu, not the palette.
      suggestEditManager.closePanel();
    } else if (palette.isOpen()) {
      palette.close();
    } else if (!hamburgerDropdown.classList.contains('hidden')) {
      // Outranks dirPicker/chat/rootModal below: reachable only via a click
      // on #sidebar-hamburger-btn, and the document-level click listener
      // that closes this dropdown on any other click already makes it
      // mutually exclusive in practice with the root modal (opening it
      // - whether via this menu's own "Switch project/root..." item, which
      // hides the dropdown itself as an explicit side effect, or via the
      // root-switcher button directly - always closes this dropdown first)
      // and with the mermaid lightbox (opening a diagram's click bubbles to
      // the same document listener). The one case where it CAN coexist with
      // another open overlay is the persistent chat side panel, which never
      // closes on outside clicks - so it must outrank chat here, same
      // reasoning as dirPicker's dropdown outranking chat below. It could
      // also coexist with the palette if Ctrl/Cmd+P is pressed while this
      // dropdown is open (a keydown, not a click, so the document click
      // listener never fires) - palette is checked first above since it was
      // opened more recently in that scenario.
      hamburgerDropdown.classList.add('hidden');
    } else if (dirPicker.isDropdownOpen()) {
      // Must outrank chat: the dir-suggestion dropdown can be open at the
      // same time as the chat panel (chat is a persistent side panel, not
      // modal), and the transient dropdown should close first - same
      // reasoning as it outranking rootModal below.
      dirPicker.closeDropdown();
    } else if (chat.isOpen()) {
      chat.close();
    } else if (!rootModalEl.classList.contains('hidden')) {
      hideRootModal();
    } else {
      closeLightbox();
    }
    return;
  }

  if (!presentationActive || presentationKind !== 'markdown') return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    e.preventDefault();
    goToNextSlide();
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    e.preventDefault();
    goToPrevSlide();
  }
});

// --- Search -------------------------------------------------------------------------------

const searchManager = new SearchManager({ treeEl, contentMatchesEl }, navigateToFile);

searchEl.addEventListener('input', () => {
  const raw = searchEl.value;
  searchManager.filterTree(raw);
  appStore.setState((s) => ({ ...s, search: raw }));
  persistState();
  searchManager.scheduleContentSearch(raw);
});

// --- Init ---------------------------------------------------------------------------------

copyPopover.init();

/**
 * Re-fetches content for every ad-hoc tab persisted in `openTabs` (ad-hoc
 * content lives only in the /api/adhoc store and FileManager's in-memory
 * cache, neither of which survives a page reload) and repopulates
 * FileManager's cache via openAdhocFile() for each. A tab whose id 404s
 * (e.g. deleted server-side, or the dev server restarted) is dropped from
 * openTabs rather than left dangling.
 *
 * openAdhocFile() sets state.currentPath as a side effect on every call, so
 * looping it over multiple ad-hoc tabs would otherwise leave currentPath
 * pointing at whichever ad-hoc tab happened to be last in the loop - this
 * captures the true persisted currentPath/currentRaw up front and restores
 * it explicitly afterward, independent of loop order.
 */
async function rehydrateAdhocTabs(): Promise<void> {
  const { openTabs, currentPath: originalCurrentPath, currentRaw: originalCurrentRaw } = appStore.state;
  const adhocTabs = openTabs.filter((p) => FileManager.isAdhocPath(p));
  if (adhocTabs.length === 0) return;

  const results = await Promise.allSettled(
    adhocTabs.map(async (path) => {
      const id = parseInt(path.slice(6, path.lastIndexOf('/')), 10);
      const res = await fetch(`/api/adhoc/${id}`);
      if (!res.ok) return { path, ok: false as const };
      const data = (await res.json()) as { content: string };
      return { path, ok: true as const, content: data.content };
    }),
  );

  const validPaths = new Set<string>();
  for (const r of results) {
    if (r.status === 'fulfilled' && r.value.ok) {
      fileManager.openAdhocFile(r.value.path, r.value.content);
      validPaths.add(r.value.path);
    }
  }

  const cleanedTabs = openTabs.filter((p) => !FileManager.isAdhocPath(p) || validPaths.has(p));

  // openAdhocFile() above mutated currentPath as a side effect for each ad-hoc
  // tab it touched - restore whichever path was ACTUALLY current before this
  // loop ran, rather than leaving it on the last-processed ad-hoc tab.
  if (originalCurrentPath && FileManager.isAdhocPath(originalCurrentPath)) {
    if (validPaths.has(originalCurrentPath)) {
      appStore.setState((s) => ({
        ...s,
        openTabs: cleanedTabs,
        currentPath: originalCurrentPath,
        currentRaw: fileManager.getContent(originalCurrentPath),
      }));
    } else {
      // The originally-active ad-hoc tab 404'd - fall back to no active tab.
      // (Matches closeTab()'s existing fallback-to-null convention rather
      // than guessing another tab should become active.)
      appStore.setState((s) => ({ ...s, openTabs: cleanedTabs, currentPath: null, currentRaw: null }));
    }
  } else {
    // Original current tab was a tree-based path (or null) - leave it exactly
    // as persisted; only openTabs needs the 404-cleanup applied.
    appStore.setState((s) => ({ ...s, openTabs: cleanedTabs, currentPath: originalCurrentPath, currentRaw: originalCurrentRaw }));
  }
}

async function init(): Promise<void> {
  dirPicker.init();

  // Enter submits the root switch, unless dirPicker already consumed the
  // keypress to accept a highlighted dropdown suggestion (it calls
  // preventDefault() in that case). Listener is attached after dirPicker's
  // own keydown listener so this check runs second.
  rootInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.defaultPrevented) {
      void handleRootConfirm();
    }
  });

  palette.init();
  chat.init();
  editManager.init();

  // Task 9: Restore persisted root directory before loading the tree.
  // If the saved rootDir is non-empty, attempt to re-apply it on the server.
  // On any failure (bad path, network error) we silently clear rootDir so the
  // server continues using its compiled-in default.
  const { rootDir } = appStore.state;
  if (rootDir) {
    try {
      const res = await fetch('/api/root', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: rootDir }),
      });
      if (!res.ok) {
        appStore.setState((s) => ({ ...s, rootDir: '' }));
        persistState();
      }
    } catch {
      appStore.setState((s) => ({ ...s, rootDir: '' }));
      persistState();
    }
  }

  await rehydrateAdhocTabs();

  await loadTree();
  renderTabs();

  const { search } = appStore.state;
  if (search) {
    searchEl.value = search;
    searchManager.filterTree(search);
    await searchManager.searchContent(search.trim());
  }

  // Re-read currentPath here rather than reusing an earlier destructure -
  // rehydrateAdhocTabs() above may have changed it (e.g. dropped it to null
  // if the persisted ad-hoc tab 404'd).
  const { currentPath } = appStore.state;
  if (currentPath && FileManager.isAdhocPath(currentPath)) {
    toolbarPathEl.textContent = currentPath;
    toolbarEl.classList.remove('hidden');
    await renderActiveFile();
  } else if (currentPath) {
    await openFile(currentPath);
  }
}

void init();
