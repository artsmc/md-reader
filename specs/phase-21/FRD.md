# Phase 21 — UI Modernization: FRD

## 1. Feature Overview

md-reader is a local markdown reader whose primary job is letting the user read AI-generated
specs and docs without opening VS Code. The current UI is a competent but generic dark
dev-tool theme. Because reading is the core use case, the app should beat VS Code's markdown
preview at readability and feel deliberately designed rather than assembled.

Phase 21 modernizes the UI in one coherent pass across three parts:

- **Part 1 — Typography**: The content column becomes a real reading surface with generous
  measure, line-height, and a clear heading scale. Chrome (sidebar, toolbar, tabs) stays
  compact — the contrast between compact chrome and generous content is the design intent.
- **Part 2 — Token rebuild + light theme**: Rebuild the `:root` custom-property layer from
  6 variables to a full token set. Sweep ~82 hardcoded color literals into tokens. Add a
  light theme via `@media (prefers-color-scheme: light)`.
- **Part 3 — Chrome + motion**: Tab pills, toolbar translucency, sidebar tree chevrons and
  indent guides, panel enter transitions, focus rings, and a global reduced-motion kill switch.

## 2. User Stories

**US-1 — Long-form reading**: As a user reading lengthy AI-generated specs, I want a content
column with optimal measure (≤ 72ch), generous line-height (≥ 1.7), and a clear heading
hierarchy so I can read for extended periods without eye strain.

**US-2 — Light environment**: As a user working in a bright environment, I want a light theme
that activates automatically when my OS is set to light mode so the app is comfortable in
daylight without any manual configuration.

**US-3 — Keyboard navigation**: As a keyboard user, I want a visible `:focus-visible` ring on
every interactive element so I can navigate the entire app without a mouse.

**US-4 — Reduced motion**: As a user with vestibular sensitivity who enables reduced-motion in
my OS, I want all transitions and animations to be disabled globally so the app respects my
accessibility settings without exceptions.

**US-5 — Theme maintainability**: As the developer maintaining this app, I want all color
values expressed as `:root` custom properties so future palette changes can be made in one
place rather than scattered across a 2400-line stylesheet.

## 3. Acceptance Criteria

| # | Criterion | How to verify |
|---|-----------|---------------|
| AC-1 | Content column width ≤ 72ch (replacing 900px hard cap) | Browser DevTools computed width on `#content` |
| AC-2 | Content base font-size is 16px; line-height ≥ 1.7 | DevTools computed style on `#content` |
| AC-3 | h1 renders ≥ 1.8× body size; h2 ≥ 1.4×; visually distinct scale through h6 | Visual inspection of a multi-heading doc |
| AC-4 | Code blocks and inline code use `ui-monospace` cascade (not `Consolas/Menlo`) | DevTools computed font-family on `#content code` |
| AC-5 | `prefers-color-scheme: light` produces a fully functional light theme; no dark-on-dark or invisible text anywhere in the app | Switch OS to light mode; visual inspection of sidebar, toolbar, modals, panels, tables |
| AC-6 | `color-scheme` property causes native scrollbars and form controls to match the active theme | Visual inspection of scrollbar thumb color in both themes |
| AC-7 | `<meta name="theme-color">` renders the correct color for the active scheme | Browser tab/address bar color in both themes |
| AC-8 | `prefers-reduced-motion: reduce` disables all transitions and animations globally | DevTools emulation > Prefer reduced motion; no visible motion anywhere |
| AC-9 | All interactive elements show a `:focus-visible` ring when keyboard-focused | Tab through the UI; ring visible on every button, input, and link |
| AC-10 | Zero hardcoded color literals outside `:root` custom property definitions | `grep -c '#[0-9a-fA-F]\|rgba(' public/style.css` — all matches are inside `:root` blocks |
| AC-11 | Lightbox, presentation mode, and HTML viewer are visually unaffected | Open a diagram; enter presentation mode; screenshot before/after |
| AC-12 | `npm run lint`, `npm run type-check`, and `npm run build` all succeed | Run all three; zero errors |

## 4. Edge Cases and Error Scenarios

**display:none panel animation**: All panels (outline, backlinks, chat, suggest, folder-filter,
suggest-menu) toggle visibility via a `.hidden` class that sets `display: none`. CSS
`transition` cannot animate out of `display: none`. The enter-transition strategy uses CSS
`@starting-style` (progressive enhancement, Chrome 117+/Safari 17.2+/Firefox 129+): panels
animate in, close instantly. The `.hidden` presence check pattern used by `isOpen()` calls
in TypeScript is untouched. Browsers without `@starting-style` support see instant display.

**Mermaid dark theme in light mode**: `mermaid.initialize({ theme: 'dark' })` is hardcoded
in `src/rendering.ts` constructor. Changing it at runtime would require re-initializing
mermaid and re-rendering all diagrams on every color-scheme change — out of scope. Decision:
diagram containers retain their dark background (`var(--surface-code)`) in both themes. In
light mode, diagrams render as dark-on-dark-background islands. This is a known limitation
for Phase 21; it is acceptable for a local developer tool.

**Raw view**: The `.raw-view` element gets the new `72ch` measure and `var(--font-mono)`
cascade but keeps its `13px` font-size. It is not a reading surface; compact monospace is
appropriate.

**Presentation mode / lightbox**: Both render against an `rgba(0,0,0,0.85)` full-screen
overlay. They are independent of the theme token layer. No changes to lightbox CSS.

**CodeMirror editor** (Phase 18): The `.cm-editor` rule already references
`var(--font-mono, monospace)` as a fallback. Once `--font-mono` is defined in `:root`, the
editor inherits the full `ui-monospace` cascade automatically — no additional change needed.

**PWA cache**: `public/sw.js` uses a network-first strategy (always fetches from
`127.0.0.1:4400` when the server is running). `style.css` changes are always live. Bump
`CACHE_VERSION` from `'v2'` to `'v3'` to evict stale offline cache so the app also works
correctly without a running server after this update.

**Dir-picker accent tokens**: The secondary `:root` block at line 752 defines
`--dir-pin-accent: #c8a84b` (identical to the new `--warn` value) and
`--dir-nearby-accent: #5abda8`. During the sweep these will be aliased to semantic tokens
to ensure they adapt to the light theme.

## 5. Success Metrics

- AC-12 passes: lint + type-check + build all clean.
- Screenshot validation passes for both themes against a representative spec document
  (multi-heading, code blocks, table, a mermaid diagram).
- No regression in presentation mode or the lightbox.
- `grep` for hardcoded color literals outside `:root` returns only the mermaid-wrap
  dark background (known limitation documented above) and zero others.
