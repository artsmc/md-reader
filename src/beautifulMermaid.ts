/**
 * beautifulMermaid.ts - Modern Mermaid rendering via `beautiful-mermaid` (Craft Docs, MIT).
 *
 * `beautiful-mermaid` is a full renderer replacement (not a theme layer) that
 * outputs SVGs whose every color is a CSS custom property on the <svg> element.
 * We pass this app's own design tokens (var(--text), var(--accent), ...) as
 * those colors, so diagrams follow the active light/dark theme LIVE - the
 * theme toggle re-colors already-rendered diagrams with zero re-rendering.
 *
 * It only supports a subset of Mermaid diagram types, so `tryRenderBeautiful`
 * returns null for anything outside the allowlist (gantt, pie, gitGraph, ...)
 * or on any render error - rendering.ts then falls back to the stock UMD
 * `mermaid` (dark-themed SVG on the always-dark --surface-diagram island).
 *
 * Like @viz-js/viz and @terrastruct/d2, the package is a real npm dependency
 * loaded via lazy `await import()` - documents whose mermaid fences all fall
 * back (or that have none) never pay for the library.
 *
 * Standalone: no src/ imports.
 */

/**
 * Diagram types beautiful-mermaid@1.x actually renders. Everything else must
 * use stock mermaid - an allowlist (not a blocklist) so new Mermaid diagram
 * types default to the renderer that supports everything.
 */
const SUPPORTED_TYPES =
  /^(flowchart|graph|sequenceDiagram|stateDiagram(?:-v2)?|classDiagram|erDiagram|xychart(?:-beta)?)\b/;

/** App design tokens passed straight through as the SVG's color variables. */
const TOKEN_COLORS = {
  bg: 'var(--surface-0)',
  fg: 'var(--text)',
  line: 'var(--text-dim)',
  accent: 'var(--accent)',
  muted: 'var(--text-dim)',
  surface: 'var(--surface-1)',
  border: 'var(--border)',
  font: '-apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  transparent: true,
} as const;

/** Strips leading blank lines, `%% comments`, and `%%{init}%%` directives before type sniffing. */
function diagramType(source: string): string {
  const lines = source.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('%%')) continue;
    return trimmed;
  }
  return '';
}

/**
 * Renders `source` to a theme-following SVGElement, or returns null when the
 * diagram type is unsupported or rendering fails (caller falls back to stock
 * mermaid). The returned SVG carries `data-bm` so the lightbox CSS can give
 * it a theme-following backdrop instead of the always-dark diagram surface.
 */
export async function tryRenderBeautiful(source: string): Promise<SVGElement | null> {
  if (!SUPPORTED_TYPES.test(diagramType(source))) return null;
  try {
    const { renderMermaidSVG } = await import('beautiful-mermaid');
    const markup = renderMermaidSVG(source, TOKEN_COLORS);
    const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
    const svg = doc.documentElement;
    if (svg.nodeName.toLowerCase() !== 'svg') return null; // parsererror document
    svg.setAttribute('data-bm', '');
    return svg as unknown as SVGElement;
  } catch {
    return null; // any failure: stock mermaid is the safety net
  }
}
