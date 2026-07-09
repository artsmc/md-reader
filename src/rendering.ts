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
 * via data-graphviz-source, but render through `runGraphviz`. D2 (`.d2`)
 * fences follow the same pattern again via data-d2-source, rendering through
 * `runD2`.
 *
 * Mermaid rendering is hybrid: each fence first tries beautifulMermaid.ts
 * (theme-following SVG via the `beautiful-mermaid` npm package); unsupported
 * types (gantt, pie, ...) and failures fall back to the stock UMD `mermaid`.
 *
 * Dependency graph: imports state.ts, domHelpers.ts, and beautifulMermaid.ts (see state.ts header for the full graph).
 *
 * marked/mermaid are UMD globals (see src/types.d.ts) loaded via <script> in
 * index.html, not npm imports - see that file's header for why. `@viz-js/viz`
 * (Graphviz) and `@terrastruct/d2` (D2) are different: both are real npm
 * dependencies, but neither is ever statically imported here - each is
 * `await import()`-ed lazily inside its `run*` method, and only when a
 * matching `.graphviz-target`/`.d2-target` is actually present, so their
 * multi-MB WASM payloads never load for the (common) case of a document with
 * no diagram fences of that kind. This is a deliberate deviation from the
 * Mermaid/UMD-global approach: dynamic import achieves the same "keep it off
 * the eagerly-loaded path" goal without a vendor <script> tag. D2's package
 * (`@terrastruct/d2@0.1.33`) ships a self-contained browser build
 * (`dist/browser/index.js`, selected automatically by Vite/Rollup's
 * "browser" export condition) that spins up its own webworker internally via
 * a `Blob`/`URL.createObjectURL` - it does not need Vite's
 * `new Worker(new URL(...))` pattern or a `?worker` import suffix, since it
 * never references an external worker script file at runtime.
 */
import type { StateManager, ViewMode } from './state';
import { escapeAttr, normalizeRelativePath, resolveAssetUrl } from './domHelpers';
import { tryRenderBeautiful } from './beautifulMermaid';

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
    this.wrapD2Fences(container);
    return container;
  }

  /**
   * Renders every `.mermaid-target` under `root`. Each diagram first goes through
   * `tryRenderBeautiful` (beautiful-mermaid: theme-following SVG, see beautifulMermaid.ts);
   * unsupported types (gantt, pie, ...) and render failures fall back per-diagram to stock
   * `mermaid.run()` (dark-themed SVG on the always-dark wrap). Must be called after `root`
   * has been inserted into the document (stock mermaid measures rendered layout). Returns
   * the resulting SVGs so callers can wire up lightbox click handlers.
   */
  async runMermaid(root: HTMLElement): Promise<SVGElement[]> {
    const targets = root.querySelectorAll<HTMLElement>('.mermaid-target');
    if (targets.length === 0) return [];

    const fallback: HTMLElement[] = [];
    for (const target of targets) {
      const wrap = target.closest<HTMLElement>('.mermaid-wrap');
      const svg = await tryRenderBeautiful(wrap?.dataset.mermaidSource ?? '');
      if (svg && wrap) {
        target.replaceChildren(svg);
        wrap.classList.add('bm-rendered');
      } else {
        fallback.push(target);
      }
    }
    if (fallback.length > 0) await mermaid.run({ nodes: fallback });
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

  /**
   * Renders every `.d2-target` under `root` to SVG via `@terrastruct/d2` and inserts the result
   * in place. Mirrors `runGraphviz`'s shape exactly (must be called after `root` is live in the
   * document; dynamic `import()` gated on at least one `.d2-target` existing; returns the
   * resulting SVGs for lightbox wiring). D2's `compile()`/`render()` return an SVG *string*
   * rather than an SVGElement (unlike `@viz-js/viz`'s `renderSVGElement`), so it's parsed via
   * `DOMParser` before insertion.
   */
  async runD2(root: HTMLElement): Promise<SVGElement[]> {
    const targets = root.querySelectorAll<HTMLElement>('.d2-target');
    if (targets.length === 0) return [];

    const { D2 } = await import('@terrastruct/d2');
    const d2 = new D2();
    const results: SVGElement[] = [];
    for (const target of targets) {
      const wrap = target.closest<HTMLElement>('.d2-wrap');
      const source = wrap?.dataset.d2Source ?? '';
      try {
        const { diagram, renderOptions } = await d2.compile(source);
        const svgMarkup = await d2.render(diagram, renderOptions);
        const svg = new DOMParser().parseFromString(svgMarkup, 'image/svg+xml').documentElement;
        target.replaceChildren(svg);
        results.push(svg as unknown as SVGElement);
      } catch (err) {
        target.textContent = `D2 render error: ${err instanceof Error ? err.message : String(err)}`;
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

  // Converts <pre><code class="language-d2"> blocks emitted by marked into .d2-wrap divs,
  // stashing the raw D2 source on data-d2-source before runD2 overwrites .d2-target with a
  // rendered SVG - this is what the copy-as-markdown turndown rule reads to reconstruct the
  // original fence. Mirrors wrapGraphvizFences exactly; kept separate for the same reason
  // (each engine's render call shape is different enough that a shared helper wouldn't pay for
  // itself).
  private wrapD2Fences(container: HTMLElement): void {
    const blocks = container.querySelectorAll<HTMLElement>('code.language-d2');
    for (const block of blocks) {
      const source = block.textContent ?? '';
      const pre = block.parentElement;
      if (!pre) continue;

      const wrap = document.createElement('div');
      wrap.className = 'd2-wrap';
      wrap.dataset.d2Source = source;
      wrap.innerHTML = '<div class="zoom-hint">click to zoom</div><div class="d2-target"></div>';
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
