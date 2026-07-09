/**
 * themeManager.ts - Manual theme switching (Phase 21 follow-up).
 *
 * Owns the `md-reader-theme` localStorage key ('system' | 'light' | 'dark')
 * and the sidebar #theme-toggle button. Resolves the preference to a concrete
 * `data-theme` attribute on <html> — the stylesheet's light token block is
 * keyed on `:root[data-theme="light"]`, not a prefers-color-scheme media
 * query, so a manual choice can override the OS setting. 'system' tracks the
 * OS live via a matchMedia change listener. The inline <head> script in
 * index.html applies the same resolution before the stylesheet loads (flash
 * prevention); this module takes over from there.
 *
 * Standalone: no src/ imports (same convention as paletteManager/dirPicker).
 */
export type ThemePreference = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'md-reader-theme';
const CYCLE: ThemePreference[] = ['system', 'light', 'dark'];

const BUTTON_GLYPH: Record<ThemePreference, string> = {
  system: '◑', // ◑
  light: '☀', // ☀
  dark: '☾', // ☾
};

const THEME_COLOR: Record<'light' | 'dark', string> = {
  dark: '#1e1f22',
  light: '#f5f6f7',
};

/** Cycles System → Light → Dark, persisting the choice and applying it to <html>. */
export class ThemeManager {
  private pref: ThemePreference = 'system';
  private readonly osLight = window.matchMedia('(prefers-color-scheme: light)');
  private buttonEl: HTMLButtonElement | null = null;

  /** Reads the saved preference, wires the toggle button, and applies the theme. */
  init(buttonEl: HTMLButtonElement): void {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'light' || saved === 'dark' || saved === 'system') this.pref = saved;
    } catch {
      /* ignore - established silent-catch pattern for localStorage reads */
    }
    this.buttonEl = buttonEl;
    buttonEl.addEventListener('click', () => this.cycle());
    this.osLight.addEventListener('change', () => {
      if (this.pref === 'system') this.apply();
    });
    this.apply();
  }

  private cycle(): void {
    this.pref = CYCLE[(CYCLE.indexOf(this.pref) + 1) % CYCLE.length];
    try {
      localStorage.setItem(STORAGE_KEY, this.pref);
    } catch {
      /* ignore */
    }
    this.apply();
  }

  private apply(): void {
    const resolved: 'light' | 'dark' =
      this.pref === 'system' ? (this.osLight.matches ? 'light' : 'dark') : this.pref;
    document.documentElement.dataset.theme = resolved;
    document
      .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
      .forEach((meta) => (meta.content = THEME_COLOR[resolved]));
    if (this.buttonEl) {
      this.buttonEl.textContent = BUTTON_GLYPH[this.pref];
      this.buttonEl.title = `Theme: ${this.pref} (click to switch)`;
    }
  }
}
