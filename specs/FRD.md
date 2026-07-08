# Feature Requirements Document: md-reader TypeScript Migration

## Executive Summary

Convert md-reader from vanilla JavaScript (820-line monolithic app.js) to a modular TypeScript architecture. Enable type safety, reduce maintenance burden, and enforce separation of concerns through strict module boundaries and type annotations.

## Business Objective

- **Type Safety**: Catch errors at compile time rather than in the field
- **Maintainability**: Modularize 8+ concerns (DOM, state, I/O, search, copy/paste, tabs, mermaid, view modes) into 7 focused modules under 150 lines each
- **Developer Velocity**: Enable contributors to reason about a single module without touching unrelated code
- **Reliability**: Eliminate circular dependencies; enforce SRP and DRY patterns

## Problem Statement

Currently, `public/app.js` is 820 lines containing 47 functions with tangled responsibilities:
- DOM queries scattered throughout
- State mutations hidden in event listeners
- No clear module boundaries (e.g., search logic lives with rendering logic)
- No TypeScript enforcement—refactorings break unexpectedly
- File I/O, caching, and tab management mixed together

Result: Adding a single feature requires touching 3+ "domains" simultaneously, risking regressions.

## User Stories

As a **developer**, I can reason about file-loading logic without understanding DOM rendering code.

As a **maintainer**, I can add a new view mode (e.g., outline view) without modifying the search module.

As a **contributor**, I can see type errors before running the app, catching missing null checks.

## Acceptance Criteria

1. **All TypeScript Strict Mode**: `tsc --strict` passes with zero errors
2. **Module Granularity**: Each of 7 modules is <150 lines; clear responsibility
3. **No Circular Dependencies**: Module import graph is acyclic (enforced via imports)
4. **Bundle Size**: App bundle ≤ 150KB gzipped (current ~80KB; budget for type adds ~10–15%)
5. **Build Performance**: `npm run dev` rebuilds in <2s; hot reload under 500ms
6. **Type Coverage**: ≥90% of runtime code has inferred or explicit types

## Success Metrics

| Metric | Target | Baseline |
|--------|--------|----------|
| Build time (dev) | <2s | ~500ms (unchanged) |
| Type coverage | >90% | 0% |
| Bundle size (gzipped) | ≤150KB | ~80KB |
| Module max lines | <150 | 820 |
| Circular dependency count | 0 | 0 (to verify) |
| Test run time | <10s | N/A (new) |

## Scope

**In Scope**:
- Convert app.js to 7 TypeScript modules
- Add esbuild build pipeline with watch mode
- Update npm scripts (`dev`, `build`)
- Update tsconfig.json, install @types packages
- Update index.html to load bundled output

**Out of Scope**:
- Rewrite server.js (stays as-is, vanilla Express)
- Add unit tests (separate task)
- Refactor CSS or HTML templates
- Add new UI features (focus: refactor only)
