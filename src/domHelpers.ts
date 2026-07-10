/**
 * domHelpers.ts - DOM & clipboard utilities, path resolution, TurndownService singleton.
 *
 * Extracted from public/app.js (lines 63-198, 446-461, 701-726). Pure utility
 * module: no imports from other src modules. Callers pass in whatever
 * DOM/state context (content container, current path, view mode, expanded
 * paths) these functions need, so this module never reaches for globals of
 * its own.
 *
 * TurndownService is a UMD global (see src/types.d.ts) loaded via <script> in
 * index.html, not an npm import - see that file's header for why.
 *
 * `motion` (Phase 11) IS a normal npm import, unlike marked/mermaid - it's a
 * general-purpose UI dependency Vite bundles like any other, not a
 * content-type-specific engine that needs UMD/lazy-load treatment.
 */

import { animate } from 'motion';

const ANIMATION_DURATION = 0.2;
const ANIMATION_EASE = 'easeOut';

/** Whether the user's OS/browser requests reduced motion - checked live, not cached, since it can change mid-session. */
export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Animates a block element's height between 0 and its natural content
 * height instead of an instant `display:none` class toggle. `hiddenClass`
 * is the class whose presence means "collapsed" (e.g. 'collapsed' for tree
 * folders, 'hidden' for the outline panel) - CSS must define
 * `.<hiddenClass> { display: none }` on the element already.
 *
 * Expand: un-hides first, pins height to 0 before the browser can paint a
 * flash of full-height content, measures the natural scrollHeight, then
 * animates 0 -> natural height. Height is cleared back to '' on completion
 * so later content changes (e.g. more files added to a folder) aren't
 * pinned to a stale pixel value.
 *
 * Collapse: measures the current scrollHeight, animates height -> 0, then
 * adds the hidden class - deferred via `.then()` so the element stays a
 * real layout box (and doesn't intercept clicks as an invisible one) for
 * the full duration of its own collapse animation.
 */
export function animateHeightToggle(el: HTMLElement, expand: boolean, hiddenClass: string): void {
  if (prefersReducedMotion()) {
    el.classList.toggle(hiddenClass, !expand);
    return;
  }

  el.style.overflow = 'hidden';

  if (expand) {
    el.classList.remove(hiddenClass);
    el.style.height = '0px';
    const target = el.scrollHeight;
    animate(el, { height: [0, target] }, { duration: ANIMATION_DURATION, ease: ANIMATION_EASE }).then(() => {
      el.style.height = '';
      el.style.overflow = '';
    });
  } else {
    const current = el.scrollHeight;
    animate(el, { height: [current, 0] }, { duration: ANIMATION_DURATION, ease: ANIMATION_EASE }).then(() => {
      el.classList.add(hiddenClass);
      el.style.height = '';
      el.style.overflow = '';
    });
  }
}

/** Matches external links, mailto:, data:, and fragment-only hrefs that should never be resolved to a local asset path. */
function isExternalOrSpecialHref(href: string | null | undefined): boolean {
  return (
    !href ||
    href.startsWith('#') ||
    href.startsWith('mailto:') ||
    href.startsWith('data:') ||
    /^([a-z][a-z0-9+.-]*:)?\/\//i.test(href)
  );
}

/**
 * Resolves a relative markdown href against `currentPath`'s directory (or the
 * applications root, for a leading "/") into a root-relative path with . and
 * .. segments collapsed.
 */
export function normalizeRelativePath(href: string, currentPath: string | null): string {
  const base = href.startsWith('/')
    ? ''
    : currentPath && currentPath.includes('/')
      ? currentPath.slice(0, currentPath.lastIndexOf('/'))
      : '';
  const combined = (base ? base + '/' : '') + href.replace(/^\//, '');

  const stack: string[] = [];
  for (const part of combined.split('/')) {
    if (part === '..') stack.pop();
    else if (part === '.' || part === '') continue;
    else stack.push(part);
  }
  return stack.join('/');
}

/** Maps a markdown-relative href to its `/assets/...` server URL, leaving external/special hrefs untouched. */
export function resolveAssetUrl(href: string, currentPath: string | null): string {
  if (isExternalOrSpecialHref(href)) return href;
  return '/assets/' + normalizeRelativePath(href, currentPath).split('/').map(encodeURIComponent).join('/');
}

/** Escapes a value for safe interpolation into a double-quoted HTML attribute. */
export function escapeAttr(value: unknown): string {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

// Converts a cloned fragment of rendered HTML back into markdown for the copy-selection
// feature. Custom rules below prefer the original data-md-href/data-md-src (set by the
// marked renderer overrides) and reconstruct mermaid fences from the source stashed before
// mermaid.run replaces the target node's contents with a rendered SVG.
export const turndownService = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
});

turndownService.addRule('resolvedLink', {
  filter: (node: HTMLElement): boolean => node.nodeName === 'A' && node.hasAttribute('data-md-href'),
  replacement: (content: string, node: HTMLElement): string => {
    const href = node.getAttribute('data-md-href');
    const title = node.getAttribute('title');
    return title ? `[${content}](${href} "${title}")` : `[${content}](${href})`;
  },
});

turndownService.addRule('resolvedImage', {
  filter: (node: HTMLElement): boolean => node.nodeName === 'IMG' && node.hasAttribute('data-md-src'),
  replacement: (_content: string, node: HTMLElement): string => {
    const alt = node.getAttribute('alt') || '';
    const src = node.getAttribute('data-md-src');
    const title = node.getAttribute('title');
    return title ? `![${alt}](${src} "${title}")` : `![${alt}](${src})`;
  },
});

turndownService.addRule('mermaidSource', {
  filter: (node: HTMLElement): boolean => node.nodeType === 1 && node.classList.contains('mermaid-wrap'),
  replacement: (_content: string, node: HTMLElement): string => {
    const source = node.getAttribute('data-mermaid-source') || '';
    return `\n\`\`\`mermaid\n${source}\n\`\`\`\n`;
  },
});

turndownService.addRule('graphvizSource', {
  filter: (node: HTMLElement): boolean => node.nodeType === 1 && node.classList.contains('graphviz-wrap'),
  replacement: (_content: string, node: HTMLElement): string => {
    const source = node.getAttribute('data-graphviz-source') || '';
    return `\n\`\`\`dot\n${source}\n\`\`\`\n`;
  },
});

turndownService.addRule('d2Source', {
  filter: (node: HTMLElement): boolean => node.nodeType === 1 && node.classList.contains('d2-wrap'),
  replacement: (_content: string, node: HTMLElement): string => {
    const source = node.getAttribute('data-d2-source') || '';
    return `\n\`\`\`d2\n${source}\n\`\`\`\n`;
  },
});

/**
 * Reads the current window selection and returns it as markdown. In raw mode
 * the selected text already IS markdown; in rendered mode the selected DOM
 * fragment (scoped to `contentEl`) is converted via turndown. Returns '' when
 * there is no usable selection.
 */
export function getSelectionAsMarkdown(contentEl: HTMLElement, viewMode: 'raw' | 'rendered'): string {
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

/**
 * Copies `text` to the clipboard, preferring the async Clipboard API and
 * falling back to a hidden textarea + execCommand('copy') when unavailable
 * (older browsers, insecure contexts).
 */
export async function copyToClipboard(text: string): Promise<void> {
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

const IMAGE_EXPORT_SCALE = 3;
const IMAGE_EXPORT_MAX_DIMENSION = 6000;
const JPEG_EXPORT_QUALITY = 0.92;
const JPEG_FALLBACK_BACKGROUND = '#ffffff';
/** Presentation properties resolved from the live SVG so var(--theme-token) colors (beautiful-mermaid) and stylesheet-driven classes (stock mermaid) both survive detaching the clone into a standalone document. */
const IMAGE_EXPORT_COLOR_PROPS = ['fill', 'stroke', 'stop-color', 'color'] as const;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load SVG for image export'));
    img.src = src;
  });
}

