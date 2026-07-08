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
