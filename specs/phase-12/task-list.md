# Task List: Activity Log (SQLite) + Chat Panel Onboarding / History

**Feature ID:** activity-log-chat-history | **Phase:** md-reader Phase 12

Full design in `specs/phase-12/FRD.md` and `specs/phase-12/TR.md`.
No dependency on Phase 11 (purely additive — the existing Phase 9 chat panel is the base).

---

## Phase 1 — Backend Foundation

- [x] **Task 1** — Install `better-sqlite3` and update `.gitignore`.
  - Files: `package.json`, `.gitignore`
  - Add `"better-sqlite3": "^9.x"` to `dependencies`.
  - Add `"@types/better-sqlite3": "^7.x"` to `devDependencies`.
  - Add `data/` to `.gitignore`.
  - Run `npm install` to generate the updated lockfile.
  - Verify: `node -e "require('better-sqlite3')"` exits 0; `git check-ignore -v data/` confirms the path is ignored.
  - References: TR.md §2
  - Size: small

- [x] **Task 2** — Create `activityDb.js`.
  - File: `activityDb.js` (new, repo root, sibling to `server.js`)
  - Read `server.js` first to confirm the `require` style and `module.exports` convention.
  - Implement exactly as specified in TR.md §3: `DATA_DIR` creation via `fs.mkdirSync(..., { recursive: true })`, WAL + NORMAL pragmas, `events` table DDL + index, three prepared statements at module load, `logEvent`, `getAskHistory`, `deleteAskHistory`, `module.exports`.
  - **Critical:** `logEvent` MUST NOT re-throw. Verify by temporarily pointing `DATA_DIR` at a nonexistent read-only path — the function must return normally without throwing.
  - Verify: `node -e "const db = require('./activityDb'); db.logEvent('test','/',{x:1}); console.log(JSON.stringify(db.getAskHistory({root:'/',limit:5})))"` prints the logged row.
  - References: TR.md §3, §4
  - Size: medium
  - Dependency: Task 1

---

## Phase 2 — server.js Instrumentation (Existing Handlers)

- [x] **Task 3** — Require `activityDb` and instrument `POST /api/root`.
  - File: `server.js`
  - Add `const { logEvent, getAskHistory, deleteAskHistory } = require('./activityDb');` after the existing require block at the top.
  - In `POST /api/root` (lines ~87–104): add `const previousRoot = ROOT_DIR;` BEFORE `ROOT_DIR = resolved;`; add `logEvent('root_switch', resolved, { from: previousRoot, to: resolved });` after the assignment.
  - Verify: Switch root via the dir-picker; query `sqlite3 data/activity.sqlite3 "SELECT * FROM events WHERE type='root_switch'"` and confirm an entry with the correct `from`/`to` values.
  - References: TR.md §5a, §5b
  - Size: small
  - Dependency: Task 2

- [x] **Task 4** — Instrument `GET /api/file` with `file_view` event.
  - File: `server.js`
  - Inside the `readFile` callback (lines ~129–132): add `logEvent('file_view', ROOT_DIR, { path: rel });` immediately before `res.json(...)` on the success path only — not inside the `if (err)` branch.
  - Verify: Open a `.md` file in the browser; confirm a `file_view` row appears in the DB.
  - References: TR.md §5c
  - Size: small
  - Dependency: Task 3

- [x] **Task 5** — Instrument `GET /api/search` and `GET /api/search-multi`.
  - File: `server.js`
  - `GET /api/search` (lines ~229–262): add `logEvent` call after the `res.json(...)` call on the non-early-return path. Do NOT add it inside the `q.length < 2` early-return path at the top of the handler.
  - `GET /api/search-multi` (lines ~264–312): add `logEvent` call after its `res.json(...)` call.
  - Verify: Type a search query in the sidebar; confirm a `search` row in the DB with correct `query` and `resultCount` fields.
  - References: TR.md §5d, §5e
  - Size: small
  - Dependency: Task 3

- [x] **Task 6** — Restructure `POST /api/ask` to log on HTTP 200 only.
  - File: `server.js`
  - Replace the existing `POST /api/ask` handler (lines ~341–357) with the version in TR.md §5f. Key change: `await r.json()` into a `body` variable before calling `logEvent` (only when `r.ok`), then `res.status(...).json(body)`. All error and down paths (503, catch block) are unchanged in behavior.
  - Verify: Ask a question; confirm an `ask` row in the DB with populated `answer` and `sources` fields. Stop `ai-service`; ask again; confirm NO new `ask` row is added.
  - References: TR.md §5f
  - Size: small
  - Dependency: Task 3

---

## Phase 3 — New API Endpoints

- [x] **Task 7** — Add `GET /api/ask-history`.
  - File: `server.js`
  - Add the handler from TR.md §6 after the restructured `POST /api/ask`.
  - Verify: `curl "http://localhost:4400/api/ask-history?root=/home/artsmc/applications"` returns `{ history: [...] }`. Omitting `root` returns 400 `{ error: "root_required" }`.
  - References: TR.md §6
  - Size: small
  - Dependency: Task 6