/**
 * Bakes every element's live computed fill/stroke/etc. into attributes on the
 * matching clone element. `original` and `clone` must have identical
 * structure (clone is a cloneNode(true) of original), so a flat
 * querySelectorAll('*') walk of both lines up by index.
 */
function inlineComputedColors(original: SVGElement, clone: SVGElement): void {
  const origEls = [original, ...Array.from(original.querySelectorAll('*'))];
  const cloneEls = [clone, ...Array.from(clone.querySelectorAll('*'))];
  origEls.forEach((origEl, i) => {
    const cloneEl = cloneEls[i];
    if (!cloneEl) return;
    const computed = getComputedStyle(origEl);
    for (const prop of IMAGE_EXPORT_COLOR_PROPS) {
      const value = computed.getPropertyValue(prop);
      if (value) cloneEl.setAttribute(prop, value);
    }
  });
}

/**
 * Rasterizes a rendered diagram SVG (mermaid/graphviz/d2) onto a canvas.
 * Colors are baked from computed style before serializing (see
 * inlineComputedColors) since a detached SVG has no access to this page's
 * CSS custom properties or stylesheet. Rendered at `IMAGE_EXPORT_SCALE`x the
 * on-screen size (clamped to `IMAGE_EXPORT_MAX_DIMENSION`px per side) for a
 * crisp paste target. `backgroundColor`, when given, is painted first - JPEG
 * has no alpha channel, so callers exporting to JPEG must supply one or
 * transparent regions render black.
 */
