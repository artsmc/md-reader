mermaid.initialize({ startOnLoad: false, theme: 'dark', securityLevel: 'strict' });

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js');
}

const mainEl = document.getElementById('main');
const treeEl = document.getElementById('tree');
const searchEl = document.getElementById('search');
const contentEl = document.getElementById('content');
const placeholderEl = document.getElementById('placeholder');

const lightbox = document.getElementById('lightbox');
const lightboxCanvas = document.getElementById('lightbox-canvas');
let panZoomInstance = null;

const toolbarEl = document.getElementById('toolbar');
const toolbarPathEl = document.getElementById('toolbar-path');
const modeRenderedBtn = document.getElementById('mode-rendered');
const modeRawBtn = document.getElementById('mode-raw');

const STORAGE_KEY = 'md-reader-state';

function loadPersistedState() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}

function persistState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      expandedPaths: Array.from(expandedPaths),
      hiddenFolders: Array.from(hiddenFolders),
      openTabs,
      currentPath,
      viewMode,
      search: searchEl.value,
    }));
  } catch {
    // localStorage unavailable (private mode, quota, etc.) — state just won't survive a reload.
  }
}

const persisted = loadPersistedState();

let currentRaw = null;
let currentPath = null;
let viewMode = persisted.viewMode === 'raw' ? 'raw' : 'rendered';
const expandedPaths = new Set(persisted.expandedPaths || []);
const hiddenFolders = new Set(persisted.hiddenFolders || []);
let openTabs = Array.isArray(persisted.openTabs) ? [...persisted.openTabs] : [];
const tabContentCache = new Map();
const tabScrollPositions = new Map();
let lastTreeJson = null;

const CLIENT_ASSET_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.avif', '.bmp', '.ico', '.pdf',
]);

function isExternalOrSpecialHref(href) {
  return !href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('data:') ||
    /^([a-z][a-z0-9+.-]*:)?\/\//i.test(href);
}

// Resolves a relative markdown href against the currently open file's directory
// (or the applications root, for a leading "/") into a root-relative path with . and .. collapsed.
function normalizeRelativePath(href) {
  const base = href.startsWith('/')
    ? ''
    : (currentPath && currentPath.includes('/') ? currentPath.slice(0, currentPath.lastIndexOf('/')) : '');
  const combined = (base ? base + '/' : '') + href.replace(/^\//, '');

  const stack = [];
  for (const part of combined.split('/')) {
    if (part === '..') stack.pop();
    else if (part === '.' || part === '') continue;
    else stack.push(part);
  }
  return stack.join('/');
}

function resolveAssetUrl(href) {
  if (isExternalOrSpecialHref(href)) return href;
  return '/assets/' + normalizeRelativePath(href).split('/').map(encodeURIComponent).join('/');
}

function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

// Every emitted <a>/<img> carries data-md-href/data-md-src holding the href exactly as
// written in the source markdown, so a rendered-mode selection can be converted back to
// markdown with the original link targets rather than the resolved /assets/ or /api/ URLs.
marked.use({
  renderer: {
    image(href, title, text) {
      const src = resolveAssetUrl(href);
      const titleAttr = title ? ` title="${escapeAttr(title)}"` : '';
      return `<img src="${escapeAttr(src)}" data-md-src="${escapeAttr(href)}" alt="${escapeAttr(text || '')}"${titleAttr} loading="lazy">`;
    },
    link(href, title, text) {
      const titleAttr = title ? ` title="${escapeAttr(title)}"` : '';
      const mdHrefAttr = ` data-md-href="${escapeAttr(href)}"`;

      if (isExternalOrSpecialHref(href)) {
        const external = /^([a-z][a-z0-9+.-]*:)?\/\//i.test(href);
        const targetAttr = external ? ' target="_blank" rel="noopener noreferrer"' : '';
        return `<a href="${escapeAttr(href)}"${mdHrefAttr}${titleAttr}${targetAttr}>${text}</a>`;
      }

      const normalized = normalizeRelativePath(href);
      const hashIndex = normalized.indexOf('#');
      const pathPart = hashIndex >= 0 ? normalized.slice(0, hashIndex) : normalized;

      if (/\.md$/i.test(pathPart)) {
        return `<a href="#" data-doc-link="${escapeAttr(pathPart)}"${mdHrefAttr}${titleAttr}>${text}</a>`;
      }

      const ext = pathPart.slice(pathPart.lastIndexOf('.')).toLowerCase();
      if (CLIENT_ASSET_EXTENSIONS.has(ext)) {
        const assetHref = '/assets/' + pathPart.split('/').map(encodeURIComponent).join('/');
        return `<a href="${escapeAttr(assetHref)}"${mdHrefAttr} target="_blank" rel="noopener noreferrer"${titleAttr}>${text}</a>`;
      }

      return `<a href="${escapeAttr(href)}"${mdHrefAttr}${titleAttr}>${text}</a>`;
    },
  },
});

// Converts a cloned fragment of rendered HTML back into markdown for the copy-selection
// feature. Custom rules below prefer the original data-md-href/data-md-src (see renderer
// overrides above) and reconstruct mermaid fences from the source stashed before mermaid.run
// replaces the target node's contents with a rendered SVG (see renderCurrentView).
const turndownService = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });

