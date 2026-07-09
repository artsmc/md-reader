# Phase 20 — AI Action Menu: Task List

**Complexity key:** S = small (~30 min) · M = medium (~1–2 h) · L = large (~2–4 h)

> ⚠️ **FILE CONFLICT NOTICE** — Tasks sharing a file tag MUST NOT run in parallel.
> Tags: `[ai-svc-types]` `[ai-svc-agentSuggest]` `[ai-svc-index]` `[server-js]`
> `[suggestEdit]` `[suggestMenu]` `[app-ts]` `[index-html]` `[style-css]`

---

## Group A — ai-service: add `instruction` field (safe to parallel with Groups C, D1)

**A1** [S] `[ai-svc-types]` Update `ai-service/src/types.ts`
- Add `instruction: string` to `SuggestRequest` interface
- No other interfaces touched
- Ref: TR §1.1
- ⚠️ `[ai-svc-types]` — no concurrent edits to `types.ts`

**A2** [S] `[ai-svc-agentSuggest]` Update `ai-service/src/agentSuggest.ts`
- Replace opening sentence of `INSTRUCTIONS` constant: "Follow the instruction exactly." framing
- All no-preamble / verbatim-output rules stay unchanged
- Ref: TR §1.3
- ⚠️ `[ai-svc-agentSuggest]` — no concurrent edits to `agentSuggest.ts`

**A3** [S] `[ai-svc-index]` Update `ai-service/src/index.ts`
- Add `instruction: z.string().min(1)` to `suggestRequestSchema`
- Destructure `instruction` in `handleSuggestEdit`; update prompt template (three-part join)
- `stripPreamble()` is untouched
- Ref: TR §1.2
- Depends on: A1, A2
- ⚠️ `[ai-svc-index]` — no concurrent edits to `index.ts`

---

## Group B — server.js proxy (depends on A3 for schema; isolated file)

**B1** [S] `[server-js]` Update `POST /api/suggest-edit` in `server.js`
- Destructure and validate `instruction` (must be non-empty string → 400)
- Add `instruction` to forwarded `JSON.stringify` body
- All other proxy logic (timeout, error mapping, logEvent) unchanged
- Ref: TR §1.4
- Depends on: A3
- ⚠️ `[server-js]` — no concurrent edits to `server.js`

---

## Group C — New frontend module (safe to parallel with Groups A, B)

**C1** [L] `[suggestMenu]` Create `src/suggestMenu.ts`
- `SuggestMenuManager` class: `open(range, callbacks)`, `close()`, `isOpen()`
- Private: `_ensureMenu(callbacks)` (lazy DOM build per TR §2.2), `_position(range)`, `_submit(instruction, callbacks)`
- Outside-click listener registered on open, removed on close
- `PRESETS` const map with all 7 instruction strings (TR §5)
- Menuitem click → `_submit(PRESETS[action], callbacks)`
- Custom input: Enter keydown + send button click → `_submit(input.value.trim(), callbacks)` (no-op if empty)
- Input cleared on close; `id="suggest-menu"` appended to `document.body` once
- No `src/` imports; target ≤150 lines
- Ref: TR §2

**C2** [S] `[suggestEdit]` Update `src/suggestEdit.ts`
- Add `instruction: string` as 4th parameter to `trigger()`
- Add `instruction` to the `fetch` POST body JSON
- No other logic changes (result panel, Accept, Reject, error states all unchanged)
- Ref: TR §3
- ⚠️ `[suggestEdit]` — no concurrent edits to `suggestEdit.ts`

---

## Group D — Frontend wiring (all depend on C1 + C2; file conflicts within group — serialize D1/D2/D3)

**D1** [S] `[index-html]` Update `index.html`
- Change `#suggest-btn` label from `"Suggest edit"` to `"✦ AI edits ▾"`
- No other HTML changes
- Ref: TR §6
- ⚠️ `[index-html]` — no concurrent edits to `index.html`

**D2** [M] `[app-ts]` Wire `SuggestMenuManager` in `app.ts`
- Add `import { SuggestMenuManager } from './suggestMenu'`
- Instantiate `suggestMenuManager` (no constructor args)
- Change `onSuggestEdit` callback: call `suggestMenuManager.open(range, { onSelect: ... })` instead of direct `trigger()` (TR §7)
- Add `suggestMenuManager` to Escape chain above `suggestEditManager`
- Ref: TR §7
- Depends on: C1, C2, D1
- ⚠️ `[app-ts]` — no concurrent edits to `app.ts`

**D3** [M] `[style-css]` Add CSS to `public/style.css`
- Add `.suggest-menu`, `.suggest-menu.hidden`, `.suggest-menu-item`, `.suggest-menu-section`, `.suggest-menu-divider`, `.suggest-menu-custom`, `.suggest-menu-input`, `.suggest-menu-send`
- Update existing `.suggest-btn` styles in-place for the new "✦ AI edits ▾" label
- Ref: TR §8
- Can run in parallel with D1–D2 (different file)
- ⚠️ `[style-css]` — no concurrent edits to `style.css`

---

## Group E — Quality Gate

**E1** [S] `npm run type-check` — resolve any type errors from new `instruction` field across modules
- Depends on: all A–D complete

**E2** [S] `npm run lint` + `npm run build` — confirm clean build
- Depends on: E1

**E3** [M] Manual browser validation checklist:
- [ ] Select text in rendered view → popover shows "✦ AI edits ▾" button
- [ ] Trigger button hidden in raw view
- [ ] Click trigger → copy popover closes, action menu appears near selection
- [ ] Click outside menu → menu closes, no request fired
- [ ] Press Escape with menu open → menu closes
- [ ] Click each of the 7 preset items → loading panel appears, suggestion returned
- [ ] Type custom instruction + Enter → loading panel appears, suggestion returned
- [ ] Type custom instruction + click ↵ button → same as above
- [ ] Empty input + Enter → no-op, menu stays open
- [ ] Accept → range replaced, file marked dirty, Phase 18 Save persists
- [ ] Reject → document unchanged
- [ ] Kill ai-service → "AI service unavailable" error, no crash
- [ ] Switch tab while loading → Accept disabled with "Tab changed" notice
- [ ] All Phase 19 ACs still pass
- Depends on: E2

---

## Dependency Summary

```
A1 ──┐
A2 ──┴─► A3 ──► B1
C1 ─────────────────────────────┬─► D1 ──┐
C2 ─────────────────────────────┘        ├─► D2 ──► E1 ──► E2 ──► E3
                                    D3 ──┘
```

**Parallelism guidance:**
- A1, A2, C1, C2, D3 can all start simultaneously (no shared files)
- A3 after A1 + A2; B1 after A3
- D1 needs only C1 to confirm DOM shape; D2 is the integration point (needs C1, C2, D1)
- D3 (CSS) is independent of D1/D2 and can run in parallel with them
