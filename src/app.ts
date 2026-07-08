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
import { StateManager } from './state';
import { FileManager } from './fileManager';
import { RenderingEngine } from './rendering';
import { ViewModeManager } from './viewModes';
import { CopyPopoverManager } from './copyPopover';
import { SearchManager } from './searchManager';
import { DirPickerManager } from './dirPicker';
import { PaletteManager } from './paletteManager';
import { OutlineManager } from './outlineManager';
import { expandAncestors } from './domHelpers';
import * as htmlViewer from './htmlViewer';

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
const searchEl = requireEl<HTMLInputElement>('search');
const contentEl = requireEl('content');
const placeholderEl = requireEl('placeholder');
const tabbarEl = requireEl('tabbar');
const toolbarEl = requireEl('toolbar');
const toolbarPathEl = requireEl('toolbar-path');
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

const copyPopoverBtn = requireEl('copy-popover-btn');
const copyPopoverLabelEl = copyPopoverBtn.querySelector<HTMLElement>('.copy-popover-label');
if (!copyPopoverLabelEl) throw new Error('app: .copy-popover-label not found');

const dirPicker = new DirPickerManager(rootInputEl, requireEl('root-input-wrap'));
const palette = new PaletteManager(document.body, (path) => navigateToFile(path));

const state = new StateManager();
state.loadPersisted();

const fileManager = new FileManager(state);
const renderingEngine = new RenderingEngine(state);
const viewModeManager = new ViewModeManager(state, renderingEngine);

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

sidebarEl.appendChild(outlinePanelEl);
const outlineManager = new OutlineManager(outlineContentEl);

const copyPopover = new CopyPopoverManager(state, {
  popoverEl: requireEl('copy-popover'),
  buttonEl: copyPopoverBtn,
  labelEl: copyPopoverLabelEl,
  contentEl,
  toolbarEl,
  scrollEl: mainEl,
});

// Seed FileManager's in-memory scroll map from whatever was persisted last
// session, so getScrollPosition() has something to return before any tab
// switch in *this* session would otherwise populate it.
for (const [path, top] of Object.entries(state.getState().scrollPositions)) {
  fileManager.setScrollPosition(path, top);
}

/** Syncs FileManager's live scroll positions into state, then writes everything to localStorage. */
function persistState(): void {
  state.setState({ scrollPositions: fileManager.getAllScrollPositions() });
  state.persist();
}