async function rasterizeSvg(svg: SVGSVGElement, backgroundColor?: string): Promise<HTMLCanvasElement> {
  const rect = svg.getBoundingClientRect();
  const width = Math.max(1, Math.ceil(rect.width));
  const height = Math.max(1, Math.ceil(rect.height));
  const scale = Math.min(IMAGE_EXPORT_SCALE, IMAGE_EXPORT_MAX_DIMENSION / Math.max(width, height));

  const clone = svg.cloneNode(true) as SVGSVGElement;
  inlineComputedColors(svg, clone);
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  if (!clone.getAttribute('xmlns')) clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');

  const svgString = new XMLSerializer().serializeToString(clone);
  const url = URL.createObjectURL(new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }));

  try {
    const img = await loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    if (backgroundColor) {
      ctx.fillStyle = backgroundColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Writes `canvas` to the clipboard as `mimeType`, falling back to
 * `image/png` when the browser's Clipboard API doesn't accept that type for
 * images. Chromium's `navigator.clipboard.write` only ever accepts
 * `image/png` for image data - `ClipboardItem.supports('image/jpeg')` is
 * `false` there - so an unguarded `image/jpeg` write rejects silently
 * (nothing surfaces the rejection, so the clipboard just keeps whatever was
 * copied last, which looks like the action did nothing). Falling back to
 * PNG bytes still delivers the caller's real goal (an opaque, no-alpha
 * image) even though the clipboard's underlying encoding isn't JPEG.
 */
async function canvasToClipboard(canvas: HTMLCanvasElement, mimeType: string, quality?: number): Promise<void> {
  const writable =
    typeof ClipboardItem.supports !== 'function' || ClipboardItem.supports(mimeType) ? mimeType : 'image/png';
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, writable, writable === mimeType ? quality : undefined)
  );
  if (!blob) throw new Error(`${writable} encoding failed`);
  await navigator.clipboard.write([new ClipboardItem({ [writable]: blob })]);
}

