# Task List: md-reader TypeScript Migration + Modular Refactor

## Overview

5 phases, ~17 tasks. Each task is concrete, specific, and ordered by dependency.

---

## Phase 1: Setup (5 tasks)

### Task 1.1: Install TypeScript & Vite Dependencies
- **Files**: `package.json`
- **Description**: Add Vite, TypeScript, Oxlint, Oxfmt, and @types packages
- **Command**:
  ```bash
  npm install --save-dev vite typescript @types/node @types/marked @types/mermaid oxlint oxfmt
  ```
- **Verify**: `npm ls vite typescript oxlint` shows installed versions
- **Depends on**: None

---

### Task 1.2: Create tsconfig.json
- **Files**: `tsconfig.json` (new)
- **Description**: Configure TypeScript with strict mode, ES2020 target, DOM libs
- **Details**: Use TR.md template; ensure `noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns` enabled
- **Verify**: `npx tsc --version` and `npx tsc --noEmit --strict` passes with 0 errors
- **Depends on**: Task 1.1

---

### Task 1.3: Create Vite Configuration
- **Files**: `vite.config.ts` (new)
- **Description**: Configure Vite to serve dev mode and build production assets
- **Details**: Use TR.md template; mark vendor libs (marked, mermaid, etc.) as external; target ES2020
- **Verify**: `npm run dev` starts Vite dev server; `npm run build` creates dist/ bundle <1s
- **Depends on**: Task 1.1

---

### Task 1.4: Create src/ Directory & Type Definitions
- **Files**: `src/` (new dir), `src/types.d.ts` (new)
- **Description**: Set up source tree and vendor type stubs for turndown, svg-pan-zoom
- **Details**: Use TR.md template for types.d.ts; ensure TurndownService and svgPanZoom are declared
- **Verify**: `ls -la src/types.d.ts` exists; `npx tsc --noEmit` has no errors
- **Depends on**: Task 1.2

---

### Task 1.5: Update package.json Scripts
- **Files**: `package.json` (scripts section)
- **Description**: Add dev, build, type-check, type-check:watch scripts
- **Details**: Use TR.md templates; ensure NODE_ENV is set correctly
- **Verify**: `npm run dev &` starts esbuild in watch; `npm run build` completes in <2s
- **Depends on**: Tasks 1.3, 1.4

---

## Phase 2: Extract & Create Modules (6 tasks)

### Task 2.1: Create state.ts Module
- **Files**: `src/state.ts` (new)
- **Description**: Extract state management logic from app.js (lines 22–57)
- **Details**: 
  - Create `StateManager` class with methods: `getState()`, `setState(delta)`, `loadPersisted()`, `persist()`
  - Define interfaces: `AppState`, `PersistedState`
  - Handle localStorage errors gracefully
- **Verify**: `npx tsc --noEmit` passes; line count <150
- **Depends on**: Task 1.4

---

### Task 2.2: Create fileManager.ts Module
- **Files**: `src/fileManager.ts` (new)
- **Description**: Extract file I/O, caching, and tab logic (app.js lines 476–567)
- **Details**:
  - Create `FileManager` class with methods: `openFile(path)`, `closeTab(path)`, `getContent(path)`, `getAllTabs()`
  - Maintain `tabContentCache` (Map) and `tabScrollPositions` (Map)
  - Import `StateManager` for state updates
- **Verify**: `npx tsc --noEmit` passes; no circular imports; line count <150
- **Depends on**: Task 2.1

---

### Task 2.3: Create rendering.ts Module
- **Files**: `src/rendering.ts` (new)
- **Description**: Extract marked config and mermaid rendering (app.js lines 97–609)
- **Details**:
  - Create `RenderingEngine` class with method: `render(markdown, mode)`
  - Configure `marked` renderer with data-md-href, data-md-src
  - Detect & wrap mermaid fences, call `mermaid.run()`
  - Import `StateManager`, `resolveAssetUrl` from domHelpers
- **Verify**: `npx tsc --noEmit` passes; line count <150
- **Depends on**: Tasks 2.1, 2.4

---

### Task 2.4: Create domHelpers.ts Module
- **Files**: `src/domHelpers.ts` (new)
- **Description**: Extract utility functions (app.js lines 63–198)
- **Details**:
  - Export functions: `getSelectionAsMarkdown()`, `copyToClipboard()`, `normalizeRelativePath()`, `resolveAssetUrl()`, `escapeAttr()`
  - Create and export TurndownService singleton with md-reader rules
  - No module imports (pure utilities)
- **Verify**: `npx tsc --noEmit` passes; line count <200; no imports except types
- **Depends on**: Task 1.4

---

### Task 2.5: Create viewModes.ts Module
- **Files**: `src/viewModes.ts` (new)
- **Description**: Extract view mode toggle logic (app.js lines 611–623)
- **Details**:
  - Create `ViewModeManager` class with method: `setMode(mode)`
  - Update button classes, call RenderingEngine, persist state
  - Import `StateManager`, `RenderingEngine`
- **Verify**: `npx tsc --noEmit` passes; line count <100
- **Depends on**: Tasks 2.1, 2.3

---

### Task 2.6: Create searchManager.ts & copyPopover.ts Modules
- **Files**: `src/searchManager.ts` (new), `src/copyPopover.ts` (new)
- **Description**: Extract search & copy-popover logic (app.js lines 200–299, 700–801)
- **Details**:
  - `SearchManager`: methods `filterTree(query)`, `searchContent(query)`
  - `CopyPopoverManager`: listens to selectionchange, positions popover, handles copy
  - Both import `StateManager`, `domHelpers`; searchManager imports rendering
