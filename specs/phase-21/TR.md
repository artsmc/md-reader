# Phase 21 — UI Modernization: TR

## 1. Constraints

- `public/style.css` is the single stylesheet — no CSS preprocessor, no new npm packages.
- `server.js` untouched. `src/` modules stay ≤ 150 lines. Only `app.ts` (one-line change)
  and `index.html` (theme-color meta) require non-CSS edits.
- All motion is CSS transitions. No JavaScript animation. View Transitions API not used.

---

## 2. Token Architecture

### 2.1 Rebuilt `:root` block (dark values — full spec)

Replace the current 6-variable `:root` (lines 1–8) and merge the secondary `:root` at
lines 752–757 (dir-picker accents) into a single canonical block:

```css
:root {
  /* Surfaces */
  --surface-0:       #1e1f22;   /* app background */
  --surface-1:       #26282b;   /* panel / sidebar */
  --surface-2:       #2e3035;   /* input / button surface */
  --surface-3:       #33363c;   /* elevated: dropdowns, copy-popover hover */
  --surface-code:    #16171a;   /* code blocks / diagram containers */
  --surface-1-alpha: rgba(38, 40, 43, 0.85); /* toolbar/tabbar backdrop */

  /* Interaction surfaces (replaces all inline rgba(255,255,255,…) hovers) */
  --surface-hover:   rgba(255, 255, 255, 0.06);
  --surface-active:  rgba(255, 255, 255, 0.12);

  /* Borders */
  --border:          #383a3e;
  --border-subtle:   #2c2e32;   /* indent guides, light dividers */

  /* Text */
  --text:            #d8dadd;
  --text-dim:        #8a8d91;
  --text-muted:      #5a5d62;   /* very-dim hints */

  /* Accent */
  --accent:          #5aa9e6;
  --accent-10:       rgba(90, 169, 230, 0.10);
  --accent-20:       rgba(90, 169, 230, 0.20);
  --on-accent:       #0c1a24;   /* text on accent-filled surface */

  /* Semantic */
  --success:         #6fd394;
  --warn:            #c8a84b;
  --danger:          #e06c6c;

  /* Shadows */
  --shadow-sm:  0 4px 12px rgba(0, 0, 0, 0.35);
  --shadow-md:  0 8px 24px rgba(0, 0, 0, 0.40);
  --shadow-lg:  0 16px 48px rgba(0, 0, 0, 0.50);

  /* Radius */
  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 10px;

  /* Typography */
  --font-mono: ui-monospace, "Cascadia Code", "Fira Code", Consolas, Menlo, monospace;

  /* Dir-picker category accents (aliased to semantic tokens) */
  --dir-pin-accent:    var(--warn);
  --dir-recent-accent: var(--accent);
  --dir-nearby-accent: #5abda8;   /* teal — no semantic alias; kept as-is */

  /* Legacy aliases — keep --bg / --bg-panel resolving correctly */
  --bg:       var(--surface-0);
  --bg-panel: var(--surface-1);

  color-scheme: dark;
}
```

### 2.2 Light theme override

Placed immediately after the `:root` block. Overrides tokens only; structural rules unchanged.

```css
@media (prefers-color-scheme: light) {
  :root {
    --surface-0:       #f5f6f7;
    --surface-1:       #ffffff;
    --surface-2:       #ecedef;
    --surface-3:       #e4e6e8;
    --surface-code:    #f0f1f3;
    --surface-1-alpha: rgba(255, 255, 255, 0.85);

    --surface-hover:   rgba(0, 0, 0, 0.05);
    --surface-active:  rgba(0, 0, 0, 0.10);

    --border:          #d0d2d6;
    --border-subtle:   #e0e2e6;

    --text:            #1e1f22;
    --text-dim:        #5a5d62;
    --text-muted:      #8a8d91;

    --accent:          #1e7ec8;
    --accent-10:       rgba(30, 126, 200, 0.10);
    --accent-20:       rgba(30, 126, 200, 0.20);
    --on-accent:       #ffffff;

    --success:         #1a7a3a;
    --warn:            #7a5500;
    --danger:          #c0392b;

    --shadow-sm:  0 4px 12px rgba(0, 0, 0, 0.08);
    --shadow-md:  0 8px 24px rgba(0, 0, 0, 0.12);
    --shadow-lg:  0 16px 48px rgba(0, 0, 0, 0.16);

    color-scheme: light;
  }
}
```

