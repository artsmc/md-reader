# Phase 19 — AI-Assisted Snippet Editing: Task List

**Complexity key:** S = small (~30 min) · M = medium (~1–2 h) · L = large (~2–4 h)

> ⚠️ **FILE CONFLICT NOTICE** — Tasks sharing a file tag MUST NOT run in parallel.
> History note: a prior phase had two agents silently overwrite the same file.
> Tags used below: `[ai-svc-index]` `[server-js]` `[copyPopover]` `[editManager]` `[app-ts]` `[index-html]` `[style-css]`

---

## Group A — ai-service (safe to run in parallel with Group C; no shared files)

**A1** [S] Create `ai-service/src/agentSuggest.ts`
- `createSuggestAgent(tier: ModelTier): Agent` — no tools, `INSTRUCTIONS` constant, `MODEL_ALIAS` mirror from `agent.ts`
- Import `inferenceModel` from `./inference.js`, `Agent` from `@mastra/core/agent`
- Ref: TR §1.1

**A2** [S] Extend `ai-service/src/types.ts`
- Append `SuggestRequest` and `SuggestResponse` interfaces (do not modify existing ones)
- Ref: TR §1.2
- ⚠️ Confirm no other task is touching `types.ts` concurrently

**A3** [M] `[ai-svc-index]` Extend `ai-service/src/index.ts`
- Add `import { createSuggestAgent }` at top
- Add `suggestRequestSchema` (zod), `handleSuggestEdit()` function, router block entry
- Ref: TR §1.3
- Depends on: A1, A2
- ⚠️ `[ai-svc-index]` — no other task should edit `index.ts` concurrently

---

## Group B — server.js proxy (depends on A3 for route shape; isolated file)

**B1** [S] `[server-js]` Add `POST /api/suggest-edit` to `server.js`
- Mirror `POST /api/ask` pattern: validate `snippet`, defaults for `context`/`model`, `AbortSignal.timeout(30_000)`, `service_unavailable`/`proxy_error` error mapping, `logEvent`
- Ref: TR §2
- Depends on: A3 (route shape confirmed)
- ⚠️ `[server-js]` — no other task should edit `server.js` concurrently

---

## Group C — New frontend module (safe to run in parallel with Groups A & B)

**C1** [L] Create `src/suggestEdit.ts`
- `SuggestEditCallbacks` interface, `SuggestEditManager` class
- `trigger(snippet, range, capturedPath)`: build/show panel in loading state, fetch `POST /api/suggest-edit`, render result or error
- `applyAccept(suggestion, range, capturedPath)`: tab-change guard, `enterEditMode()` if needed, `marked.parse()` → `Range.deleteContents()` + fragment insertion, `markDirty()` callback
- `closePanel()`, `isOpen()`, `_buildPanel()` DOM helper
- No `src/` imports — standalone module; target ≤150 lines
- Ref: TR §3.1

**C2** [S] `[editManager]` Add `markDirtyForPath(path: string)` to `editManager.ts`
- Thin public wrapper over existing private `_markDirty(path)`
- Ref: TR §3.5
- ⚠️ `[editManager]` — no other task should edit `editManager.ts` concurrently

---

## Group D — Frontend wiring (all depend on C1; file conflicts within this group — do not parallelize D1/D2/D3/D4 against each other on the same file)

**D1** [S] `[copyPopover]` Extend `copyPopover.ts`
- Add `suggestBtnEl?: HTMLElement` to `CopyPopoverElements`
- Add optional `onSuggestEdit` third constructor parameter
- In `init()`: click listener (get snippet, clone Range, call callback, hide popover)
- In `showForSelection()` + contextmenu handler: toggle `suggestBtnEl.hidden` based on `viewMode`
- Ref: TR §3.2
- Depends on: C1 (callback signature confirmed)
- ⚠️ `[copyPopover]` — no other task should edit `copyPopover.ts` concurrently

**D2** [S] `[index-html]` Add suggest button to `index.html`
- Inside copy popover container, after the copy button: `<button id="suggest-btn" class="suggest-btn" hidden>Suggest edit</button>`
- Ref: TR §3.3
- ⚠️ `[index-html]` — no other task should edit `index.html` concurrently

**D3** [M] `[app-ts]` Wire `SuggestEditManager` in `app.ts`
- Instantiate `SuggestEditManager` with all four callbacks (see TR §3.4)
- Add `suggestBtnEl` to `copyPopoverEls`; pass `onSuggestEdit` callback to `CopyPopoverManager`
- Add `suggestEditManager` to Escape priority chain (above `copyPopoverManager`)
- Ref: TR §3.4
- Depends on: C1, C2, D1, D2
- ⚠️ `[app-ts]` — no other task should edit `app.ts` concurrently

**D4** [S] `[style-css]` Add CSS to `public/style.css`
- `.suggest-btn`, `.suggest-panel`, `.suggest-result`, `.suggest-actions`, `.is-loading` states
- Ref: TR §3.6
- Can run in parallel with D1–D3 (different file); cannot run in parallel with any other `style.css` edit
- ⚠️ `[style-css]` — confirm no concurrent style.css edits

---

## Group E — Quality Gate

**E1** [S] `npm run type-check` — resolve any type errors from new interfaces / module additions
- Depends on: all of A–D complete

**E2** [S] `npm run lint` + `npm run build` — confirm clean build
- Depends on: E1

**E3** [M] Manual browser validation checklist:
- [ ] Select text in rendered view → popover shows "Suggest edit" button
- [ ] Switch to raw view → "Suggest edit" button hidden
- [ ] Click "Suggest edit" → loading state visible
- [ ] Valid response → suggestion panel appears with Accept/Reject
- [ ] Accept → range replaced, file marked dirty, Phase 18 Save persists correctly
- [ ] Reject → document unchanged, not in edit mode if wasn't before
- [ ] Kill ai-service, click "Suggest edit" → "AI service unavailable" error, no crash
- [ ] Switch tab while loading → Accept disabled with "Tab changed" notice
- Depends on: E2

---

## Dependency Summary

```
A1 ──┐
A2 ──┴─► A3 ──► B1
                              ┌─► D1 ──┐
C1 ───────────────────────────┤         │
C2 ───────────────────────────┤─► D2 ──┼─► D3 ──► E1 ──► E2 ──► E3
                              └─► D4 ──┘
```

**Parallelism guidance:**
- A1, A2, C1, C2, D4 can all start simultaneously (no shared files)
- A3 starts after A1 + A2; B1 starts after A3
- D1 starts after C1; D2 starts independently of C1 but coordinates with D3
- D3 is the integration point — must be last in the frontend sequence
