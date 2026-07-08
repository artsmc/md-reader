/**
 * outlineManager.ts - Heading outline / table-of-contents panel.
 *
 * New module for Phase 6 ("heading outline"). Consumes the live (already
 * DOM-inserted) content element produced by RenderingEngine.render() -
 * `render()` there returns a *detached* HTMLElement, but by the time
 * `buildOutline()` is called the caller (app.ts) has inserted it into the
 * document, so the `el` references stashed on each OutlineEntry are real,
 * scrollable elements.
 *
 * No imports from other src modules - this is a self-contained leaf, like
 * domHelpers.ts and state.ts.
 */

/** One heading in the outline tree; `el` is the live heading element to scroll to on click. */
export interface OutlineEntry {
  text: string;
  level: number;
  el: HTMLElement;
  children: OutlineEntry[];
}

/** Builds a nested heading tree from a rendered content root and renders it as a clickable, collapsible panel. */
export class OutlineManager {
  private readonly panelEl: HTMLElement;

  constructor(panelEl: HTMLElement) {
    this.panelEl = panelEl;
  }

  /**
   * Walks `contentRoot`'s headings (h1-h6, in document order) and builds a nested tree: a
   * heading deeper than the previous one nests under it as a child; a heading at the same or
   * shallower level pops the stack back up until it finds its parent (or becomes top-level).
   */
  buildOutline(contentRoot: HTMLElement): OutlineEntry[] {
    const headings = contentRoot.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6');
    const roots: OutlineEntry[] = [];
    // Stack of ancestors currently open, from shallowest to deepest.
    const stack: OutlineEntry[] = [];

    for (const heading of headings) {
      const level = Number(heading.tagName.slice(1));
      const entry: OutlineEntry = {
        text: heading.textContent?.trim() ?? '',
        level,
        el: heading,
        children: [],
      };

      while (stack.length > 0 && stack[stack.length - 1].level >= level) {
        stack.pop();
      }

      const parent = stack[stack.length - 1];
      if (parent) {
        parent.children.push(entry);
      } else {
        roots.push(entry);
      }
      stack.push(entry);
    }

    return roots;
  }

  /** Builds the panel DOM from `entries` as nested <ul>/<li> lists, each heading a clickable button. */
  render(entries: OutlineEntry[]): void {
    this.panelEl.innerHTML = '';

    if (entries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'outline-empty';
      empty.textContent = 'No headings found.';
      this.panelEl.appendChild(empty);
      return;
    }

    this.panelEl.appendChild(this.buildList(entries));
  }

  /** Empties the outline panel; call on tab switch / view-mode change so a stale outline never survives. */
  clear(): void {
    this.panelEl.innerHTML = '';
  }

  show(): void {
    this.panelEl.classList.remove('hidden');
  }

  hide(): void {
    this.panelEl.classList.add('hidden');
  }

  private buildList(entries: OutlineEntry[]): HTMLUListElement {
    const list = document.createElement('ul');
    list.className = 'outline-list';

    for (const entry of entries) {
      const item = document.createElement('li');
      item.className = 'outline-item';

      const button = document.createElement('button');
      button.type = 'button';
      button.className = `outline-entry outline-level-${entry.level}`;
      button.textContent = entry.text;
      button.addEventListener('click', () => {
        entry.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      item.appendChild(button);

      if (entry.children.length > 0) {
        item.appendChild(this.buildList(entry.children));
      }

      list.appendChild(item);
    }

    return list;
  }
}