// Keeps the active tab's scroll position current even if the user reloads
// without switching tabs first (openFile only captures the *previous*
// tab's position, not continuous updates to the active one).
let scrollPersistTimer: ReturnType<typeof setTimeout> | null = null;
mainEl.addEventListener(
  'scroll',
  () => {
    const { currentPath } = state.getState();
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

function resetStateForRootChange(newRoot: string): void {
  fileManager.clearAll();
  state.setState({
    rootDir: newRoot,
    openTabs: [],
    currentPath: null,
    currentRaw: null,
    search: '',
    expandedPaths: new Set<string>(),
    hiddenFolders: new Set<string>(),
    scrollPositions: {},
  });
  searchEl.value = '';
  toolbarEl.classList.add('hidden');
  tabbarEl.classList.add('hidden');
  contentEl.style.display = 'none';
  placeholderEl.style.display = 'block';
  document.querySelectorAll('.tree-label.active').forEach((el) => el.classList.remove('active'));
  outlineManager.clear();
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
  } else {
    const message =
      result.error === 'network'
        ? 'Could not reach server.'
        : (ROOT_SWITCH_ERRORS[result.error] ?? 'An unexpected error occurred.');
    rootErrorEl.textContent = message;
    rootErrorEl.classList.remove('hidden');
  }
}

// --- Tree rendering & folder visibility -------------------------------------------------

function renderTree(nodes: TreeNode[], container: HTMLElement): void {
  const list = document.createElement('div');
  list.className = 'tree-list';
  const { expandedPaths } = state.getState();

  for (const node of nodes) {
    if (node.type === 'dir') {
      const wrap = document.createElement('div');
      wrap.className = 'tree-dir';
      wrap.dataset.path = node.path;

      const label = document.createElement('div');
      label.className = 'tree-label';
      label.textContent = '\u{1F4C1} ' + node.name;

      const isExpanded = expandedPaths.has(node.path);
      const childrenWrap = document.createElement('div');
      childrenWrap.className = 'tree-children' + (isExpanded ? '' : ' collapsed');
      renderTree(node.children ?? [], childrenWrap);

      label.addEventListener('click', () => {
        const collapsed = childrenWrap.classList.toggle('collapsed');
        if (collapsed) expandedPaths.delete(node.path);
        else expandedPaths.add(node.path);
        persistState();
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

      wrap.appendChild(label);
      list.appendChild(wrap);
    }
  }
  container.appendChild(list);
}

function applyTreeFilters(): void {
  treeEl.replaceChildren();
  const { hiddenFolders } = state.getState();
  const visible = (lastTreeJson?.tree ?? []).filter((n) => !hiddenFolders.has(n.path));
  renderTree(visible, treeEl);
}

function reapplySearchAndActive(): void {
  const { search, currentPath } = state.getState();
  if (search.trim()) searchManager.filterTree(search);
  if (currentPath) setActiveLabel(currentPath);
}

function renderFolderFilterPanel(): void {
  folderFilterListEl.replaceChildren();
  if (!lastTreeJson) return;
  const { hiddenFolders } = state.getState();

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
      if (checkbox.checked) hiddenFolders.delete(node.path);
      else hiddenFolders.add(node.path);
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
outlineToggleBtn.textContent = '≡';
toolbarEl.appendChild(outlineToggleBtn);

outlineToggleBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  outlinePanelEl.classList.toggle('hidden');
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
  state.getState().hiddenFolders.clear();
  persistState();
  applyTreeFilters();
  reapplySearchAndActive();
  renderFolderFilterPanel();
});

requireEl('filter-select-none').addEventListener('click', () => {
  if (!lastTreeJson) return;
  const { hiddenFolders } = state.getState();
  for (const node of lastTreeJson.tree) {
    if (node.type === 'dir') hiddenFolders.add(node.path);
  }
  persistState();
  applyTreeFilters();
  reapplySearchAndActive();
  renderFolderFilterPanel();
});

requireEl('refresh-tree').addEventListener('click', () => void refreshTree());

// --- Tab bar ------------------------------------------------------------------------------

function renderTabs(): void {
  tabbarEl.replaceChildren();
  const { openTabs, currentPath } = state.getState();
  if (openTabs.length === 0) {
    tabbarEl.classList.add('hidden');
    return;
  }
  tabbarEl.classList.remove('hidden');

  for (const path of openTabs) {
    const tab = document.createElement('div');
    tab.className = 'tab' + (path === currentPath ? ' active' : '');
    tab.title = path;

    const label = document.createElement('span');
    label.className = 'tab-label';
    label.textContent = path.slice(path.lastIndexOf('/') + 1);

    const closeBtn = document.createElement('button');
    closeBtn.className = 'tab-close';
    closeBtn.textContent = '×';
    closeBtn.title = 'Close tab';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeTab(path);
    });

    tab.appendChild(label);
    tab.appendChild(closeBtn);
    tab.addEventListener('click', () => void openFile(path));
    tabbarEl.appendChild(tab);
  }
}

