# Wave Decomposition — Phase 14 (adhoc-file-open)

## File-conflict analysis (why each wave is safe to parallelize)

| Wave | Tasks | Files touched | Conflict check |
|---|---|---|---|
| 1 | 1, 3, 4, 6 | `adhocDb.js` (new) / `src/fileManager.ts` / `src/htmlViewer.ts` / `index.html` | 4 distinct files — safe |
| 2 | 2, 5, 7 | `server.js` / `src/adhocManager.ts` (new) / `public/style.css` | 3 distinct files — safe |
| 3 | 8 | `src/app.ts` | single task, single file — sequential by definition |
| 4 | 9 | none (read-only: lint/type-check/build) | n/a |
| 5 | 10 | none (manual browser session against running dev server) | n/a |

This mirrors this repo's own documented history (`memory-bank/activeContext.md`):
concurrent edits to the same file (`app.ts`/`server.js`) across simultaneous agents is
the one proven failure mode from Phase 2/3. No wave here has two tasks sharing a file.

## Wave timing

```
Sequential estimate:  ~75 min (sum of all 10 tasks)
Parallel estimate:    ~10 (W1) + 10 (W2) + 20 (W3) + 3 (W4) + 15 (W5) = ~58 min
Savings:              ~23%
```

Wave 3 (Task 8) dominates — it's a single large sequential task regardless of
parallelism elsewhere, so savings are bounded by Waves 1-2's overlap only.

## Execution order

1. Wave 1 — 4 agents in parallel (Tasks 1, 3, 4, 6)
2. Wave 2 — 3 agents in parallel (Tasks 2, 5, 7)
3. Wave 3 — 1 agent (Task 8)
4. Wave 4 — static gate (self, not delegated — cheap enough to run directly)
5. Wave 5 — live browser verification (self, drives `npm run dev` + a real browser)