turndownService.addRule('resolvedLink', {
  filter: (node) => node.nodeName === 'A' && node.hasAttribute('data-md-href'),
  replacement(content, node) {
    const href = node.getAttribute('data-md-href');
    const title = node.getAttribute('title');
    return title ? `[${content}](${href} "${title}")` : `[${content}](${href})`;
  },
});

turndownService.addRule('resolvedImage', {
  filter: (node) => node.nodeName === 'IMG' && node.hasAttribute('data-md-src'),
  replacement(content, node) {
    const alt = node.getAttribute('alt') || '';
    const src = node.getAttribute('data-md-src');
    const title = node.getAttribute('title');
    return title ? `![${alt}](${src} "${title}")` : `![${alt}](${src})`;
  },
});

turndownService.addRule('mermaidSource', {
  filter: (node) => node.nodeType === 1 && node.classList.contains('mermaid-wrap'),
  replacement(content, node) {
    const source = node.getAttribute('data-mermaid-source') || '';
    return `\n\`\`\`mermaid\n${source}\n\`\`\`\n`;
  },
});

// Reads the current selection and returns it as markdown. In raw mode the selected text
// already IS markdown; in rendered mode the selected DOM fragment is converted via turndown.
function getSelectionAsMarkdown() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return '';

  const range = sel.getRangeAt(0);
  if (!contentEl.contains(range.commonAncestorContainer)) return '';

  const text = sel.toString();
  if (text.trim() === '') return '';

  if (viewMode === 'raw') return text;

  const container = document.createElement('div');
  container.appendChild(range.cloneContents());
  return turndownService.turndown(container.innerHTML).trim();
}

async function copyToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  textarea.remove();
}

const copyPopoverEl = document.getElementById('copy-popover');
const copyPopoverBtn = document.getElementById('copy-popover-btn');
const copyPopoverLabelEl = copyPopoverBtn.querySelector('.copy-popover-label');

function hideCopyPopover() {
  copyPopoverEl.classList.add('hidden');
}

function resetCopyPopoverLabel() {
  copyPopoverBtn.classList.remove('copied');
  copyPopoverLabelEl.textContent = 'Copy Markdown';
}

function positionCopyPopover(x, y, { above }) {
  copyPopoverEl.classList.remove('hidden');
  const { width, height } = copyPopoverEl.getBoundingClientRect();
  let left = above ? x - width / 2 : x;
  let top = above ? y - height - 8 : y + 8;
  left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
  top = Math.max(8, Math.min(top, window.innerHeight - height - 8));
  copyPopoverEl.style.left = `${left}px`;
  copyPopoverEl.style.top = `${top}px`;
}

// Shows the popover above the current selection. Debounced off selectionchange so it
// tracks selections made by mouse drag, double-click, or keyboard (shift+arrow).
function showCopyPopoverForSelection() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0 || sel.toString().trim() === '') {
    hideCopyPopover();
    return;
  }
  const range = sel.getRangeAt(0);
  if (!contentEl.contains(range.commonAncestorContainer)) {
    hideCopyPopover();
    return;
  }
  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    hideCopyPopover();
    return;
  }
  resetCopyPopoverLabel();

  // Flip below the selection when there isn't room above (e.g. selection starts near the
  // top of the scroll area) — otherwise the clamp in positionCopyPopover would land the
  // popover on top of the highlighted text instead of clear of it. Unhidden first since a
  // display:none element measures 0 height.
  copyPopoverEl.classList.remove('hidden');
  const { height } = copyPopoverEl.getBoundingClientRect();
  const safeTop = Math.max(8, toolbarEl.getBoundingClientRect().bottom + 4);
  const fitsAbove = rect.top - height - 8 >= safeTop;
  positionCopyPopover(rect.left + rect.width / 2, fitsAbove ? rect.top : rect.bottom, { above: fitsAbove });
}

