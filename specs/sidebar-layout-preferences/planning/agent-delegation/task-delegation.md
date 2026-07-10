# Task Delegation — sidebar-layout-preferences

| Task | Agent | Priority | Difficulty | Depends on | Est. |
|---|---|---|---|---|---|
| 1. Layout types + store.ts | general-purpose (sonnet/medium) | HIGH | MEDIUM | — | S |
| 2. storePersistence.ts hydration | general-purpose (sonnet/medium) | HIGH | EASY | 1 | S |
| 3. Registry skeleton + applyLayout | general-purpose (sonnet/medium) | HIGH | MEDIUM | 1,2 | M |
| 4. Drag-to-reorder | general-purpose (sonnet/medium) | HIGH | MEDIUM | 3 | M |
| 5. Drag-to-pop-out | general-purpose (sonnet/medium) | MEDIUM | MEDIUM | 4 | M |
| 6. SecondaryColumnManager skeleton | general-purpose (sonnet/medium) | HIGH | EASY | — | S |
| 7. Resize divider | general-purpose (sonnet/medium) | MEDIUM | EASY | 6 | S |
| 8. index.html elements | general-purpose (sonnet/medium) | MEDIUM | EASY | — | S |
| 9. CSS additions | general-purpose (sonnet/medium) | MEDIUM | EASY | — | S |
| 10. app.ts wiring | general-purpose (sonnet/medium) | HIGH | MEDIUM | 3,4,5,6,7,8,9 | M |
| 11. Quality gate | orchestrator (direct) | HIGH | EASY | 10 | S |
| 12. Manual browser validation | orchestrator (direct) | HIGH | MEDIUM | 11 | M |

## Agent workload summary

- `general-purpose` (sonnet, medium effort): 10 tasks, all implementation work against a
  fully-specified TR. No opus/haiku routing — see sub-agent-plan.md rationale.
- Orchestrator (direct, no subagent): Tasks 11–12 — quality gate and browser validation stay
  with the orchestrator per repo convention (git commits/gate decisions are not delegated).
