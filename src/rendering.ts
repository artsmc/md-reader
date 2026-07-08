/**
 * rendering.ts - Markdown, Mermaid, & Graphviz diagram rendering.
 *
 * Extracted from public/app.js (marked renderer overrides, lines 97-131, and
 * renderCurrentView, lines 569-609). RenderingEngine configures the shared
 * `marked` singleton once so every emitted <a>/<img> carries the link's/
 * image's original markdown href on data-md-href/data-md-src - consumed
 * later by domHelpers' copy-as-markdown turndown rules - then turns raw
 * markdown into a detached HTMLElement for either view mode. Mermaid code
 * fences are wrapped and their source stashed on data-mermaid-source before
 * mermaid.run() replaces the wrapper's contents with a rendered SVG. Graphviz
 * (`.dot`/`.graphviz`) fences follow the identical wrap/stash-source pattern
 * via data-graphviz-source, but render through `runGraphviz`.
 *
 * Dependency graph: imports state.ts and domHelpers.ts only (see state.ts header for the full graph).
 *
 * marked/mermaid are UMD globals (see src/types.d.ts) loaded via <script> in
 * index.html, not npm imports - see that file's header for why. `@viz-js/viz`
 * (Graphviz) is different: it's a real npm dependency, but never statically
 * imported here - it's `await import()`-ed lazily inside `runGraphviz`, and
 * only when a `.graphviz-target` is actually present, so its ~5MB WASM
 * payload never loads for the (common) case of a document with no Graphviz
 * fences. This is a deliberate deviation from the Mermaid/UMD-global
 * approach: dynamic import achieves the same "keep it off the eagerly-loaded
 * path" goal without a vendor <script> tag.
 */
import type { StateManager, ViewMode } from './state';
import { escapeAttr, normalizeRelativePath, resolveAssetUrl } from './domHelpers';

/** Extensions a markdown link may point at directly (opened in a new tab rather than routed as a doc). */
const CLIENT_ASSET_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.avif', '.bmp', '.ico', '.pdf',
]);

/** Matches external links, mailto:, data:, and fragment-only hrefs - left untouched by the renderer. */
function isExternalOrSpecialHref(href: string | null | undefined): boolean {
  return (
    !href ||
    href.startsWith('#') ||
    href.startsWith('mailto:') ||
    href.startsWith('data:') ||
    /^([a-z][a-z0-9+.-]*:)?\/\//i.test(href)
  );
}

/** Renders markdown to a detached HTMLElement (marked) or a raw `<pre>`, wrapping mermaid fences for a later `runMermaid`. */
export class RenderingEngine {
  constructor(private readonly stateManager: StateManager) {
    this.configureMarked();
    mermaid.initialize({ startOnLoad: false, theme: 'dark', securityLevel: 'strict' });
  }

  /** Renders `markdown` for `mode` into a detached element. Caller inserts it into the DOM, then calls `runMermaid`. */
  render(markdown: string, mode: ViewMode): HTMLElement {
    if (mode === 'raw') {
      const pre = document.createElement('pre');
      pre.className = 'raw-view';
      pre.textContent = markdown;
      return pre;
    }

    const container = document.createElement('div');
    // Synchronous here: no async hooks/extensions are registered on `marked`.
    container.innerHTML = marked.parse(markdown) as string;
    this.wrapMermaidFences(container);
    this.wrapGraphvizFences(container);
    return container;
  }

  /**
   * Runs mermaid.run() over every `.mermaid-target` under `root`. Must be called after `root`
   * has been inserted into the document (mermaid measures rendered layout). Returns the
   * resulting SVGs so callers can wire up lightbox click handlers.
   */
  async runMermaid(root: HTMLElement): Promise<SVGElement[]> {
    const targets = root.querySelectorAll<HTMLElement>('.mermaid-target');
    if (targets.length === 0) return [];
    await mermaid.run({ nodes: targets });
    return Array.from(root.querySelectorAll<SVGElement>('.mermaid-wrap svg'));
  }

