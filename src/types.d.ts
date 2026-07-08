declare module 'turndown' {
  export interface TurndownServiceOptions {
    headingStyle?: 'atx' | 'setext';
    codeBlockStyle?: 'fenced' | 'indented';
    bulletListMarker?: '-' | '*' | '+';
  }
  /** A custom conversion rule as accepted by `TurndownService.addRule` (subset used by this app). */
  export interface TurndownRule {
    filter: string | string[] | ((node: HTMLElement, options: TurndownServiceOptions) => boolean);
    replacement: (content: string, node: HTMLElement, options: TurndownServiceOptions) => string;
  }
  export class TurndownService {
    constructor(options?: TurndownServiceOptions);
    addRule(name: string, rule: TurndownRule): void;
    turndown(html: string): string;
  }
}

declare module 'svg-pan-zoom' {
  export interface SvgPanZoomOptions {
    zoomEnabled?: boolean;
    controlIconsEnabled?: boolean;
    fit?: boolean;
    center?: boolean;
    minZoom?: number;
    maxZoom?: number;
  }
  export interface PanZoomInstance {
    zoomIn(): void;
    zoomOut(): void;
    resetZoom(): void;
    center(): void;
    destroy(): void;
  }
  export default function svgPanZoom(svg: SVGElement, options?: SvgPanZoomOptions): PanZoomInstance;
}