function closeTab(path: string): void {
  const wasActive = state.getState().currentPath === path;
  fileManager.closeTab(path);
  const { currentPath } = state.getState();

  if (wasActive) {
    if (currentPath === null) {
      toolbarEl.classList.add('hidden');
      tabbarEl.classList.add('hidden');
      contentEl.style.display = 'none';
      placeholderEl.style.display = 'block';
      document.querySelectorAll('.tree-label.active').forEach((el) => el.classList.remove('active'));
      outlineManager.clear();
    } else {
      toolbarPathEl.textContent = currentPath;
      setActiveLabel(currentPath);
      void renderActiveFile();
    }
  }

  renderTabs();
  persistState();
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
  const { viewMode } = state.getState();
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

function wireMermaidLightbox(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('.mermaid-wrap').forEach((wrap) => {
    wrap.addEventListener('click', () => {
      const svg = wrap.querySelector('svg');
      if (svg) openLightbox(svg);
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

async function renderActiveFile(): Promise<void> {
  const { currentPath, currentRaw, viewMode } = state.getState();
  placeholderEl.style.display = 'none';
  contentEl.style.display = 'block';
  copyPopover.hide();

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
    return;
  }

  const rendered = renderingEngine.render(currentRaw, viewMode);
  contentEl.replaceChildren(rendered);
  // rendered is now live in the DOM - heading elements are real and
  // scrollable, safe to hand to the outline builder (or clear it out, in
  // Raw mode - see updateOutline's doc comment).
  updateOutline();
  await renderingEngine.runMermaid(rendered);
  wireMermaidLightbox(rendered);

  if (currentPath) mainEl.scrollTop = fileManager.getScrollPosition(currentPath);
}

async function openFile(path: string): Promise<void> {
  const previousScrollTop = mainEl.scrollTop;
  await fileManager.openFile(path, previousScrollTop);

  const { currentPath } = state.getState();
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
 * Opens `path` in the current root, unless `root` is given and differs from
 * the active root - then switches root first (cross-root search results
 * carry the root they were found under; same-root results and every other
 * caller omit it and get today's exact behavior).
 */
async function navigateToFile(path: string, root?: string): Promise<void> {
  if (root && root !== state.getState().rootDir) {
    const result = await performRootSwitch(root);
    if (!result.ok) {
      placeholderEl.style.display = 'none';
      contentEl.style.display = 'block';
      contentEl.replaceChildren();
      const p = document.createElement('p');
      p.textContent = 'Could not switch to that directory.';
      contentEl.appendChild(p);
      return;
    }
  }

  const { hiddenFolders, expandedPaths } = state.getState();
  const topLevel = path.split('/')[0];
  if (hiddenFolders.has(topLevel)) {
    hiddenFolders.delete(topLevel);
    applyTreeFilters();
    renderFolderFilterPanel();
  }
  expandAncestors(path, expandedPaths);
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
  const { currentPath, expandedPaths } = state.getState();
  if (!currentPath) return;
  expandAncestors(currentPath, expandedPaths);
  persistState();
  const activeLabel = document.querySelector<HTMLElement>('.tree-label.active');
  activeLabel?.scrollIntoView({ block: 'center' });
});

// --- View mode toggle (mermaid must be re-run/re-wired after a raw->rendered switch) --------

viewModeManager.init();

function afterModeChange(): void {
  // ViewModeManager has already swapped contentEl's children by the time
  // this runs (registered after its own click handler on the same
  // buttons) - rebuild/clear the outline from that fresh content before
  // doing anything mermaid-specific.
  updateOutline();

  const { viewMode, currentRaw } = state.getState();
  if (viewMode !== 'rendered' || currentRaw === null) return;
  void renderingEngine.runMermaid(contentEl).then(() => wireMermaidLightbox(contentEl));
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
  lightboxCanvasEl.appendChild(clone);
  lightboxEl.classList.add('open');

  panZoomInstance?.destroy();
  panZoomInstance = svgPanZoom(clone, {
    zoomEnabled: true,
    controlIconsEnabled: false,
    fit: true,
    center: true,
    minZoom: 0.2,
    maxZoom: 20,
  });
}

function closeLightbox(): void {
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

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (palette.isOpen()) {
      palette.close();
    } else if (dirPicker.isDropdownOpen()) {
      dirPicker.closeDropdown();
    } else if (!rootModalEl.classList.contains('hidden')) {
      hideRootModal();
    } else {
      closeLightbox();
    }
  }
});

// --- Search -------------------------------------------------------------------------------

const searchManager = new SearchManager(state, { treeEl, contentMatchesEl }, navigateToFile);

searchEl.addEventListener('input', () => {
  const raw = searchEl.value;
  searchManager.filterTree(raw);
  state.setState({ search: raw });
  persistState();
  searchManager.scheduleContentSearch(raw);
});

// --- Init ---------------------------------------------------------------------------------

copyPopover.init();

async function init(): Promise<void> {
  dirPicker.init();
  palette.init();

  // Task 9: Restore persisted root directory before loading the tree.
  // If the saved rootDir is non-empty, attempt to re-apply it on the server.
  // On any failure (bad path, network error) we silently clear rootDir so the
  // server continues using its compiled-in default.
  const { rootDir } = state.getState();
  if (rootDir) {
    try {
      const res = await fetch('/api/root', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: rootDir }),
      });
      if (!res.ok) {
        state.setState({ rootDir: '' });
        persistState();
      }
    } catch {
      state.setState({ rootDir: '' });
      persistState();
    }
  }

  await loadTree();
  renderTabs();

  const { search, currentPath } = state.getState();
  if (search) {
    searchEl.value = search;
    searchManager.filterTree(search);
    await searchManager.searchContent(search.trim());
  }

  if (currentPath) {
    await openFile(currentPath);
  }
}

void init();
