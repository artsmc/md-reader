# Wave Decomposition — tanstack-store-migration

## Dependency graph

```
Task 1 (store.ts) → Task 2 (storePersistence.ts) → { Task 3, 4, 5, 6, 7, 8, 9 } → Task 10 → { Task 11, Task 12 }
```

Tasks 3-9 each depend ONLY on Tasks 1-2 existing — not on each other. Every one
of the 7 target files (`fileManager.ts`, `rendering.ts`, `viewModes.ts`,
`searchManager.ts`, `copyPopover.ts`, `editManager.ts`, `app.ts`) is edited by
exactly one task and no task edits more than one of them, so there are zero
file conflicts across the 7-way fan-out. The task-list's own "leaf-first,
one-at-a-time" framing exists for *incremental type-check safety* during solo
execution, not because of a real dependency — `app.ts`'s target signatures for
every consumer constructor are already fully specified in TR.md/task-list.md,
not derived empirically from what Tasks 3-8 produce. `npm run type-check`
across the whole tree will show transient errors in `app.ts` while Tasks 3-8
land ahead of Task 9 — expected, not a defect; the real gate is Task 10.

## Waves

### Wave 1 — Foundation (1 spawn, sequential inside)
- **Task 1**: Install `@tanstack/store`, create `src/store.ts`
- **Task 2**: Create `src/storePersistence.ts`
- **Agent:** 1 general-purpose/sonnet-medium spawn handling both sequentially
  (too small individually to justify 2 separate spawns; Task 2 needs Task 1's
  file to exist, so no parallelism is lost by combining them).
- **File conflicts:** none — 2 new files, nothing else touches them yet.
- **Est. duration:** ~15 min (vs. 20 min sequential across 2 spawns)

### Wave 2 — Consumer migration (7 spawns, fully parallel)
- **Task 3** `fileManager.ts` → haiku-medium
- **Task 4** `rendering.ts` → haiku-medium
- **Task 5** `viewModes.ts` → haiku-medium
- **Task 6** `searchManager.ts` → haiku-medium
- **Task 7** `copyPopover.ts` → haiku-medium
- **Task 8** `editManager.ts` → sonnet-medium (Set-mutation subtlety)
- **Task 9** `app.ts` → sonnet-medium (Large, 6 Set-mutation sites, most surface area)
- **File conflicts:** none — 7 distinct target files, verified 1:1 against the
  task-list's own "Target files" header (no task shares a file with another).
- **Gate note:** each spawn's own "Verify: type-check clean" step is expected
  to show an error *in app.ts* for constructor-arg mismatches until all 7 land —
  spawns are instructed not to treat that as their own failure (see spawn
  prompt CONSTRAINTS).
- **Est. duration:** ~25 min (max of the 7, dominated by Task 9)

### Wave 3 — Verification & deletion (1 spawn, sequential)
- **Task 10**: grep-verify no `state.ts` imports remain, delete it, run
  `lint` + `type-check` + `build`.
- **Depends on:** all of Wave 2 landing (real dependency — this is the first
  point the whole tree is expected to compile clean).
- **Agent:** general-purpose/sonnet-medium.
- **Est. duration:** ~10 min

### Wave 4 — Closeout (orchestrator direct, not delegated)
- **Task 11**: manual browser validation via Puppeteer against the live dev
  server, 11-point checklist from FRS.md §6.
- **Task 12**: verify `sidebar-layout-preferences` retarget — already
  independently confirmed twice earlier this session; spot-check only.
- **Depends on:** Task 10 (clean build).
- **Est. duration:** ~15 min

## Time savings

```
Sequential (12 tasks, solo estimates summed): ~2h 13min
Parallel (sum of wave max-durations):          15 + 25 + 10 + 15 = 65 min
Savings:                                       ~51%
```

The savings come almost entirely from Wave 2's 7-way fan-out — Task 9 alone
(25 min) would otherwise sit behind 6 other tasks in a strictly sequential run.
