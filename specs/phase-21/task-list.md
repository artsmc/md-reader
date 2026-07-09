# Phase 21 — UI Modernization: Task List

> **style.css is a single file — all style.css tasks are sequential. Never edit it in
> parallel with another task in the same session.**
> References: FRD.md (AC), TR.md (sections noted per task).

---

## Phase 0 — Pre-flight

- [x] **0.1** Run `git status` and `git log --oneline -5`. Confirm no uncommitted changes to
  `public/style.css`, `src/app.ts`, `index.html`, or `public/sw.js` before starting.
  (If conflicts exist, stash or commit first.) [No spec section; gate task]

---

## Phase 1 — Token Layer (`public/style.css`)

- [x] **1.1** Replace the existing 6-variable `:root` block (lines 1–8) with the full
  expanded dark-theme token block from TR.md §2.1. Merge the secondary `:root` block
  (lines ~752–757, dir-picker accents) into this single canonical block and delete the
  old secondary block. [TR §2.1]

- [x] **1.2** Immediately after the new `:root` block, insert the light-theme override:
  `@media (prefers-color-scheme: light) { :root { … } }` from TR.md §2.2.
  Verify both blocks parse cleanly (no typos in token names). [TR §2.2]

---

## Phase 2 — Hardcoded Color Sweep (`public/style.css` — sequential)

Work through the sweep table in TR.md §2.3 in order. Each sub-task is one find-and-replace
pass; do not batch them (easier to review individually).

- [x] **2.1** Replace all `#16171a` with `var(--surface-code)` (~7 occurrences:
  `.raw-view`, `#content pre code`, `.mermaid-wrap`/`.graphviz-wrap`/`.d2-wrap` bg). [TR §2.3]

- [x] **2.2** Replace all `#0c1a24` with `var(--on-accent)` (~8 occurrences: active
  `.view-toggle button`, `.search-scope-btn.is-active`, `.chat-tab-btn.is-active`,
  `#root-confirm`, `#chat-submit`, `#btn-save`, `#conflict-overwrite`,
  `.tree-file .tree-label.active` color). [TR §2.3]

- [x] **2.3** Replace `rgba(255,255,255,0.04)` and `rgba(255,255,255,0.06)` hover
  surfaces with `var(--surface-hover)`. Replace `rgba(255,255,255,0.08)`,
  `rgba(255,255,255,0.10)`, and `rgba(255,255,255,0.12)` with `var(--surface-active)`.
  (~22 occurrences total across tree/outline/panel/button hover rules.) [TR §2.3]

- [x] **2.4** Replace accent tints: `rgba(90,169,230,0.08)` and `rgba(90,169,230,0.12)`
  → `var(--accent-10)`; `rgba(90,169,230,0.14)`, `rgba(90,169,230,0.15)`,
  `rgba(90,169,230,0.20)` → `var(--accent-20)`. (~14 occurrences: present-btn,
  btn-edit, html-trust-banner, dir-suggestion hover, palette-result, chat-msg--user,
  html-presentation-note border.) [TR §2.3]

- [x] **2.5** Replace shadow literals with shadow tokens:
  `0 4px 12px rgba(0,0,0,0.35)` → `var(--shadow-sm)`;
  `0 4px 16px rgba(0,0,0,0.4)` and `0 8px 24px rgba(0,0,0,0.4)` → `var(--shadow-md)`;
  `0 8px 32px rgba(0,0,0,0.55)` and `0 16px 48px rgba(0,0,0,0.5)` → `var(--shadow-lg)`;
  `0 4px 12px rgba(0,0,0,.35)` → `var(--shadow-sm)`. Do NOT replace the full-screen
  overlay `rgba(0,0,0,0.6)` values on `#root-modal` and `.conflict-modal-overlay` or
  the `rgba(0,0,0,0.85)` on `#lightbox` — those are intentional dark glass, not shadows.
  (~10 occurrences.) [TR §2.3]

- [x] **2.6** Replace semantic literals: `#e06c6c` → `var(--danger)`;
  `#6fd394` → `var(--success)`; `#33363c` (in `#copy-popover-btn:hover`) → `var(--surface-3)`.
  Also: `rgba(224,108,108,0.10)` on `.chat-msg--error` → `color-mix(in srgb, var(--danger) 15%, transparent)`
  or keep as literal and note in comments — simpler: keep the literal and add a
  `/* --danger tint */` comment so it is not missed in future sweeps. [TR §2.3]

- [x] **2.7** Replace all `font-family: Consolas, Menlo, monospace` with
  `font-family: var(--font-mono)` (5 occurrences: `.raw-view`, `#toolbar-path`,
  `#root-input`, `.dir-suggestion`, `.suggest-panel .suggest-result`). [TR §2.3]

- [x] **2.8** Verify sweep completeness: run
  `grep -n 'rgba\|#[0-9a-fA-F]\{3,6\}' public/style.css | grep -v ':root\|--\|/\*'`
  and inspect remaining matches. Expected survivors: `rgba(0,0,0,0.6)` overlays,
  `rgba(0,0,0,0.85)` lightbox, `rgba(0,0,0,0.5)` html-presentation-note,
  `rgba(224,108,108,…)` error tints (if kept), and `#5abda8` dir-nearby-accent.
  All others should be gone. [FRD AC-10]