let selectionPopoverTimer = null;
document.addEventListener('selectionchange', () => {
  clearTimeout(selectionPopoverTimer);
  selectionPopoverTimer = setTimeout(showCopyPopoverForSelection, 150);
});

// Right-click with an active selection shows the same popover at the cursor instead of the
// browser's native context menu. With no selection, the native menu is left alone.
contentEl.addEventListener('contextmenu', (e) => {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.toString().trim() === '') return;
  const range = sel.getRangeAt(0);
  if (!contentEl.contains(range.commonAncestorContainer)) return;

  e.preventDefault();
  resetCopyPopoverLabel();
  positionCopyPopover(e.clientX, e.clientY, { above: false });
});

// Keeps the mousedown that opens the popover (or right-clicks it) from collapsing the
// text selection it's meant to act on.
copyPopoverEl.addEventListener('mousedown', (e) => e.preventDefault());

copyPopoverBtn.addEventListener('click', async () => {
  const markdown = getSelectionAsMarkdown();
  if (!markdown) {
    hideCopyPopover();
    return;
  }
  try {
    await copyToClipboard(markdown);
    copyPopoverBtn.classList.add('copied');
    copyPopoverLabelEl.textContent = 'Copied!';
    setTimeout(hideCopyPopover, 900);
  } catch {
    copyPopoverLabelEl.textContent = 'Copy failed';
    setTimeout(resetCopyPopoverLabel, 1200);
  }
});

mainEl.addEventListener('scroll', hideCopyPopover, { passive: true });
document.addEventListener('mousedown', (e) => {
  if (!copyPopoverEl.contains(e.target)) hideCopyPopover();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') hideCopyPopover();
});

function renderTree(nodes, container) {
  const ul = document.createElement('div');
  ul.className = 'tree-list';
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
      renderTree(node.children, childrenWrap);

      label.addEventListener('click', () => {
        const collapsed = childrenWrap.classList.toggle('collapsed');
        if (collapsed) expandedPaths.delete(node.path);
        else expandedPaths.add(node.path);
        persistState();
      });

      wrap.appendChild(label);
      wrap.appendChild(childrenWrap);
      ul.appendChild(wrap);
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'tree-file';

      const label = document.createElement('div');
      label.className = 'tree-label';
      label.textContent = '\u{1F4C4} ' + node.name;
      label.dataset.path = node.path;

      label.addEventListener('click', () => openFile(node.path));

      wrap.appendChild(label);
      ul.appendChild(wrap);
    }
  }
  container.appendChild(ul);
}

async function loadTree() {
  const res = await fetch('/api/tree');
  lastTreeJson = await res.json();
  applyTreeFilters();
  renderFolderFilterPanel();
}

function applyTreeFilters() {
  treeEl.innerHTML = '';
  const visibleNodes = (lastTreeJson ? lastTreeJson.tree : []).filter(n => !hiddenFolders.has(n.path));
  renderTree(visibleNodes, treeEl);
}

function reapplySearchAndActive() {
  const q = searchEl.value.trim().toLowerCase();
  if (q) filterList(treeEl.querySelector(':scope > .tree-list'), q);
  if (currentPath) setActiveLabel(currentPath);
}

function renderFolderFilterPanel() {
  const listEl = document.getElementById('folder-filter-list');
  listEl.innerHTML = '';
  if (!lastTreeJson) return;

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
    listEl.appendChild(row);
  }
}

document.getElementById('filter-folders').addEventListener('click', (e) => {
  e.stopPropagation();
  document.getElementById('folder-filter-panel').classList.toggle('hidden');
});

document.addEventListener('click', (e) => {
  const panel = document.getElementById('folder-filter-panel');
  if (!panel.classList.contains('hidden') && !panel.contains(e.target) && e.target !== document.getElementById('filter-folders')) {
    panel.classList.add('hidden');
  }
});