### 2.3 Hardcoded color sweep targets

All occurrences must be replaced before light-theme validation:

| Literal | Token | Approx count | Key locations |
|---------|-------|-------------|---------------|
| `#16171a` | `var(--surface-code)` | 7 | `.raw-view`, `#content pre code`, `.mermaid-wrap` bg |
| `#0c1a24` | `var(--on-accent)` | 8 | active tabs, accent buttons, `.view-toggle button.active` |
| `rgba(255,255,255,0.04–0.06)` | `var(--surface-hover)` | ~12 | tree/outline hover, history item hover |
| `rgba(255,255,255,0.08–0.10)` | `var(--surface-active)` (or `--surface-2` for static bg) | ~10 | icon-btn hover, tab-close hover, modal cancel hover |
| `rgba(255,255,255,0.12)` | `var(--surface-active)` | ~4 | chat-close hover, suggest-close hover |
| `rgba(90,169,230,0.08–0.12)` | `var(--accent-10)` | ~8 | present-btn hover, btn-edit hover, html-trust-banner bg |
| `rgba(90,169,230,0.14–0.15)` | `var(--accent-20)` | ~4 | dir-suggestion hover, palette-result hover, chat-msg--user |
| `rgba(90,169,230,0.20)` | `var(--accent-20)` | ~2 | html-trust-banner border |
| `0 8px 24px rgba(0,0,0,0.4)` | `var(--shadow-md)` | ~4 | dropdowns, popovers |
| `0 16px 48px rgba(0,0,0,0.5)` | `var(--shadow-lg)` | ~3 | modals |
| `0 4px 12px rgba(0,0,0,0.35)` | `var(--shadow-sm)` | ~2 | hamburger menu |
| `rgba(0,0,0,0.35)` | `var(--shadow-sm)` | ~1 | chat-msg--ai pre |
| `#e06c6c` | `var(--danger)` | ~2 | `.root-error`, `.tab-remove-btn:hover` |
| `#6fd394` | `var(--success)` | ~1 | `#copy-popover-btn.copied` |
| `#33363c` | `var(--surface-3)` | ~1 | `#copy-popover-btn:hover` bg |
| `Consolas, Menlo, monospace` | `var(--font-mono)` | 5 | `.raw-view`, `#toolbar-path`, `#root-input`, `.dir-suggestion`, `.suggest-result` |

Note: `rgba(0,0,0,0.6)` overlays on `#root-modal` and `.conflict-modal-overlay` are
intentional dark glass and should stay hardcoded (they are overlay backdrops, not themed
surfaces). `rgba(0,0,0,0.85)` on `#lightbox` is similarly intentional.

---

## 3. Typography

### 3.1 Content column (`#content`)

```css
#content {
  max-width: 72ch;      /* replaces 900px */
  font-size: 16px;      /* explicit; was inherited (~16px) but unset */
  line-height: 1.75;    /* replaces 1.6 */
  margin: 0 auto;       /* unchanged */
}
```

### 3.2 Heading type scale

Replace the single `#content h1, h2, h3 { border-bottom }` rule with individual rules:

```css
#content h1 {
  font-size: 2em; line-height: 1.2; letter-spacing: -0.02em;
  text-wrap: balance; margin: 2em 0 0.75em;
  border-bottom: 1px solid var(--border); padding-bottom: 0.4em;
}
#content h2 {
  font-size: 1.5em; line-height: 1.3; letter-spacing: -0.01em;
  text-wrap: balance; margin: 1.75em 0 0.6em;
  border-bottom: 1px solid var(--border); padding-bottom: 0.3em;
}
#content h3 { font-size: 1.25em; line-height: 1.35; text-wrap: balance; margin: 1.5em 0 0.5em; }
#content h4 { font-size: 1.1em;  line-height: 1.4;  margin: 1.25em 0 0.4em; }
#content h5 { font-size: 1em;    line-height: 1.4;  margin: 1em 0 0.35em; }
#content h6 { font-size: 0.875em; line-height: 1.4; margin: 1em 0 0.3em; color: var(--text-dim); }
```