---

## Phase 3 — Typography (`public/style.css`)

- [x] **3.1** Update `#content` rule: set `max-width: 72ch`, `font-size: 16px`,
  `line-height: 1.75`. (Remove the `900px` max-width.) [TR §3.1]

- [x] **3.2** Replace the `#content h1, #content h2, #content h3 { border-bottom… }`
  rule with individual `#content h1` through `#content h6` rules per TR.md §3.2 type
  scale. Confirm h3 no longer has a border-bottom. [TR §3.2]

- [x] **3.3** Add `font-family: var(--font-mono); font-size: 0.875em` to `#content code`.
  Add `font-family: var(--font-mono); font-size: 14px` to `#content pre code`. [TR §3.3]

- [x] **3.4** Add `font-variant-numeric: tabular-nums` to `#content th, #content td`. [TR §3.3]

- [x] **3.5** Update `.raw-view`: set `max-width: 72ch` (font-family already done in 2.7). [TR §3.4]

- [x] **3.6** Add global `:focus-visible` baseline rule near the top of the file (after the
  `*` box-sizing reset): `outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 2px`.
  [TR §6.3, FRD AC-9]

---

## Phase 4 — Light Theme (`public/style.css` + `index.html`)

- [x] **4.1** Update `index.html` line 10: replace the single `<meta name="theme-color">`
  with the media-paired pair from TR.md §8. [TR §8, FRD AC-7]

- [x] **4.2** Load the app in a browser with OS set to light mode. Scan all visible surfaces
  (sidebar, toolbar, tabs, content, modals, panels) for dark-on-dark or invisible text. Fix
  any remaining hardcoded colors not caught by the sweep. [FRD AC-5, AC-6]

---

## Phase 5 — Chrome + Motion (`public/style.css` + `src/app.ts`)

- [x] **5.1** Restyle tabs as pills: update `.tab`, `.tab.active`, `.tab:hover`,
  `#tabbar` per TR.md §6.1. Remove `border: 1px solid var(--border)` and
  `border-bottom: none` from `.tab`. Remove `top: 1px` from `.tab.active`. [TR §6.1]

- [x] **5.2** Add toolbar/tabbar backdrop-filter: insert `@supports (backdrop-filter: blur(1px))`
  block from TR.md §6.2. Confirm `--surface-1-alpha` is defined in both `:root` and
  light-theme media block (done in Phase 1). [TR §6.2]

- [x] **5.3** Sidebar chevrons — `src/app.ts` line 468: change
  `label.textContent = '\u{1F4C1} ' + node.name;` to `label.textContent = node.name;`.
  Add `.tree-dir > .tree-label::before` and `:has()` rotation rule to `style.css` per
  TR.md §5.1. [TR §5.1]

- [x] **5.4** Sidebar indent guides: change `.tree-children` border from
  `1px dashed var(--border)` to `1px solid var(--border-subtle)`. [TR §5.2]

- [x] **5.5** Panel enter transitions: add the `transition` rules on `:not(.hidden)`
  selectors and the `@starting-style` block from TR.md §4. Place these near each panel's
  existing `.hidden` rule to keep them co-located. [TR §4]

- [x] **5.6** Global reduced-motion kill switch: delete the 4 existing scoped
  `@media (prefers-reduced-motion: reduce)` blocks (search for all occurrences of
  `prefers-reduced-motion` in style.css). Add the single global replacement from
  TR.md §7 at the very end of `style.css`. [TR §7, FRD AC-8]

---

## Phase 6 — Service Worker + Quality Gate

- [x] **6.1** `public/sw.js` line 6: bump `CACHE_VERSION` from `'v2'` to `'v3'`. [TR §9]

- [x] **6.2** Run `npm run lint`. Resolve any errors before proceeding. [FRD AC-12]

- [x] **6.3** Run `npm run type-check`. Resolve any errors (likely none — only `app.ts`
  line 468 changed and that is a plain string assignment). [FRD AC-12]

- [x] **6.4** Run `npm run build`. Resolve any errors. [FRD AC-12]

- [x] **6.5** Browser validation — dark theme: open `http://127.0.0.1:4400` with OS in
  dark mode. Load a doc with headings h1–h6, a code block, a table, and a mermaid diagram.
  Verify: 72ch content measure, type scale, monospace cascade, tab pills, toolbar blur,
  tree chevrons, panel enter animation (open outline panel), focus rings (Tab through
  toolbar). [FRD AC-1 through AC-4, AC-9, AC-11]

- [x] **6.6** Browser validation — light theme: switch OS to light mode, reload.
  Verify: no dark-on-dark text, scrollbars follow theme, theme-color meta matches, diagram
  container stays dark (expected/documented). Enter presentation mode and verify lightbox
  unaffected. [FRD AC-5 through AC-7, AC-11]

- [x] **6.7** Browser validation — reduced motion: enable "Prefer reduced motion" in
  DevTools (Rendering tab) or OS. Open/close outline panel: no animation. Verify the
  loading spinner on the suggest panel is imperceptible. [FRD AC-8]