document.getElementById('filter-select-all').addEventListener('click', () => {
  hiddenFolders.clear();
  persistState();
  applyTreeFilters();
  reapplySearchAndActive();
  renderFolderFilterPanel();
});

document.getElementById('filter-select-none').addEventListener('click', () => {
  if (!lastTreeJson) return;
  for (const node of lastTreeJson.tree) {
    if (node.type === 'dir') hiddenFolders.add(node.path);
  }
  persistState();
  applyTreeFilters();
  reapplySearchAndActive();
  renderFolderFilterPanel();
});

function setActiveLabel(path) {
  document.querySelectorAll('.tree-label.active').forEach(el => el.classList.remove('active'));
  for (const label of document.querySelectorAll('.tree-file .tree-label')) {
    if (label.dataset.path === path) {
      label.classList.add('active');
      return label;
    }
  }
  return null;
}

// Expands every ancestor folder of a file path so it's visible in the sidebar tree,
// used when jumping to a file via an in-document link or a content search result.
function expandAncestors(filePath) {
  const parts = filePath.split('/');
  parts.pop();
  let acc = '';
  for (const part of parts) {
    acc = acc ? acc + '/' + part : part;
    expandedPaths.add(acc);
    for (const dirEl of document.querySelectorAll('.tree-dir')) {
      if (dirEl.dataset.path === acc) {
        const childrenWrap = dirEl.querySelector(':scope > .tree-children');
        if (childrenWrap) childrenWrap.classList.remove('collapsed');
        break;
      }
    }
  }
}

async function refreshTree() {
  const refreshBtn = document.getElementById('refresh-tree');
  refreshBtn.classList.add('spinning');
  try {
    await loadTree();
    reapplySearchAndActive();
  } finally {
    refreshBtn.classList.remove('spinning');
  }
}

document.getElementById('refresh-tree').addEventListener('click', refreshTree);

const tabbarEl = document.getElementById('tabbar');

function renderTabs() {
  tabbarEl.innerHTML = '';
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
    tab.addEventListener('click', () => openFile(path));
    tabbarEl.appendChild(tab);
  }
}

function closeTab(path) {
  const idx = openTabs.indexOf(path);
  if (idx === -1) return;
  openTabs.splice(idx, 1);
  tabContentCache.delete(path);
  tabScrollPositions.delete(path);

  if (currentPath === path) {
    // Null out currentPath first — openFile() would otherwise re-save this tab's
    // scroll position (under the path we just deleted it from) before switching away.
    currentPath = null;
    if (openTabs.length > 0) {
      openFile(openTabs[Math.min(idx, openTabs.length - 1)]);
      return;
    }
    currentRaw = null;
    toolbarEl.classList.add('hidden');
    tabbarEl.classList.add('hidden');
    contentEl.style.display = 'none';
    placeholderEl.style.display = 'block';
    document.querySelectorAll('.tree-label.active').forEach(el => el.classList.remove('active'));
  }

  renderTabs();
  persistState();
}

async function openFile(relPath) {
  if (currentPath && currentPath !== relPath) {
    tabScrollPositions.set(currentPath, mainEl.scrollTop);
  }

  if (!tabContentCache.has(relPath)) {
    const res = await fetch('/api/file?path=' + encodeURIComponent(relPath));
    tabContentCache.set(relPath, res.ok ? (await res.json()).content : null);
  }

  if (!openTabs.includes(relPath)) openTabs.push(relPath);
  currentPath = relPath;
  currentRaw = tabContentCache.get(relPath);

  toolbarPathEl.textContent = relPath;
  toolbarEl.classList.remove('hidden');
  renderTabs();
  setActiveLabel(relPath);
  persistState();

  if (currentRaw === null) {
    placeholderEl.style.display = 'none';
    contentEl.style.display = 'block';
    contentEl.innerHTML = '<p>Could not load file.</p>';
    return;
  }

  await renderCurrentView();
  mainEl.scrollTop = tabScrollPositions.get(relPath) || 0;
}