`text-wrap: balance` is a progressive enhancement (Chrome 114+); older browsers use normal
wrapping. Only h1–h2 retain `border-bottom`; h3–h6 use spacing alone.

### 3.3 Code and tables

```css
#content code {
  font-family: var(--font-mono);
  font-size: 0.875em;   /* 14px at 16px base */
  /* existing background/padding/radius unchanged until sweep tokenizes them */
}
#content pre code {
  font-family: var(--font-mono);
  font-size: 14px;      /* explicit override; was inheriting 13px from .cm-editor vicinity */
}
#content th, #content td {
  font-variant-numeric: tabular-nums;   /* new — aligns numbers in data tables */
}
```

### 3.4 Raw view

```css
.raw-view {
  max-width: 72ch;              /* replaces 900px */
  font-family: var(--font-mono); /* replaces Consolas,Menlo,monospace */
  /* font-size: 13px kept — raw view is not a reading surface */
}
```

### 3.5 Chrome type sizes

Sidebar, toolbar, and tab chrome stay at 11–13px. No changes to those font-size rules.
The contrast between compact chrome and generous content is intentional.

---

## 4. Panel Enter Transitions

**Constraint**: All 6 panels (outline, backlinks, chat, suggest-panel, suggest-menu,
folder-filter) toggle via `.hidden { display: none }`. `display: none` cannot be
CSS-transitioned with standard transitions. JS `isOpen()` checks read
`classList.contains('hidden')` — this mechanism must not change.

**Strategy**: CSS `@starting-style` (Transitions Level 2) provides enter-only animations
without any JS changes. When `.hidden` is removed the browser applies `@starting-style`
values as the initial computed style, then transitions to the element's normal values.

```css
/* Enter transitions — opacity + 6px vertical rise */
/* Graceful fallback: instant display in browsers without @starting-style */
#outline-panel:not(.hidden),
#backlinks-panel:not(.hidden),
#chat-panel:not(.hidden),
.suggest-panel:not(.hidden),
.suggest-menu:not(.hidden),
#folder-filter-panel:not(.hidden) {
  transition: opacity 150ms ease-out, translate 150ms ease-out;
}

@starting-style {
  #outline-panel:not(.hidden),
  #backlinks-panel:not(.hidden),
  #chat-panel:not(.hidden),
  .suggest-panel:not(.hidden),
  .suggest-menu:not(.hidden),
  #folder-filter-panel:not(.hidden) {
    opacity: 0;
    translate: 0 6px;
  }
}
```

Do NOT include `display` in `transition` (no `allow-discrete`). This means exits are
instant — only entries animate. This avoids any timing conflict with JS that reads
`classList.contains('hidden')` synchronously after removing the class.

Browser support: Chrome 117+, Safari 17.2+, Firefox 129+. All production targets for this
local tool. Older browsers see instant show/hide.

---

## 5. Sidebar Tree

### 5.1 Chevron rotation (one-line app.ts change + CSS)

**app.ts change** (`src/app.ts`, line 468): Remove the 📁 emoji from directory label text.

```typescript
// Before:
label.textContent = '\u{1F4C1} ' + node.name;
// After:
label.textContent = node.name;
```

File labels (📄 and 🌐) are untouched.

**CSS**: Use `::before` pseudo-element with CSS `:has()` for rotation (Chrome 105+,
Safari 15.4+, Firefox 121+; progressive enhancement):

```css
.tree-dir > .tree-label::before {
  content: '▸';
  display: inline-block;
  font-size: 10px;
  color: var(--text-dim);
  margin-right: 4px;
  transition: rotate 150ms ease-out;
}

.tree-dir:has(.tree-children:not(.collapsed)) > .tree-label::before {
  rotate: 90deg;
}
```

### 5.2 Indent guides