/** Copies a rendered diagram SVG to the clipboard as a PNG (see rasterizeSvg). */
export async function copySvgAsPng(svg: SVGSVGElement): Promise<void> {
  const canvas = await rasterizeSvg(svg);
  await canvasToClipboard(canvas, 'image/png');
}

/**
 * Copies a rendered diagram SVG to the clipboard as an opaque, JPEG-style
 * flattened image. JPEG has no alpha channel, so the diagram's backdrop (its
 * wrap element's computed background-color) is painted in first, falling
 * back to white when that backdrop is itself transparent. See
 * canvasToClipboard for why the bytes that actually land on the clipboard
 * may end up PNG-encoded despite the name.
 */
export async function copySvgAsJpeg(svg: SVGSVGElement): Promise<void> {
  const backdrop = svg.parentElement ? getComputedStyle(svg.parentElement).backgroundColor : '';
  const isTransparent = !backdrop || backdrop === 'transparent' || backdrop === 'rgba(0, 0, 0, 0)';
  const canvas = await rasterizeSvg(svg, isTransparent ? JPEG_FALLBACK_BACKGROUND : backdrop);
  await canvasToClipboard(canvas, 'image/jpeg', JPEG_EXPORT_QUALITY);
}

/**
 * Recursively shows/hides the children of a rendered `.tree-list` element by
 * `query` (expected pre-trimmed and lowercased). A file matches when its
 * label text includes the query; a directory matches when its own name
 * matches (which reveals every descendant regardless of their names) or any
 * descendant matches. Matching directories have their `.tree-children`
 * unhidden so results surface without a manual expand click. Returns whether
 * any child of `listEl` ended up visible.
 */
export function filterList(listEl: HTMLElement, query: string): boolean {
  let anyVisible = false;
  for (const child of Array.from(listEl.children) as HTMLElement[]) {
    if (child.classList.contains('tree-file')) {
      const label = child.querySelector<HTMLElement>('.tree-label');
      const match = query === '' || (label?.textContent ?? '').toLowerCase().includes(query);
      child.style.display = match ? '' : 'none';
      if (match) anyVisible = true;
    } else if (child.classList.contains('tree-dir')) {
      const label = child.querySelector<HTMLElement>(':scope > .tree-label');
      const childrenWrap = child.querySelector<HTMLElement>(':scope > .tree-children');
      const nestedList = childrenWrap?.querySelector<HTMLElement>(':scope > .tree-list');
      const selfMatch = query !== '' && (label?.textContent ?? '').toLowerCase().includes(query);
      const descendantMatch = nestedList ? filterList(nestedList, selfMatch ? '' : query) : false;
      const visible = query === '' || selfMatch || descendantMatch;
      child.style.display = visible ? '' : 'none';
      if (visible) {
        anyVisible = true;
        if (query !== '') childrenWrap?.classList.remove('collapsed');
      }
    }
  }
  return anyVisible;
}

/** Whether `clientY` is above the vertical midpoint of `el` - used to decide drop-above vs drop-below. */
export function isAboveMidpoint(el: HTMLElement, clientY: number): boolean {
  const midY = el.getBoundingClientRect().top + el.offsetHeight / 2;
  return clientY < midY;
}

/**
 * Given the full list of order-keyed items and the subset sharing the drop
 * target's group (e.g. the same sidebar column), returns a new full list with
 * `draggedId` removed and reinserted immediately before/after `targetId`,
 * renumbering the group 0..n-1. Items outside the group are returned
 * unchanged. Returns null if `targetId` is not found within `groupItems`.
 */
export function reorderByDrop<T extends { id: string; order: number }>(
  allItems: T[],
  groupItems: T[],
  draggedId: string,
  targetId: string,
  above: boolean
): T[] | null {
  const ids = groupItems
    .filter((item) => item.id !== draggedId)
    .sort((a, b) => a.order - b.order)
    .map((item) => item.id);
  const targetIndex = ids.indexOf(targetId);
  if (targetIndex === -1) return null;
  ids.splice(above ? targetIndex : targetIndex + 1, 0, draggedId);
  const orderById = new Map(ids.map((id, index) => [id, index]));
  return allItems.map((item) =>
    orderById.has(item.id) ? { ...item, order: orderById.get(item.id) as number } : item
  );
}