async function renderCurrentView() {
  placeholderEl.style.display = 'none';
  contentEl.style.display = 'block';
  hideCopyPopover();

  if (viewMode === 'raw') {
    contentEl.innerHTML = '';
    const pre = document.createElement('pre');
    pre.className = 'raw-view';
    pre.textContent = currentRaw;
    contentEl.appendChild(pre);
    return;
  }

  contentEl.innerHTML = marked.parse(currentRaw);

  // Convert mermaid code fences (rendered as <pre><code class="language-mermaid">) into mermaid blocks.
  const mermaidBlocks = contentEl.querySelectorAll('code.language-mermaid');
  for (const block of mermaidBlocks) {
    const graphDefinition = block.textContent;
    const pre = block.parentElement;
    const wrap = document.createElement('div');
    wrap.className = 'mermaid-wrap';
    // Stashed on the wrapper (not .mermaid-target) since mermaid.run below replaces the
    // target's contents with a rendered SVG — this is what the copy-as-markdown turndown
    // rule reads to reconstruct the original ```mermaid fence.
    wrap.dataset.mermaidSource = graphDefinition;
    wrap.innerHTML = '<div class="zoom-hint">click to zoom</div><div class="mermaid-target"></div>';
    wrap.querySelector('.mermaid-target').textContent = graphDefinition;
    pre.replaceWith(wrap);
  }

  const targets = contentEl.querySelectorAll('.mermaid-target');
  if (targets.length > 0) {
    await mermaid.run({ nodes: targets });
  }

  contentEl.querySelectorAll('.mermaid-wrap').forEach(wrap => {
    wrap.addEventListener('click', () => openLightbox(wrap.querySelector('svg')));
  });
}

function setViewMode(mode) {
  modeRenderedBtn.classList.toggle('active', mode === 'rendered');
  modeRawBtn.classList.toggle('active', mode === 'raw');
  if (mode === viewMode) return;
  viewMode = mode;
  persistState();
  if (currentRaw !== null) renderCurrentView();
}

setViewMode(viewMode);

modeRenderedBtn.addEventListener('click', () => setViewMode('rendered'));
modeRawBtn.addEventListener('click', () => setViewMode('raw'));

function openLightbox(svgEl) {
  if (!svgEl) return;
  lightboxCanvas.innerHTML = '';
  const clone = svgEl.cloneNode(true);
  clone.removeAttribute('width');
  clone.removeAttribute('height');
  clone.style.width = '100%';
  clone.style.height = '100%';
  lightboxCanvas.appendChild(clone);
  lightbox.classList.add('open');

  if (panZoomInstance) {
    panZoomInstance.destroy();
    panZoomInstance = null;
  }
  panZoomInstance = svgPanZoom(clone, {
    zoomEnabled: true,
    controlIconsEnabled: false,
    fit: true,
    center: true,
    minZoom: 0.2,
    maxZoom: 20,
  });
}

function closeLightbox() {
  lightbox.classList.remove('open');
  if (panZoomInstance) {
    panZoomInstance.destroy();
    panZoomInstance = null;
  }
  lightboxCanvas.innerHTML = '';
}

document.getElementById('zoom-in').addEventListener('click', () => panZoomInstance && panZoomInstance.zoomIn());
document.getElementById('zoom-out').addEventListener('click', () => panZoomInstance && panZoomInstance.zoomOut());
document.getElementById('zoom-reset').addEventListener('click', () => panZoomInstance && panZoomInstance.resetZoom() && panZoomInstance.center());
document.getElementById('zoom-close').addEventListener('click', closeLightbox);

lightbox.addEventListener('click', (e) => {
  if (e.target === lightbox) closeLightbox();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeLightbox();
});

async function navigateToFile(filePath) {
  const topLevel = filePath.split('/')[0];
  if (hiddenFolders.has(topLevel)) {
    hiddenFolders.delete(topLevel);
    applyTreeFilters();
    renderFolderFilterPanel();
  }
  expandAncestors(filePath);
  await openFile(filePath);
  const activeLabel = document.querySelector('.tree-label.active');
  if (activeLabel) activeLabel.scrollIntoView({ block: 'center' });
}

contentEl.addEventListener('click', (e) => {
  const link = e.target.closest('[data-doc-link]');
  if (!link) return;
  e.preventDefault();
  navigateToFile(link.dataset.docLink);
});