Change `.tree-children` from dashed to solid, lower-contrast border:

```css
.tree-children {
  border-left: 1px solid var(--border-subtle);  /* was: 1px dashed var(--border) */
}
```

### 5.3 Full-row hover

The existing hover states on `.tree-file .tree-label:hover` and `.tree-dir > .tree-label:hover`
already use `background`. After the sweep (Section 2.3), `rgba(255,255,255,0.06)` becomes
`var(--surface-hover)` which automatically adapts to light mode. No structural change needed.

---

## 6. Chrome Polish

### 6.1 Tab pills

Replace the bordered-box tab design with pills:

```css
.tab {
  background: transparent;
  border: none;                       /* remove 1px border */
  border-radius: var(--radius-md);    /* full pill — was 6px 6px 0 0 */
  padding: 5px 10px 5px 12px;
  color: var(--text-dim);
  font-size: 12px;
}
.tab:hover { background: var(--surface-hover); color: var(--text); }
.tab.active {
  background: var(--surface-2);
  color: var(--text);
  position: static;   /* remove top: 1px offset hack */
}
#tabbar {
  padding: 4px 50px;
  align-items: center;   /* vertically center pills */
  height: 40px;
}
```

### 6.2 Toolbar translucency

```css
@supports (backdrop-filter: blur(1px)) {
  #toolbar, #tabbar {
    background: var(--surface-1-alpha);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
  }
}
```

Fallback: browsers without `backdrop-filter` keep `background: var(--surface-1)` (solid,
same as current). The `--surface-1-alpha` token is defined in both the dark `:root` and the
light `@media` override block (Section 2.1 / 2.2).

### 6.3 Focus-visible global baseline

Add once, near the top of the file after the `*` reset:

```css
:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: 2px;
}
```

Per-element overrides with custom `outline-offset` can remain. Buttons that have existing
`:focus-visible` rules may keep them for specificity if needed.

---

## 7. Motion: Global Reduced-Motion Kill Switch

Remove the 4 existing scoped `@media (prefers-reduced-motion: reduce)` blocks
(currently at lines ~742, ~1301, ~2075, ~2269 in style.css). Replace with a single
global block at the end of the file:

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration:        0.01ms !important;
    animation-iteration-count: 1      !important;
    transition-duration:       0.01ms !important;
    scroll-behavior:           auto   !important;
  }
}
```

Note: `animation-duration: 0.01ms` renders the `spin` loading animations imperceptible
but does not break the `infinite` iteration count. Effectively instant.

---

## 8. index.html Changes

Replace the single `<meta name="theme-color">` (line 10) with a media-paired pair:

```html
<meta name="theme-color" media="(prefers-color-scheme: dark)"  content="#1e1f22">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f5f6f7">
```

No other structural changes to `index.html`.

---

## 9. Service Worker

In `public/sw.js`, bump line 6:

```javascript
// Before:
const CACHE_VERSION = 'v2';
// After:
const CACHE_VERSION = 'v3';
```

The network-first strategy means `style.css` changes are always live when the server is
running. The version bump evicts stale offline cache for the rare case the app is used
without a running server after this update.

---

## 10. Mermaid Theme Decision

`mermaid.initialize({ theme: 'dark' })` in `src/rendering.ts` line 59 is not changed.
Diagram containers (`--surface-code`) keep their dark background in both themes.

Rationale: re-theming mermaid at runtime requires detecting `prefers-color-scheme` changes,
calling `mermaid.initialize()` again, and re-rendering every `.mermaid-target` in the live
DOM. This is disproportionate complexity for a local tool. The dark-diagram-on-light-page
pattern is common (GitHub, many documentation sites) and acceptable here.

---

## 11. Graceful Degradation Summary

| Feature | Fallback |
|---------|---------|
| `@starting-style` panel transitions | Instant display (no animation) |
| `backdrop-filter` toolbar blur | Solid `--surface-1` background |
| `text-wrap: balance` headings | Normal line wrapping |
| CSS `:has()` chevron rotation | Chevron appears but does not rotate |
| `color-mix()` (not used) | N/A — avoided in favor of token values |