- **Verify**: `npx tsc --noEmit` passes; each <150 lines; no circular imports
- **Depends on**: Tasks 2.1, 2.3, 2.4

---

## Phase 3: Types & Validation (2 tasks)

### Task 3.1: Add Type Annotations & Resolve Vendor Types
- **Files**: All `src/` modules (modified)
- **Description**: Add explicit TypeScript types to all functions and variables
- **Details**:
  - Run `npx tsc --noEmit --strict` and fix all errors
  - Add type annotations to class methods, parameters, return types
  - Use vendor @types/* packages; update types.d.ts for missing stubs
  - Ensure noUnusedLocals, noUnusedParameters violations are resolved
- **Verify**: `npx tsc --noEmit --strict` exits with 0 errors; type coverage >90%
- **Depends on**: Task 2.6

---

### Task 3.2: Validate Module Dependencies (No Circular Imports)
- **Files**: All `src/` modules (reviewed)
- **Description**: Verify module import graph is acyclic
- **Details**:
  - Check each module's imports against TR.md dependency graph
  - Use static analysis tool (e.g., `npm install --save-dev depcheck`) to verify
  - Document import graph in MODULES.md (optional)
- **Verify**: `npm run type-check` passes; no import cycle warnings
- **Depends on**: Task 3.1

---

## Phase 4: Build & Browser Test (2 tasks)

### Task 4.1: Build Bundle & Verify Size
- **Files**: `dist/` (generated), vite.config.ts (reviewed)
- **Description**: Run Vite production build and verify bundle size & speed
- **Details**:
  - `npm run build` produces minified, gzipped bundle ≤150KB in <1s
  - Measure: `gzip -c dist/index.html | wc -c` + `ls -lh dist/*.js`
  - If >150KB, investigate tree-shaking or unnecessary imports
- **Verify**: Bundle size <150KB gzipped; build completes in <1s
- **Depends on**: Tasks 3.1, 3.2

---

### Task 4.2: Browser Testing & PWA Cache Busting
- **Files**: `index.html` (updated), `public/sw.js` (reviewed)
- **Description**: Test app in browser; ensure PWA caching is updated
- **Details**:
  - Open http://localhost:4400 in browser
  - Test: load file, toggle view mode, search, copy selection, toggle tree filter
  - If service worker caches old app.js, update manifest version in sw.js or clear cache
  - Verify tree renders, files load, mermaid diagrams render, copy popover works
- **Verify**: All manual test scenarios pass; no console errors
- **Depends on**: Task 4.1

---

## Phase 5: Cleanup & Documentation (2 tasks)

### Task 5.1: Remove Old app.js & Update index.html
- **Files**: `public/app.js` (delete), `index.html` (updated)
- **Description**: Delete old JS monolith; point index.html to bundled output
- **Details**:
  - Change `<script type="module" src="/app.js"></script>` → `<script src="/app.bundle.js"></script>`
  - Remove old `public/app.js`
  - Ensure vendor script tags remain (marked, mermaid, etc.)
- **Verify**: `git status` shows app.js deletion; index.html loads bundle; app works in browser
- **Depends on**: Task 4.2

---

### Task 5.2: Document Module Responsibilities
- **Files**: `MODULES.md` (new, in repo root or docs/)
- **Description**: Create reference guide for each module
- **Details**:
  - For each module: 1-line responsibility, exported classes/functions, dependencies, example usage
  - Include module import graph (text diagram)
  - Reference FRS.md for functional requirements
- **Verify**: `MODULES.md` exists, is <300 lines, clearly explains each module
- **Depends on**: Task 5.1

---

## Task Dependency Chain

```
1.1 ─────────────┬──────────────┬───────────────┐
                 │              │               │
                 v              v               v
1.2            1.3            1.4             1.5
 │              │              │              /
 └──────────────┼──────────────┴──────────────┘
                v
            2.1 (state)
                │
        ┌───────┼───────┬───────┬──────┐
        v       v       v       v      v
      2.2     2.4     2.3     2.5    2.6
      2.5  (domHelpers) │      v      v
        │       │      v      │      │
        └───────┼──────┼──────┴──────┘
                │      │
                v      v
              3.1 ─── 3.2
                │
                v
              4.1
                │
                v
              4.2
                │
        ┌───────┴──────┐
        v              v
      5.1            5.2
```

---

## Effort Estimate

| Phase | Tasks | Est. Hours | Notes |
|-------|-------|-----------|-------|
| Setup | 5 | 2 | Installing deps, creating configs |
| Extract | 6 | 8–10 | Copying & refactoring code into modules |
| Types | 2 | 3–4 | Adding annotations, resolving vendor types |
| Build & Test | 2 | 2–3 | esbuild, browser testing, PWA cache |
| Cleanup | 2 | 1–2 | Removing old code, documenting |
| **Total** | **17** | **16–20 hours** | Single developer |

---

## Success Criteria Checklist

- [ ] All tasks completed in order
- [ ] `npm run type-check` passes with 0 errors (strict mode)
- [ ] `npm run lint` (Oxlint) reports no issues
- [ ] `npm run dev` starts in <500ms with HMR working
- [ ] `npm run build` completes in <1s; bundle ≤150KB gzipped
- [ ] App loads in browser without console errors
- [ ] All 12 Gherkin scenarios pass manual testing
- [ ] No circular module dependencies
- [ ] MODULES.md documents all modules
- [ ] Old app.js deleted; index.html loads Vite bundle
