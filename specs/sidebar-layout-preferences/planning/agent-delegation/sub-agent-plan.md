# Wave Decomposition — sidebar-layout-preferences

## Dependency graph

- Task 1 (types + store.ts): no deps
- Task 6 (SecondaryColumnManager skeleton): no deps (standalone leaf, TR §4 "Imports: None from src/")
- Task 8 (index.html): no deps
- Task 9 (style.css): no deps
- Task 2 (storePersistence.ts hydration): depends on Task 1 (imports defaultSidebarLayout)
- Task 7 (resize divider): depends on Task 6 (same file, secondaryColumn.ts)
- Task 3 (registry skeleton + applyLayout): depends on Task 1, Task 2 (schema must exist)
- Task 4 (drag-to-reorder): depends on Task 3 (same file, sectionRegistry.ts)
- Task 5 (drag-to-pop-out): depends on Task 4 (same file, sectionRegistry.ts)
- Task 10 (app.ts wiring): depends on Task 5, Task 7, Task 8, Task 9 (needs both classes + HTML ids + CSS)
- Task 11 (quality gate): depends on Task 10
- Task 12 (manual browser validation): depends on Task 11

## Waves

**Wave 1 (parallel, 4 tasks — file conflict check: store.ts+sectionRegistry.ts / secondaryColumn.ts / index.html / style.css, all disjoint):**
- Task 1 → general-purpose (sonnet/medium)
- Task 6 → general-purpose (sonnet/medium)
- Task 8 → general-purpose (sonnet/medium)
- Task 9 → general-purpose (sonnet/medium)

**Wave 2 (parallel, 2 tasks — storePersistence.ts vs secondaryColumn.ts, disjoint):**
- Task 2 (needs Task 1) → general-purpose
- Task 7 (needs Task 6) → general-purpose

**Wave 3 (solo — needs Task 1+2):**
- Task 3 → general-purpose

**Wave 4 (solo — same file as Task 3):**
- Task 4 → general-purpose

**Wave 5 (solo — same file as Task 4):**
- Task 5 → general-purpose

**Wave 6 (solo — integration, needs Task 5,7,8,9):**
- Task 10 → general-purpose

**Wave 7 (solo — gate):**
- Task 11 → orchestrator runs directly (lint/type-check/build)

**Wave 8 (solo — manual validation):**
- Task 12 → orchestrator runs directly (browser/dev-server smoke check against all 12 ACs)

## Time savings

Sequential (12 tasks, small/medium each) vs parallel Waves 1–2 collapsing 6 tasks into 2
wave-durations: roughly 4 tasks' worth of wall-clock saved. Waves 3–8 are strictly sequential
(same-file chains + integration + gate), so the win is front-loaded in Waves 1–2 only.

## Agent/model routing rationale

All 12 tasks are fully-specified implementation work against a highly prescriptive TR (near
copy-paste-level pseudocode per task) — default row of the routing table: Sonnet, medium effort.
No task meets the opus bar (no ambiguous design left open, no security-sensitive surface).
Not down-routed to Haiku: DnD/CSS interaction subtlety (stopPropagation ordering, inline-style
vs class-specificity) benefits from Sonnet's spec fidelity per the routing table's guidance.
