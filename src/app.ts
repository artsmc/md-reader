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
import { ChatManager } from './chatManager';
import { expandAncestors, animateHeightToggle } from './domHelpers';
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

const copyPopoverBtn = requireEl('copy-popover-btn');
const copyPopoverLabelEl = copyPopoverBtn.querySelector<HTMLElement>('.copy-popover-label');
if (!copyPopoverLabelEl) throw new Error('app: .copy-popover-label not found');

const dirPicker = new DirPickerManager(rootInputEl, requireEl('root-input-wrap'));
const palette = new PaletteManager(document.body, (path) => {
  void fetch('/api/activity', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'quick_open',
      root: state.getState().rootDir,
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
  chat.reset();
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
        const wasCollapsed = childrenWrap.classList.contains('collapsed');
        animateHeightToggle(childrenWrap, wasCollapsed, 'collapsed');
        if (wasCollapsed) expandedPaths.add(node.path);
        else expandedPaths.delete(node.path);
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
outlineToggleBtn.innerHTML =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="12" x2="15" y2="12"></line><line x1="3" y1="18" x2="9" y2="18"></line></svg>';
toolbarViewClusterEl.appendChild(outlineToggleBtn);

outlineToggleBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const wasHidden = outlinePanelEl.classList.contains('hidden');
  animateHeightToggle(outlinePanelEl, wasHidden, 'hidden');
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

// Generalized beyond its original mermaid-only name/selector so Graphviz's `.graphviz-wrap` and
// D2's `.d2-wrap` (same click-to-zoom shape: a wrap div containing a rendered <svg>) can reuse
// the identical lightbox wiring rather than duplicating this loop for each diagram engine.
function wireDiagramLightbox(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('.mermaid-wrap, .graphviz-wrap, .d2-wrap').forEach((wrap) => {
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
  updatePresentButtonVisibility();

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
  await renderingEngine.runGraphviz(rendered);
  await renderingEngine.runD2(rendered);
  wireDiagramLightbox(rendered);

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

// --- View mode toggle (diagrams must be re-run/re-wired after a raw->rendered switch) --------

viewModeManager.init();

function afterModeChange(): void {
  // ViewModeManager has already swapped contentEl's children by the time
  // this runs (registered after its own click handler on the same
  // buttons) - rebuild/clear the outline from that fresh content before
  // doing anything diagram-specific.
  updateOutline();

  const { viewMode, currentRaw } = state.getState();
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
  const { currentPath, currentRaw } = state.getState();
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
  const { currentPath, currentRaw } = state.getState();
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
    } else if (palette.isOpen()) {
      palette.close();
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
  chat.init();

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
