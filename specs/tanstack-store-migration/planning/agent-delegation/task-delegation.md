# Task Delegation Plan — tanstack-store-migration

No `~/.claude/agents/` custom roster fits a vanilla-TS/no-framework refactor exactly
(`frontend-developer`/`nextjs-backend-developer` etc. assume React/Next). Two routing
choices per task: **model tier** (per Lean Orchestrator Rule 1) and whether it's an
Agent-tool spawn at all vs. done directly by the orchestrator.

| # | Task | Agent / model | Priority | Difficulty | Depends on | Est. |
|---|------|----------------|----------|------------|------------|------|
| 1 | Install `@tanstack/store`, create `src/store.ts` | general-purpose / sonnet-medium | HIGH | EASY | — | 10 min |
| 2 | Create `src/storePersistence.ts` | general-purpose / sonnet-medium | HIGH | EASY | 1 | 10 min |
| 3 | Migrate `src/fileManager.ts` | general-purpose / haiku-medium | MEDIUM | EASY | 1,2 | 8 min |
| 4 | Migrate `src/rendering.ts` | general-purpose / haiku-medium | MEDIUM | EASY | 1,2 | 5 min |
| 5 | Migrate `src/viewModes.ts` | general-purpose / haiku-medium | MEDIUM | EASY | 1,2 | 8 min |
| 6 | Migrate `src/searchManager.ts` | general-purpose / haiku-medium | MEDIUM | EASY | 1,2 | 8 min |
| 7 | Migrate `src/copyPopover.ts` | general-purpose / haiku-medium | MEDIUM | EASY | 1,2 | 5 min |
| 8 | Migrate `src/editManager.ts` | general-purpose / sonnet-medium | MEDIUM | MEDIUM | 1,2 | 12 min |
| 9 | Migrate `src/app.ts` (Large, 6 Set-mutation sites) | general-purpose / sonnet-medium | HIGH | HARD | 1,2 | 25 min |
| 10 | Verify no `state.ts` imports remain, delete it, run full quality gate | general-purpose / sonnet-medium | HIGH | EASY | 3-9 | 10 min |
| 11 | Manual browser validation (11-point checklist) | **orchestrator direct** (puppeteer) | HIGH | MEDIUM | 10 | 15 min |
| 12 | Verify sidebar-layout-preferences retarget | **orchestrator direct** (Read, already independently reviewed twice) | LOW | EASY | 10 | 2 min |

**Why Haiku for 3-7:** each is a single fully-specified, self-contained file swap
against an exact target API already spelled out in TR.md/task-list.md, with a
runnable gate (`npm run type-check`). Matches Lean Orchestrator Rule 1's
down-route criteria exactly. Task 8 stays Sonnet for the Set-mutation subtlety;
Task 9 stays Sonnet given size/blast-radius even though the spec is now fully
worked out (all 6 mutation sites have concrete before/after code after the
spec-review fix pass).

**Why Tasks 11-12 are not delegated:** Task 11 needs interactive judgment against
a live browser session I already have warmed context on (from testing the
diagram-copy feature earlier this session) — cheaper and more reliable than
briefing a fresh agent on this app's UI. Task 12 has already been independently
verified twice by review agents in this conversation; a third re-verification
pass adds no value per Lean Orchestrator Rule 4 ("never re-read artifacts you
don't need").

**Agent workload summary:** 9 Agent-tool spawns (2 sonnet solo in Wave 1, 5 haiku
+ 2 sonnet in Wave 2's 7-way parallel fan-out, 1 sonnet in Wave 3), 2 tasks done
directly by the orchestrator.