- [x] **Task 8** — Add `DELETE /api/ask-history`.
  - File: `server.js`
  - Add the handler from TR.md §6.
  - Verify: Ask a question, then `curl -X DELETE "http://localhost:4400/api/ask-history?root=..."`, then `GET /api/ask-history` returns an empty `history` array. Confirm non-ask rows for that root are unaffected (`SELECT * FROM events WHERE root=? AND type != 'ask'` still returns rows).
  - References: TR.md §6
  - Size: small
  - Dependency: Task 7

- [x] **Task 9** — Add `POST /api/activity`.
  - File: `server.js`
  - Add the handler from TR.md §6. Allowlist: `type !== 'quick_open'` → 400. Length cap: `data.path.length >= 2000` → 400. Always responds 204 on the success path (even if `logEvent` swallows an internal error).
  - Verify: `curl -X POST -H "Content-Type: application/json" -d '{"type":"quick_open","root":"/home/artsmc/applications","data":{"path":"foo.md"}}' http://localhost:4400/api/activity` → 204. Sending `"type":"other"` → 400.
  - References: TR.md §6
  - Size: small
  - Dependency: Task 3

---

## Phase 4 — Frontend: src/chatManager.ts

- [x] **Task 10** — Add Chat / History tab toggle.
  - File: `src/chatManager.ts`
  - Read the full file (currently 230 lines) before editing.
  - Add the tab toggle DOM in `init()` as a sibling on `_panelEl` after `.chat-header` and before `#chat-messages` (TR.md §7a). Append a new `<div id="chat-history-panel">` to `_panelEl` after `_messagesEl`. Store `chatTabBtn`, `histTabBtn`, and `form` as private fields or in the `init()` closure so they are accessible from `showHistoryEntry()`. Wire click handlers per TR.md §7a (note: use `this._chatHistory?.onActivate()` with optional chaining — `_chatHistory` is not constructed until Task 14).
  - Verify: Panel renders the two-button toggle and clicking Chat tab restores the layout (partial — the History tab click handler is safe due to optional chaining but `_chatHistory` is null until Task 14, so the History panel cannot be fully exercised yet; defer full History tab verification to Task 14).
  - References: TR.md §7a, §11
  - Size: medium
  - Dependency: none (structural draft only; full History tab end-to-end requires Task 14)

- [x] **Task 11** — Add onboarding empty state.
  - File: `src/chatManager.ts`
  - Declare `private _emptyStateEl!: HTMLElement;`. In `init()`, create the element with class `chat-empty-state`, one `<p>` explainer, and 4 `.chat-sample-prompt` buttons each wired to `void this.submit(text)` (TR.md §7b). Append to `_messagesEl`.
  - Update `appendMessage()`: add `this._emptyStateEl?.remove();` as its new first line (TR.md §7c).
  - Update `reset()`: change `this._messagesEl.replaceChildren()` to `this._messagesEl.replaceChildren(this._emptyStateEl)` (TR.md §7c).
  - Verify: Fresh load → empty state visible with 4 prompt buttons. Click a prompt → loading bubble appears, empty state disappears. Switch roots → `reset()` runs → empty state reappears.
  - References: TR.md §7b, §7c
  - Size: small
  - Dependency: Task 10

- [x] **Task 12** — Add `showHistoryEntry()` public method.
  - File: `src/chatManager.ts`
  - Implement `public showHistoryEntry(question: string, answer: string, sources: string[]): void` per TR.md §7d. Switches to Chat tab using the `chatTabBtn`/`histTabBtn`/`form` references captured in Task 10. Calls `appendMessage` for the question and `renderAnswer` for the answer. No network call; no `_generation` bump.
  - Verify: When wired in Task 14, clicking a History entry switches to Chat tab and renders the Q&A pair. DevTools Network tab shows no new `/api/ask` request.
  - References: TR.md §7d
  - Size: small
  - Dependency: Task 10

---

## Phase 5 — New Module: src/chatHistory.ts

- [x] **Task 13** — Create `src/chatHistory.ts`.
  - File: `src/chatHistory.ts` (new)
  - Read `src/dirPicker.ts` and `src/paletteManager.ts` first to confirm the standalone-module pattern (no src imports, class exported directly).
  - Implement `ChatHistoryManager` per TR.md §8: `onActivate()`, `_renderEntry()`, `_renderEmpty()`, `_clearHistory()`, `_getCurrentRoot()`, `_formatRelativeTime()`.
  - Target: ~90–110 lines. `_getCurrentRoot()` is an intentional duplicate of `chatManager.ts`'s private method — do not import across managers (CLAUDE.md convention; mirrors how `searchManager.ts` duplicates the `dirPicker.ts` localStorage read).
  - Verify: `npm run type-check` clean. Manually: open History tab after asking a question → entry appears with relative timestamp; click "Clear history" → list empties; click an entry (once Task 14 is done) → `onRestore` fires.
  - References: TR.md §8
  - Size: medium
  - Dependency: Task 7, Task 8