toolbarPathEl.title = 'Reveal in folder tree';
toolbarPathEl.addEventListener('click', () => {
  if (!currentPath) return;
  expandAncestors(currentPath);
  persistState();
  const activeLabel = document.querySelector('.tree-label.active');
  if (activeLabel) activeLabel.scrollIntoView({ block: 'center' });
});

// A directory is visible if its own name matches, or any descendant (file or dir) matches.
// A matching directory reveals all of its descendants regardless of their own names.
function filterList(listEl, query) {
  let anyVisible = false;
  for (const child of listEl.children) {
    if (child.classList.contains('tree-file')) {
      const label = child.querySelector('.tree-label');
      const match = query === '' || label.textContent.toLowerCase().includes(query);
      child.style.display = match ? '' : 'none';
      if (match) anyVisible = true;
    } else if (child.classList.contains('tree-dir')) {
      const label = child.querySelector(':scope > .tree-label');
      const childrenWrap = child.querySelector(':scope > .tree-children');
      const nestedList = childrenWrap.querySelector(':scope > .tree-list');
      const selfMatch = query !== '' && label.textContent.toLowerCase().includes(query);
      const descendantMatch = filterList(nestedList, selfMatch ? '' : query);
      const visible = query === '' || selfMatch || descendantMatch;
      child.style.display = visible ? '' : 'none';
      if (visible) {
        anyVisible = true;
        if (query !== '') childrenWrap.classList.remove('collapsed');
      }
    }
  }
  return anyVisible;
}

const contentMatchesEl = document.getElementById('content-matches');
let contentSearchTimer = null;
let contentSearchAbort = null;

async function runContentSearch(query) {
  if (contentSearchAbort) contentSearchAbort.abort();

  if (query.length < 2) {
    contentMatchesEl.classList.add('hidden');
    contentMatchesEl.innerHTML = '';
    return;
  }

  const abort = new AbortController();
  contentSearchAbort = abort;

  let data;
  try {
    const res = await fetch('/api/search?q=' + encodeURIComponent(query), { signal: abort.signal });
    if (!res.ok) return;
    data = await res.json();
  } catch {
    return;
  }

  const qLower = query.toLowerCase();
  const nameMatchedPaths = new Set(
    Array.from(document.querySelectorAll('.tree-file .tree-label'))
      .filter(l => l.textContent.toLowerCase().includes(qLower))
      .map(l => l.dataset.path)
  );
  const results = data.results.filter(r => !nameMatchedPaths.has(r.path) && !hiddenFolders.has(r.path.split('/')[0]));

  if (results.length === 0) {
    contentMatchesEl.classList.add('hidden');
    contentMatchesEl.innerHTML = '';
    return;
  }

  contentMatchesEl.innerHTML = '';
  const heading = document.createElement('div');
  heading.className = 'content-matches-heading';
  heading.textContent = `Content matches (${results.length}${data.truncated ? '+' : ''})`;
  contentMatchesEl.appendChild(heading);

  for (const r of results) {
    const item = document.createElement('div');
    item.className = 'content-match-item';

    const pathEl = document.createElement('div');
    pathEl.className = 'content-match-path';
    pathEl.textContent = r.path;

    const snippetEl = document.createElement('div');
    snippetEl.className = 'content-match-snippet';
    snippetEl.textContent = r.snippet;

    item.appendChild(pathEl);
    item.appendChild(snippetEl);
    item.addEventListener('click', () => navigateToFile(r.path));
    contentMatchesEl.appendChild(item);
  }

  contentMatchesEl.classList.remove('hidden');
}

searchEl.addEventListener('input', () => {
  const q = searchEl.value.trim().toLowerCase();
  filterList(treeEl.querySelector(':scope > .tree-list'), q);
  persistState();

  clearTimeout(contentSearchTimer);
  contentSearchTimer = setTimeout(() => runContentSearch(searchEl.value.trim()), 300);
});

async function init() {
  await loadTree();
  renderTabs();

  if (persisted.search) {
    searchEl.value = persisted.search;
    filterList(treeEl.querySelector(':scope > .tree-list'), persisted.search.trim().toLowerCase());
    await runContentSearch(persisted.search.trim());
  }

  if (persisted.currentPath) {
    await openFile(persisted.currentPath);
    const label = setActiveLabel(persisted.currentPath);
    if (label) label.scrollIntoView({ block: 'center' });
  }
}

init();