/**
 * Moves `draggedId` from its current column to `targetColumn`, appending it
 * at the end of the target column (order = max target order + 1, or 0 if the
 * target column is empty), and renumbers the source column 0..n-1 to remove
 * the gap left behind. Items in neither column, and items already in
 * `targetColumn`, are returned unchanged (aside from the moved item itself).
 * Returns `allItems` unchanged (same reference) if `draggedId` isn't found or
 * is already in `targetColumn` - callers can use this to skip a no-op state
 * update. Generic over the column type so this stays free of any
 * sectionRegistry.ts import (which itself imports domHelpers.ts, so a
 * reverse import would cycle).
 */
export function moveToColumn<C extends string, T extends { id: string; column: C; order: number }>(
  allItems: T[],
  draggedId: string,
  targetColumn: C
): T[] {
  const dragged = allItems.find((item) => item.id === draggedId);
  if (!dragged || dragged.column === targetColumn) return allItems;

  const sourceColumn = dragged.column;
  const targetSiblings = allItems.filter((item) => item.column === targetColumn);
  const nextOrder = targetSiblings.length > 0 ? Math.max(...targetSiblings.map((item) => item.order)) + 1 : 0;

  const sourceRemaining = allItems
    .filter((item) => item.column === sourceColumn && item.id !== draggedId)
    .sort((a, b) => a.order - b.order);
  const sourceOrderById = new Map(sourceRemaining.map((item, index) => [item.id, index]));

  return allItems.map((item) => {
    if (item.id === draggedId) return { ...item, column: targetColumn, order: nextOrder };
    if (item.column === sourceColumn) return { ...item, order: sourceOrderById.get(item.id) as number };
    return item;
  });
}

/**
 * Splits `sections` into ordered id arrays per column, keeping only ids
 * present in `knownIds` (registered-but-not-yet-in-layout ids are the
 * caller's problem, e.g. defaulted to primary). Generic over the column type
 * for the same reverse-import reason as `moveToColumn`.
 */
export function splitByColumn<C extends string, T extends { id: string; column: C; order: number }>(
  sections: T[],
  knownIds: Set<string>,
  secondaryColumn: C
): { primaryIds: string[]; secondaryIds: string[] } {
  const primary: T[] = [];
  const secondary: T[] = [];
  for (const entry of sections) {
    if (!knownIds.has(entry.id)) continue;
    (entry.column === secondaryColumn ? secondary : primary).push(entry);
  }
  primary.sort((a, b) => a.order - b.order);
  secondary.sort((a, b) => a.order - b.order);
  return { primaryIds: primary.map((e) => e.id), secondaryIds: secondary.map((e) => e.id) };
}

/**
 * Expands every ancestor directory of `filePath` in the sidebar tree - used
 * when jumping to a file via an in-document link or a content search result.
 * Adds each ancestor to `expandedPaths` (the caller is responsible for
 * persisting it) and unhides the matching `.tree-children` wrapper for any
 * ancestor already rendered in the DOM.
 */
export function expandAncestors(filePath: string, expandedPaths: Set<string>): void {
  const parts = filePath.split('/');
  parts.pop();
  let acc = '';
  for (const part of parts) {
    acc = acc ? `${acc}/${part}` : part;
    expandedPaths.add(acc);
    for (const dirEl of document.querySelectorAll<HTMLElement>('.tree-dir')) {
      if (dirEl.dataset.path === acc) {
        const childrenWrap = dirEl.querySelector<HTMLElement>(':scope > .tree-children');
        childrenWrap?.classList.remove('collapsed');
        break;
      }
    }
  }
}