- [x] **Task 14** — Wire `ChatHistoryManager` into `chatManager.ts`.
  - File: `src/chatManager.ts`
  - Add `import { ChatHistoryManager } from './chatHistory';` at the top.
  - Declare `private _chatHistory!: ChatHistoryManager;`. In `init()`, after constructing `_historyPanelEl`, construct: `this._chatHistory = new ChatHistoryManager(this._historyPanelEl, (q, a, s) => this.showHistoryEntry(q, a, s));`.
  - Verify: Full end-to-end flow: ask a question → switch to History tab → entry appears → click entry → Chat tab opens with stored Q&A rendered correctly, no `/api/ask` network call.
  - References: TR.md §8, §11
  - Size: small
  - Dependency: Task 12, Task 13

---

## Phase 6 — CSS

- [x] **Task 15** — Add Phase 12 styles to `public/style.css`.
  - File: `public/style.css`
  - Add a new `/* Phase 12: Activity Log / Chat History */` section at the end of the file.
  - Implement all rule blocks from TR.md §10:
    - `.chat-tab-toggle` / `.chat-tab-btn` / `.chat-tab-btn.is-active` — copy the `.search-scope-toggle` rule block verbatim and rename the class names.
    - `.chat-empty-state` and `.chat-empty-state p` — mirror `.outline-empty` padding/color/italic treatment.
    - `.chat-sample-prompt` + `:hover`.
    - `.chat-history-empty`, `.chat-history-item` + `:hover`, `.chat-history-question`, `.chat-history-ts`, `.chat-history-clear-btn` + `:hover`.
  - Verify: Visual inspection — Chat/History toggle is indistinguishable in visual weight from the search scope toggle; sample prompts show bordered style with accent text; long history-item questions truncate with ellipsis.
  - References: TR.md §10
  - Size: small
  - Dependency: Task 10 (need real markup to style against)

---

## Phase 7 — app.ts: quick_open Logging

- [x] **Task 16** — Wrap `PaletteManager` callback to log `quick_open` events.
  - File: `src/app.ts`
  - Read `src/app.ts` first to find the exact `new PaletteManager(...)` construction site.
  - Wrap the `onOpenFile` callback with a fire-and-forget `void fetch('/api/activity', ...)` call per TR.md §9, then delegate to the existing `navigateToFile(path)` logic unchanged. Do NOT modify `paletteManager.ts`. Keep the `const palette =` binding — it is used later in the Escape-key priority chain (`palette.isOpen()` / `palette.close()`) and `palette.init()`.
  - Verify: Open Ctrl+P, select a file; query `sqlite3 data/activity.sqlite3 "SELECT * FROM events WHERE type='quick_open'"` and confirm a row with the correct path value.
  - References: TR.md §9
  - Size: small
  - Dependency: Task 9

---

## Phase 8 — Quality Gate

- [x] **Task 17** — Full quality gate and manual verification.
  - `npm run lint` — must be clean
  - `npm run type-check` — must be clean
  - `npm run build` — must be clean
  - Manual browser checks:
    - [x] Fresh load → chat panel shows empty state with 4 sample prompts, not a blank panel (AC-1)
    - [x] Click a sample prompt → submits immediately, loading bubble appears without pressing Enter (AC-2)
    - [x] Ask a question → switch to History tab → new entry at top of list (AC-3)
    - [x] Reload page → reopen History tab → entry still present (AC-4)
    - [x] "Clear history" → tab shows empty state; open a different root's History → its entries are unaffected (AC-5)
    - [x] Switch roots → History tab reloads for the new root (AC-6)
    - [x] Click a History entry → Chat tab opens with stored Q&A; DevTools Network shows no new `/api/ask` request (AC-11)
    - [x] `data/activity.sqlite3` exists on disk; `git status` does NOT list it as untracked (AC-9)
    - [x] Query DB directly — `search`, `quick_open`, `file_view`, `root_switch` rows present after exercising each action (AC-8)
  - References: FRD.md §3 (AC-1 through AC-12)
  - Size: small
  - Dependency: all prior tasks

---

## Notes

- `chatManager.ts` is 230 lines today and already exceeds the ~150-line module guidance.
  The `ChatHistoryManager` split into `chatHistory.ts` is the primary mitigation. If
  `chatManager.ts` exceeds ~280 lines after Phase 4, consider extracting the empty-state
  DOM construction into a small helper within the same file.
- `data/activity.sqlite3` is gitignored. In a fresh clone, run `npm install` first
  (for `better-sqlite3`); `activityDb.js` creates `data/` automatically on first run —
  no manual setup step required.
- All five event types log from day one. Non-ask event browsing UI is explicitly future
  scope. Do not add a UI for `search`, `quick_open`, `file_view`, or `root_switch`
  events as part of this phase.
- Gate before moving to Phase 13: all items in Task 17 must be green.
