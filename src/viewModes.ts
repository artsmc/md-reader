/**
 * viewModes.ts - Raw/rendered view mode toggle.
 *
 * Extracted from public/app.js (lines 611-623, setViewMode + its wiring).
 * Owns the #mode-rendered / #mode-raw toolbar buttons: keeps their `.active`
 * class in sync with the requested mode, persists the chosen mode to state,
 * and delegates re-rendering of the currently open file to RenderingEngine.
 *
 * Dependency graph: imports state.ts and rendering.ts only (see state.ts header for the full graph).
 */
import { StateManager } from './state';
import { RenderingEngine } from './rendering';

export type ViewMode = 'raw' | 'rendered';

/** Owns the raw/rendered toggle buttons and mode-change side effects. */
export class ViewModeManager {
  private readonly modeRenderedBtn: HTMLElement;
  private readonly modeRawBtn: HTMLElement;
  private readonly contentEl: HTMLElement;

  constructor(
    private readonly state: StateManager,
    private readonly renderingEngine: RenderingEngine,
  ) {
    this.modeRenderedBtn = this.requireEl('mode-rendered');
    this.modeRawBtn = this.requireEl('mode-raw');
    this.contentEl = this.requireEl('content');
  }

  /**
   * Wires the toggle buttons' click handlers and syncs their initial
   * `.active` state from the (possibly persisted) current mode.
   */
  init(): void {
    this.modeRenderedBtn.addEventListener('click', () => this.setMode('rendered'));
    this.modeRawBtn.addEventListener('click', () => this.setMode('raw'));
    this.setMode(this.state.getState().viewMode);
  }

  /**
   * Activates `mode`: button styling is synced unconditionally, but state is
   * only persisted and content only re-rendered when the mode actually
   * changed (mirrors the original setViewMode's no-op-on-resync guard).
   */
  setMode(mode: ViewMode): void {
    this.modeRenderedBtn.classList.toggle('active', mode === 'rendered');
    this.modeRawBtn.classList.toggle('active', mode === 'raw');

    const { viewMode, currentRaw } = this.state.getState();
    if (mode === viewMode) return;

    this.state.setState({ viewMode: mode });
    this.state.persist();

    if (currentRaw !== null) {
      const rendered = this.renderingEngine.render(currentRaw, mode);
      this.contentEl.replaceChildren(rendered);
    }
  }

  private requireEl(id: string): HTMLElement {
    const el = document.getElementById(id);
    if (!el) throw new Error(`ViewModeManager: #${id} not found`);
    return el;
  }
}
