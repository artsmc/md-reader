/**
 * domHelpers.ts - DOM & clipboard utilities, path resolution, TurndownService singleton.
 *
 * Extracted from public/app.js (lines 63-198). Pure utility module: no imports
 * from other src modules. Callers pass in whatever DOM/state context (content
 * container, current path, view mode) these functions need, so this module
 * never reaches for globals of its own.
 */
import { TurndownService } from 'turndown';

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
