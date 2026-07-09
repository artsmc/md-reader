# Task Delegation Plan — Phase 14 (adhoc-file-open)

No specialized agent in this environment matches this repo's stack (plain CommonJS
Express + vanilla TypeScript/DOM, no React/Next.js/Prisma). All tasks use
**general-purpose** agents, matching how prior phases in this repo (Phase 2, 5, 7, 9)
were executed per `memory-bank/activeContext.md`.

| Task | Name | Agent | Priority | Difficulty | Depends on |
|---|---|---|---|---|---|
| 1 | adhocDb.js | general-purpose | HIGH | EASY | — |
| 3 | fileManager.ts changes | general-purpose | HIGH | MEDIUM | — |
| 4 | htmlViewer.ts renderFromContent | general-purpose | MEDIUM | EASY | — |
| 6 | index.html additions | general-purpose | MEDIUM | EASY | — |
| 2 | server.js routes | general-purpose | HIGH | MEDIUM | Task 1 |
| 5 | adhocManager.ts (new) | general-purpose | HIGH | MEDIUM | — (spec lists Task 4, not a real code dependency) |
| 7 | style.css rules | general-purpose | LOW | EASY | Task 6 |
| 8 | app.ts wiring | general-purpose | HIGH | HARD | Tasks 3, 4, 5, 6, 7 (and Task 2 for live testing) |
| 9 | Static quality gate | general-purpose | HIGH | EASY | Task 8 |
| 10 | Live interactive verification | general-purpose | HIGH | MEDIUM | Task 9 |

**Workload:** all 10 tasks run through general-purpose agents; no imbalance since each
task is spawned as its own agent invocation, not a shared long-lived worker.

**Estimated time:** Wave 1 ~10 min (max of 4 small tasks) · Wave 2 ~10 min · Wave 3
(Task 8, the highest-risk single task) ~15-20 min · Wave 4 (static gate) ~3 min ·
Wave 5 (live verification) ~15 min. Sequential-equivalent would be the sum of all
tasks (~70-80 min); wave-parallel estimate ~55-60 min.
