# TanStack Store Migration: Feature Requirement Document

**Feature:** `tanstack-store-migration`
**Date:** 2026-07-10
**Complexity:** High
**References:** FRS.md, GS.md, TR.md, task-list.md

---

## 1. Problem Statement

`src/state.ts` is the application's single source of truth. It is a hand-rolled class
(`StateManager`) wrapping a flat `AppState` object with manual getters and setters. This
design has two structural weaknesses that compound as the app grows:

1. **No reactivity.** Every state write requires the caller to manually decide whether to
   re-render and which parts of the UI to touch. There is no way to subscribe to specific
   slices of state; every consumer either re-renders everything or diffs nothing at all.
   The result is scattered imperative calls to `state.persist()` sprinkled across seven
   different modules, with no single enforced path for state changes.

2. **No derived/computed values.** Values that are derived from state (e.g. "is the
   current tab editable?") must be recomputed ad hoc at every call site. There is no
   layer to express "this value follows from that state field, reactively."

The app is actively growing: more sidebar panels, an edit manager, an AI chat manager, a
backlinks manager, and the concurrently-planned `sidebar-layout-preferences` feature are
all adding fields and mutation sites to `state.ts`. Continuing to grow `state.ts` ad hoc
will make it progressively harder to reason about which mutations have which side effects.

This migration replaces the hand-rolled `StateManager` with **TanStack Store**, a
framework-agnostic reactive state primitive, to provide a scalable state layer before
further features are built on top of it.

---

## 2. Explicit New-Dependency Authorization

**TanStack Store (`@tanstack/store`) is explicitly authorized as a new npm dependency.**

This is a deliberate, user-approved exception to the repo's default "no new npm
dependencies unless the task spec explicitly authorizes them" rule (see
`CLAUDE.md` - Key constraints). Implementors must not re-litigate this decision.
The authorization is granted because:

- TanStack Store's core package is framework-agnostic (no React adapter, no JSX) and
  runs cleanly in the vanilla TypeScript/DOM environment this app uses.
- The package is well-maintained (part of the TanStack monorepo), has stable semver, and
  adds a small footprint relative to the architectural benefit.
- The user explicitly made this decision as part of the feature brief.

Install only `@tanstack/store`. Do **not** install any React adapter, framework-specific
binding, or companion package.

---

## 3. Feature Scope

This is a **rip-and-replace migration of the state layer**, not a feature change. From
the user's perspective, the application must behave identically before and after
(with one additive exception: `sidebarLayout` placeholder field, see §4.2). Specifically:

- All persisted state fields survive across page reloads in exactly the same format under
  the same localStorage key (`md-reader-state`).
- All UI interactions that read or write state continue to behave as before.
- `src/state.ts` and its `StateManager` class are **deleted** — no shim, no re-export,
  no dual-state transition period. This is a full rip-and-replace in one pass.

---

## 4. Success Criteria

### 4.1 Build quality gate (non-negotiable)

- `npm run lint` exits clean.
- `npm run type-check` exits clean.
- `npm run build` exits clean.
- Zero TypeScript errors related to missing or changed state API shapes.

### 4.2 Functional equivalence

- All fields persisted by the old `persist()` method survive a browser reload in the same
  localStorage key (`md-reader-state`) and same JSON shape:
  `expandedPaths` (array), `hiddenFolders` (array), `openTabs` (array), `currentPath`,
  `viewMode`, `search`, `scrollPositions` (object), `rootDir`.
- `Set<string>` fields (`expandedPaths`, `hiddenFolders`) are held as `Set<string>` in
  memory and serialized as arrays to localStorage — same behavior as today.
- Transient fields (`isEditing`, `dirtyPaths`) are **not** persisted — same as today.
- A new `sidebarLayout` field is added to the persisted schema (placeholder value `null`)
  to reserve the slot for the `sidebar-layout-preferences` feature without requiring a
  second schema change when that spec lands. This is the only behavioral delta.

### 4.3 Completeness

- Zero `import ... from './state'` statements remain anywhere in `src/` after migration.
- `src/state.ts` is deleted.
- The module dependency graph remains strictly acyclic (`npm run type-check` enforces
  this — do not disable it).

### 4.4 Sequencing

- This migration **must land and pass the quality gate before** `specs/sidebar-layout-preferences/`
  is implemented.
- The `sidebar-layout-preferences` spec's `TR.md` and `task-list.md` must be retargeted
  to the new TanStack Store API as the final task of this migration effort.

---

## 5. Out of Scope

- Changes to `server.js` or any other backend file.
- Changes to `index.html`, `public/style.css`, or `public/sw.js`.
- Any new user-visible feature or behavioral change beyond the `sidebarLayout: null`
  placeholder field in persisted state.
- Adding a React adapter, Immer, Redux DevTools, or any persistence middleware from npm.
- Test suite creation (none exists; quality gate is lint + type-check + build + manual
  browser validation per repo `CLAUDE.md`).

---

## 6. Related Specs

| Spec | Relationship |
|---|---|
| `specs/sidebar-layout-preferences/` | Blocked by this migration; its TR.md/task-list.md must be retargeted before that feature is implemented |
| `specs/phase-18/` (edit manager) | `editManager.ts` is a consumer that must be migrated |