  /**
   * Renders every `.graphviz-target` under `root` to SVG via `@viz-js/viz` and inserts the
   * result in place. Mirrors `runMermaid`'s shape (must be called after `root` is live in the
   * document; returns the resulting SVGs for lightbox wiring) but, unlike mermaid, the
   * rendering library itself is loaded here via a dynamic `import()` - only reached when at
   * least one `.graphviz-target` exists - so documents with no Graphviz fences never pay for
   * the WASM payload.
   */
  async runGraphviz(root: HTMLElement): Promise<SVGElement[]> {
    const targets = root.querySelectorAll<HTMLElement>('.graphviz-target');
    if (targets.length === 0) return [];

    const { instance } = await import('@viz-js/viz');
    const viz = await instance();
    const results: SVGElement[] = [];
    for (const target of targets) {
      const wrap = target.closest<HTMLElement>('.graphviz-wrap');
      const source = wrap?.dataset.graphvizSource ?? '';
      try {
        const svg = viz.renderSVGElement(source);
        target.replaceChildren(svg);
        results.push(svg);
      } catch (err) {
        target.textContent = `Graphviz render error: ${err instanceof Error ? err.message : String(err)}`;
      }
    }
    return results;
  }

  // Converts <pre><code class="language-mermaid"> blocks emitted by marked into .mermaid-wrap
  // divs, stashing the raw diagram source on data-mermaid-source before mermaid.run() (see
  // runMermaid) overwrites .mermaid-target with a rendered SVG - this is what the
  // copy-as-markdown turndown rule reads to reconstruct the original fence.
  private wrapMermaidFences(container: HTMLElement): void {
    const blocks = container.querySelectorAll<HTMLElement>('code.language-mermaid');
    for (const block of blocks) {
      const source = block.textContent ?? '';
      const pre = block.parentElement;
      if (!pre) continue;

      const wrap = document.createElement('div');
      wrap.className = 'mermaid-wrap';
      wrap.dataset.mermaidSource = source;
      wrap.innerHTML = '<div class="zoom-hint">click to zoom</div><div class="mermaid-target"></div>';
      const target = wrap.querySelector('.mermaid-target');
      if (target) target.textContent = source;
      pre.replaceWith(wrap);
    }
  }

  // Converts <pre><code class="language-dot"> (or the "language-graphviz" alias) blocks emitted
  // by marked into .graphviz-wrap divs, stashing the raw DOT source on data-graphviz-source
  // before runGraphviz overwrites .graphviz-target with a rendered SVG - this is what the
  // copy-as-markdown turndown rule reads to reconstruct the original fence. Mirrors
  // wrapMermaidFences exactly; kept separate (rather than parameterized) because the two engines'
  // render calls (mermaid.run() vs. runGraphviz's dynamic import) are different enough that a
  // shared helper would need as many branches as it saves lines.
  private wrapGraphvizFences(container: HTMLElement): void {
    const blocks = container.querySelectorAll<HTMLElement>('code.language-dot, code.language-graphviz');
    for (const block of blocks) {
      const source = block.textContent ?? '';
      const pre = block.parentElement;
      if (!pre) continue;

      const wrap = document.createElement('div');
      wrap.className = 'graphviz-wrap';
      wrap.dataset.graphvizSource = source;
      wrap.innerHTML = '<div class="zoom-hint">click to zoom</div><div class="graphviz-target"></div>';
      pre.replaceWith(wrap);
    }
  }

  private configureMarked(): void {
    const currentPath = (): string | null => this.stateManager.getState().currentPath;

    marked.use({
      renderer: {
        image: (href: string, title: string | null, text: string): string => {
          const src = resolveAssetUrl(href, currentPath());
          const titleAttr = title ? ` title="${escapeAttr(title)}"` : '';
          return `<img src="${escapeAttr(src)}" data-md-src="${escapeAttr(href)}" alt="${escapeAttr(text || '')}"${titleAttr} loading="lazy">`;
        },
        link: (href: string, title: string | null | undefined, text: string): string => {
          const titleAttr = title ? ` title="${escapeAttr(title)}"` : '';
          const mdHrefAttr = ` data-md-href="${escapeAttr(href)}"`;

          if (isExternalOrSpecialHref(href)) {
            const external = /^([a-z][a-z0-9+.-]*:)?\/\//i.test(href);
            const targetAttr = external ? ' target="_blank" rel="noopener noreferrer"' : '';
            return `<a href="${escapeAttr(href)}"${mdHrefAttr}${titleAttr}${targetAttr}>${text}</a>`;
          }

          const normalized = normalizeRelativePath(href, currentPath());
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
  }
}
