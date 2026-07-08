/**
 * Ambient global declarations for vendor libraries loaded via <script> tags in
 * public/index.html (marked, mermaid, svg-pan-zoom, turndown) rather than as
 * npm ESM imports. Keeping them off the module graph is what keeps them out
 * of app.bundle.js (see vite.config.ts) - they're loaded once as UMD globals
 * and cached independently of the app's own code.
 *
 * marked/mermaid keep their real @types via `import type` below; turndown and
 * svg-pan-zoom have no @types package, so their shapes are hand-declared
 * (subset actually used by this app).
 */
import type { marked as MarkedType, Marked as MarkedClass } from 'marked';
import type MermaidType from 'mermaid';

declare global {
  const marked: MarkedType & { Marked: typeof MarkedClass };
  const mermaid: MermaidType;

  interface TurndownServiceOptions {
    headingStyle?: 'atx' | 'setext';
    codeBlockStyle?: 'fenced' | 'indented';
    bulletListMarker?: '-' | '*' | '+';
  }

  /** A custom conversion rule as accepted by `TurndownService.addRule` (subset used by this app). */
  interface TurndownRule {
    filter: string | string[] | ((node: HTMLElement, options: TurndownServiceOptions) => boolean);
    replacement: (content: string, node: HTMLElement, options: TurndownServiceOptions) => string;
  }

  class TurndownService {
    constructor(options?: TurndownServiceOptions);
    addRule(name: string, rule: TurndownRule): void;
    turndown(html: string): string;
  }

  interface SvgPanZoomOptions {
    zoomEnabled?: boolean;
    controlIconsEnabled?: boolean;
    fit?: boolean;
    center?: boolean;
    minZoom?: number;
    maxZoom?: number;
  }

  interface PanZoomInstance {
    zoomIn(): void;
    zoomOut(): void;
    resetZoom(): void;
    center(): void;
    destroy(): void;
  }

  function svgPanZoom(svg: SVGElement, options?: SvgPanZoomOptions): PanZoomInstance;
}
