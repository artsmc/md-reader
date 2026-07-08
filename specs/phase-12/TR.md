# TR — Activity Log (SQLite) + Chat Panel Onboarding / History (md-reader Phase 12)

## Feature ID: activity-log-chat-history | Date: 2026-07-08

## 1. Architecture Overview

```
Browser
  │── POST /api/ask ─────────────▶ server.js (port 4400, CommonJS)
  │                                     │  logEvent('ask', root, {...})
  │                                     ▼
  │── GET  /api/ask-history ─────▶ server.js ──▶ activityDb.getAskHistory()
  │── DELETE /api/ask-history ───▶ server.js ──▶ activityDb.deleteAskHistory()
  │── POST /api/activity ────────▶ server.js ──▶ activityDb.logEvent()
  │     (quick_open only)
  │
  │  existing handlers also call logEvent inline:
  │  GET /api/file   ──▶  logEvent('file_view', ROOT_DIR, { path })
  │  GET /api/search ──▶  logEvent('search', ROOT_DIR, { query, resultCount, truncated })
  │  POST /api/root  ──▶  logEvent('root_switch', newRoot, { from, to })
  │
  │                               activityDb.js (new, repo root, CommonJS)
  │                               better-sqlite3 · WAL mode
  │                               data/activity.sqlite3
  │
  └── src/chatManager.ts (Phase 9, modified)
       ├── _emptyStateEl   (onboarding explainer + 4 sample prompts)
       ├── .chat-tab-toggle  (Chat / History two-button toggle)
       ├── _historyPanelEl   (container for ChatHistoryManager)
       └── src/chatHistory.ts (new standalone module)
            ├── GET  /api/ask-history?root=&limit=
            └── DELETE /api/ask-history?root=
```

`ai-service` is entirely unchanged. `logEvent()` is synchronous and swallows all errors
internally — a logging failure can never convert a successful HTTP response into a 500.

## 2. New Dependency: better-sqlite3

Add to the core app's `package.json` (`dependencies`, NOT `ai-service/package.json`):

```json
"better-sqlite3": "^12.11.1"
```

**Implementation note:** `^9.x` does not build against Node 24.x (ABI 137) — its
native bindings target a V8 API (`Undefined()` returning `Local<Primitive>`) that
changed, and no prebuilt binary exists for that ABI on 9.x. `^12.11.1` installs
cleanly via a prebuilt binary on this Node version. The API surface used by
`activityDb.js` (`new Database`, `.pragma`, `.exec`, `.prepare`, `.run`, `.all`) is
identical across 9.x-12.x, so this version bump requires zero code changes below.

Add to `devDependencies` for editor tooling (not needed at runtime; `server.js` is
plain JS):

```json
"@types/better-sqlite3": "^7.6.11"
```

**Rationale:** The data model is one generic table; better-sqlite3's synchronous API
matches the sync `fs` calls already throughout `server.js`, and its CommonJS module
fits the runtime with no build step. Prisma was considered and rejected: its
schema-file + `prisma generate` codegen step conflicts with `server.js` being plain
synchronous CommonJS. This is a deliberate, explicitly-approved exception to Phase 9's
"core app stays at zero new deps" boundary — that boundary was specific to avoiding
Mastra/AI weight in the core app, not a blanket prohibition on all new dependencies.

Also add `data/` to `.gitignore` (currently lists `dist/`, `.env`,
`ai-service/node_modules/`).

## 3. New File: activityDb.js

New file at repo root, sibling to `server.js`. CommonJS (`require`/`module.exports`),
no build step, runs directly in the same Node process as `server.js`.

```javascript
// activityDb.js
'use strict';
const Database = require('better-sqlite3');
const fs       = require('fs');
const path     = require('path');

const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });   // no-op if already exists

const db = new Database(path.join(DATA_DIR, 'activity.sqlite3'));
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    type       TEXT    NOT NULL,
    root       TEXT    NOT NULL,
    created_at INTEGER NOT NULL,
    data       TEXT    NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_events_type_root_created
    ON events(type, root, created_at);
`);

const stmtInsert    = db.prepare(
  'INSERT INTO events (type, root, created_at, data) VALUES (?, ?, ?, ?)'
);
const stmtGetAsk    = db.prepare(
  'SELECT * FROM events WHERE type = ? AND root = ? ORDER BY created_at DESC LIMIT ?'
);
const stmtDeleteAsk = db.prepare(
  'DELETE FROM events WHERE type = ? AND root = ?'
);

function logEvent(type, root, dataObj) {
  try {
    stmtInsert.run(type, root, Date.now(), JSON.stringify(dataObj));
  } catch (err) {
    console.error('[activityDb] logEvent failed:', err.message);
  }
}

function getAskHistory({ root, limit }) {
  const cap  = Math.min(limit || 50, 200);
  const rows = stmtGetAsk.all('ask', root, cap);
  return rows.map((row) => {
    let d = {};
    try { d = JSON.parse(row.data); } catch { /* leave empty */ }
    return {
      id:        row.id,
      root:      row.root,
      createdAt: row.created_at,
      question:  d.question ?? '',
      answer:    d.answer   ?? '',
      sources:   d.sources  ?? [],
      model:     d.model    ?? 'cheap',
    };
  });
}

function deleteAskHistory(root) {
  const info = stmtDeleteAsk.run('ask', root);
  return { deleted: info.changes };
}

module.exports = { logEvent, getAskHistory, deleteAskHistory };
```

**Key invariants:**
- `logEvent` wraps every call in try/catch and never re-throws — hard requirement, not
  an implementation nicety. A logging failure must never turn a good response into a 500.
- `stmtDeleteAsk` passes `type = 'ask'` explicitly — "Clear history" can never
  inadvertently delete `search`, `file_view`, `quick_open`, or `root_switch` rows for
  the same root.
- `getAskHistory` clamps `limit` server-side regardless of client input.
- Prepared statements are created at module load (not per-request), matching
  better-sqlite3's intended usage for performance.

## 4. Schema

```sql
CREATE TABLE IF NOT EXISTS events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  type       TEXT    NOT NULL,   -- 'ask'|'search'|'quick_open'|'file_view'|'root_switch'
  root       TEXT    NOT NULL,
  created_at INTEGER NOT NULL,   -- Date.now(), epoch ms
  data       TEXT    NOT NULL    -- JSON blob; shape varies by type (see table below)
);
CREATE INDEX IF NOT EXISTS idx_events_type_root_created
  ON events(type, root, created_at);
```

**`data` blob shapes per event type:**

| type | data shape |
|---|---|
| `ask` | `{ question, model, answer, sources[] }` |
| `search` | `{ query, resultCount, truncated }` (single-root) or `{ query, roots[], resultCount }` (multi-root) |
| `quick_open` | `{ path }` |
| `file_view` | `{ path }` |
| `root_switch` | `{ from, to }` |

`root` is NOT NULL for all five types. `root_switch` logs under the *new* root (`to`
value). Multi-root search logs under `validRoots[0] || ROOT_DIR` with the full
`roots` array in the data blob.

## 5. server.js Changes (Existing Handlers)

### 5a. Require activityDb

Add near the top of `server.js`, after the existing `require` block:

```javascript
const { logEvent, getAskHistory, deleteAskHistory } = require('./activityDb');
```

### 5b. POST /api/root — root_switch event (lines ~87–104)

Capture the previous root BEFORE the `ROOT_DIR` assignment — nothing currently holds
the old value after reassignment:

```javascript
app.post('/api/root', (req, res) => {
  // ... existing validation (raw, resolved, stat checks) ...
  const previousRoot = ROOT_DIR;                                   // capture before
  ROOT_DIR = resolved;
  logEvent('root_switch', resolved, { from: previousRoot, to: resolved });
  res.json({ root: ROOT_DIR });
});
```

### 5c. GET /api/file — file_view event (lines ~121–133)

Add inside the `readFile` callback, on the success path only (not on the `err` path):

```javascript
fs.readFile(abs, 'utf8', (err, content) => {
  if (err) return res.status(404).json({ error: 'not found' });
  logEvent('file_view', ROOT_DIR, { path: rel });
  res.json({ path: rel, content });
});
```

`FileManager` caches content client-side by path; this fires once per file per
root-session, not on every tab-switch or scroll event.

### 5d. GET /api/search — search event (lines ~229–262)

Add after `res.json(...)` on the non-early-return code path (skip the `q.length < 2`
early-return at the top of the handler):

```javascript
  res.json({ query: q, results, truncated: matchCount > results.length });
  logEvent('search', ROOT_DIR, {
    query: q,
    resultCount: results.length,
    truncated: matchCount > results.length,
  });
```

### 5e. GET /api/search-multi — search event (lines ~264–312)

Add after `res.json(...)`:

```javascript
  res.json({ query: q, results, truncated: matchCount > results.length });
  logEvent('search', validRoots[0] || ROOT_DIR, {
    query: q,
    roots: validRoots,
    resultCount: results.length,
  });
```

### 5f. POST /api/ask — restructure to capture-then-log (lines ~341–357)

Replace the existing handler with a minimal-diff version that logs only on HTTP 200
from ai-service, with zero behavior change on all error and down paths. The response
body is buffered into `body` so `logEvent` can read `body.answer`/`body.sources`
before the response is sent:

```javascript
app.post('/api/ask', async (req, res) => {
  const { question, root, model } = req.body || {};
  if (typeof question !== 'string' || !question.trim())
    return res.status(400).json({ error: 'invalid_request' });
  const effectiveRoot  = root  || ROOT_DIR;
  const effectiveModel = model || 'cheap';
  try {
    const r = await fetch('http://127.0.0.1:4401/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, root: effectiveRoot, model: effectiveModel }),
      signal: AbortSignal.timeout(30_000),
    });
    const body = await r.json();
    if (r.ok) {
      logEvent('ask', effectiveRoot, {
        question,
        model:   effectiveModel,
        answer:  body.answer,
        sources: body.sources,
      });
    }
    return res.status(r.ok ? 200 : 502).json(body);
  } catch (err) {
    const down = err.code === 'ECONNREFUSED' || err.name === 'TypeError';
    return res.status(503).json({ error: down ? 'service_unavailable' : 'proxy_error' });
  }
});
```

## 6. New API Endpoints in server.js

Add all three handlers after the restructured `POST /api/ask` and before the Vite
middleware block.

### GET /api/ask-history

```javascript
app.get('/api/ask-history', (req, res) => {
  const root = (req.query.root || '').toString().trim();
  if (!root) return res.status(400).json({ error: 'root_required' });
  const limit = parseInt(req.query.limit, 10) || 50;
  res.json({ history: getAskHistory({ root, limit }) });
});
```

**Success response shape:**
```json
{
  "history": [
    {
      "id": 42,
      "root": "/home/artsmc/applications",
      "createdAt": 1751980800000,
      "question": "What is the pin cap for dir history?",
      "answer": "The pin cap is 10 entries …",
      "sources": ["specs/phase-3/FRD.md"],
      "model": "cheap"
    }
  ]
}
```

**Error:** 400 `{ "error": "root_required" }` when `root` param is absent or empty.

### DELETE /api/ask-history

```javascript
app.delete('/api/ask-history', (req, res) => {
  const root = (req.query.root || '').toString().trim();
  if (!root) return res.status(400).json({ error: 'root_required' });
  res.json(deleteAskHistory(root));
});
```

**Success response:** `{ "deleted": 7 }` — count of rows removed.
**Error:** 400 `{ "error": "root_required" }`.

### POST /api/activity

```javascript
app.post('/api/activity', (req, res) => {
  const { type, root, data } = req.body || {};
  if (type !== 'quick_open')
    return res.status(400).json({ error: 'invalid_type' });
  if (typeof root !== 'string' || !root)
    return res.status(400).json({ error: 'root_required' });
  if (typeof data?.path !== 'string' || data.path.length >= 2000)
    return res.status(400).json({ error: 'invalid_data' });
  logEvent('quick_open', root, { path: data.path });
  res.status(204).end();
});
```

Always responds 204 even when `logEvent` internally swallows an error — the endpoint is
fire-and-forget from the frontend; a logging failure must never surface as a UI error.

The strict `type !== 'quick_open'` check (not an array of allowed types) is intentional:
`quick_open` is the only client-writable event type this phase. Expanding the allowlist
in a future phase requires an explicit code change, preventing this endpoint from
becoming a general-purpose write sink even in a single-user localhost context — matching
the `resolveSafe()`-everywhere validation convention established in this codebase.

## 7. Frontend: src/chatManager.ts Modifications

`chatManager.ts` is 230 lines today. These changes add the tab toggle, empty state,
and history panel wiring. The `ChatHistoryManager` split into `chatHistory.ts` is the
primary mitigation for module size — all history-panel fetch/render logic lives there,
not here.

### 7a. Chat / History tab toggle

Add as its own row on `_panelEl` in `init()`, as a sibling after `.chat-header`
and before `#chat-messages`, reusing the `.search-scope-toggle` CSS shape under new class names:

```typescript
const tabToggle = document.createElement('div');
tabToggle.className = 'chat-tab-toggle';
const chatTabBtn = document.createElement('button');
chatTabBtn.type = 'button';
chatTabBtn.className = 'chat-tab-btn is-active';
chatTabBtn.textContent = 'Chat';
const histTabBtn = document.createElement('button');
histTabBtn.type = 'button';
histTabBtn.className = 'chat-tab-btn';
histTabBtn.textContent = 'History';
tabToggle.append(chatTabBtn, histTabBtn);
this._panelEl.appendChild(tabToggle);
```

Construct `_historyPanelEl` as a new `<div id="chat-history-panel">` appended to
`_panelEl` after `_messagesEl`. Store `chatTabBtn`, `histTabBtn`, and `form` as
private fields (or captured in the `init()` closure) so they are accessible from
`showHistoryEntry()`. Tab button event listeners toggle a `hidden` CSS class on both
panels and the input form — **not** the native `hidden` attribute/property. This
codebase has an established convention (`#toolbar.hidden`, `#tabbar.hidden`,
`#root-modal.hidden`, 12+ other instances in `public/style.css`) of pairing an
ID-scoped `.hidden { display: none; }` rule with `classList.add/remove('hidden')`.
`#chat-messages` and the input form already set `display` directly via their own ID
selector, which has higher specificity than the browser's default `[hidden] {
display: none }` rule — so `element.hidden = true` silently fails to hide them.
Matching CSS rules (`#chat-messages.hidden`, `#chat-input-row.hidden`,
`#chat-history-panel.hidden { display: none; }`) must be added in §10.

```typescript
chatTabBtn.addEventListener('click', () => {
  chatTabBtn.classList.add('is-active');
  histTabBtn.classList.remove('is-active');
  this._messagesEl!.classList.remove('hidden');
  form.classList.remove('hidden');
  this._historyPanelEl.classList.add('hidden');
});
histTabBtn.addEventListener('click', () => {
  histTabBtn.classList.add('is-active');
  chatTabBtn.classList.remove('is-active');
  this._messagesEl!.classList.add('hidden');
  form.classList.add('hidden');
  this._historyPanelEl.classList.remove('hidden');
  void this._chatHistory?.onActivate();
});
```

### 7b. Empty state

```typescript
// field declaration (alongside existing private fields):
private _emptyStateEl!: HTMLElement;

// inside init(), before appending _messagesEl to _panelEl:
this._emptyStateEl = document.createElement('div');
this._emptyStateEl.className = 'chat-empty-state';
const explainer = document.createElement('p');
explainer.textContent = 'Ask a question about the docs in this project.';
this._emptyStateEl.appendChild(explainer);

const prompts = [
  'What does this project do?',
  'What are the main components?',
  'Where is the API documented?',
  'What changed in the latest phase?',
];
for (const text of prompts) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'chat-sample-prompt';
  btn.textContent = text;
  btn.addEventListener('click', () => void this.submit(text));
  this._emptyStateEl.appendChild(btn);
}
this._messagesEl.appendChild(this._emptyStateEl);
```

### 7c. appendMessage and reset changes

```typescript
private appendMessage(className: string): HTMLElement {
  this._emptyStateEl?.remove();          // new first line — removes empty state on first message
  const el = document.createElement('div');
  el.className = className;
  this._messagesEl?.appendChild(el);
  if (this._messagesEl) this._messagesEl.scrollTop = this._messagesEl.scrollHeight;
  return el;
}

public reset(): void {
  this._generation++;
  // Re-insert empty state rather than leaving the panel blank:
  if (this._messagesEl) this._messagesEl.replaceChildren(this._emptyStateEl);
  this._loadingEl = null;
}
```

### 7d. showHistoryEntry (public method)

```typescript
public showHistoryEntry(question: string, answer: string, sources: string[]): void {
  // Switch to Chat tab (uses chatTabBtn/histTabBtn/form captured in init)
  chatTabBtn.classList.add('is-active');
  histTabBtn.classList.remove('is-active');
  this._messagesEl!.classList.remove('hidden');
  form.classList.remove('hidden');
  this._historyPanelEl.classList.add('hidden');

  this.appendMessage('chat-msg chat-msg--user').textContent = question;
  this.renderAnswer({ answer, sources });
}
```

No network call, no generation-counter increment — replaying stored data only.

## 8. New File: src/chatHistory.ts

Standalone module, no `src/` imports — mirrors `dirPicker.ts` / `paletteManager.ts` /
`outlineManager.ts` convention. Target: ~90–110 lines.

```typescript
// src/chatHistory.ts

const STATE_KEY = 'md-reader-state';

interface HistoryEntry {
  id: number;
  root: string;
  createdAt: number;
  question: string;
  answer: string;
  sources: string[];
  model: string;
}

export class ChatHistoryManager {
  private readonly _containerEl: HTMLElement;
  private readonly _onRestore: (q: string, a: string, sources: string[]) => void;

  constructor(
    containerEl: HTMLElement,
    onRestore: (q: string, a: string, sources: string[]) => void,
  ) {
    this._containerEl = containerEl;
    this._onRestore   = onRestore;
  }

  /** Called whenever the History tab is activated. Fetches and re-renders. */
  public async onActivate(): Promise<void> {
    const root = this._getCurrentRoot();
    this._containerEl.replaceChildren();
    if (!root) { this._renderEmpty(); return; }

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'chat-history-clear-btn';
    clearBtn.textContent = 'Clear history';
    clearBtn.addEventListener('click', () => void this._clearHistory(root));
    this._containerEl.appendChild(clearBtn);

    try {
      const res = await fetch(
        `/api/ask-history?root=${encodeURIComponent(root)}&limit=50`,
      );
      if (!res.ok) { this._renderEmpty(); return; }
      const { history } = (await res.json()) as { history: HistoryEntry[] };
      if (!history.length) { this._renderEmpty(); return; }
      for (const entry of history) this._renderEntry(entry);
    } catch {
      this._renderEmpty();
    }
  }

  private _renderEntry(entry: HistoryEntry): void {
    const item = document.createElement('div');
    item.className = 'chat-history-item';

    const preview = document.createElement('span');
    preview.className = 'chat-history-question';
    preview.textContent = entry.question;

    const ts = document.createElement('span');
    ts.className = 'chat-history-ts';
    ts.textContent = this._formatRelativeTime(entry.createdAt);

    item.append(preview, ts);
    item.addEventListener('click', () =>
      this._onRestore(entry.question, entry.answer, entry.sources),
    );
    this._containerEl.appendChild(item);
  }

  private _renderEmpty(): void {
    const el = document.createElement('div');
    el.className = 'chat-history-empty';
    el.textContent = 'No questions asked yet in this project.';
    this._containerEl.appendChild(el);
  }

  private async _clearHistory(root: string): Promise<void> {
    try {
      await fetch(`/api/ask-history?root=${encodeURIComponent(root)}`, {
        method: 'DELETE',
      });
    } catch { /* swallow */ }
    this._containerEl.replaceChildren();
    this._renderEmpty();
  }

  /** Duplicates chatManager.ts's getCurrentRoot() — intentional per CLAUDE.md convention. */
  private _getCurrentRoot(): string {
    try {
      const raw = localStorage.getItem(STATE_KEY);
      if (!raw) return '';
      const parsed = JSON.parse(raw) as { rootDir?: string };
      return typeof parsed.rootDir === 'string' ? parsed.rootDir : '';
    } catch {
      return '';
    }
  }

  private _formatRelativeTime(ms: number): string {
    const diff = Date.now() - ms;
    if (diff < 60_000)     return 'just now';
    if (diff < 3_600_000)  return `${Math.floor(diff / 60_000)}m ago`;
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
    return new Date(ms).toLocaleDateString();
  }
}
```

**`_getCurrentRoot()` duplication note:** this intentionally duplicates the identical
private method in `chatManager.ts`. The established convention (per CLAUDE.md's
localStorage keys table) is that managers read shared localStorage keys directly rather
than importing each other — `searchManager.ts` does the same with `md-reader-dir-pins`.
The duplication is documented, not accidental.

## 9. src/app.ts: quick_open Logging

Find the `new PaletteManager(...)` construction site in `src/app.ts`. Wrap the injected
`onOpenFile` callback to fire a fire-and-forget POST before delegating to the existing
file-open logic. Do not modify `paletteManager.ts` — both its call sites already funnel
through this one injected callback:

```typescript
const palette = new PaletteManager(document.body, (path) => {
  void fetch('/api/activity', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'quick_open',
      root: state.getState().rootDir,
      data: { path },
    }),
  });
  return navigateToFile(path);
});
```

The `void fetch(...)` call is intentionally unawaited — a logging failure must never
block navigation or surface as a UI error to the user.

## 10. CSS Additions (public/style.css)

Add a new `/* Phase 12: Activity Log / Chat History */` section at the end of the file.
Mirror existing patterns — no new visual language.

### Tab/History panel visibility (required — see §7a)

```css
#chat-messages.hidden,
#chat-input-row.hidden,
#chat-history-panel.hidden {
  display: none;
}
```

Follows this codebase's established `#id.hidden { display: none; }` convention
(`#toolbar.hidden`, `#tabbar.hidden`, `#root-modal.hidden`, etc.) — required because
`#chat-messages`/`#chat-input-row` set `display` via their own ID selector, which
beats the browser's default `[hidden]` rule. Toggling the native `hidden`
attribute/property here has no visible effect without this rule.

### Tab toggle (mirrors .search-scope-toggle shape)

Copy the rule block for `.search-scope-toggle` / `.search-scope-btn` /
`.search-scope-btn.is-active` and rename to `.chat-tab-toggle` / `.chat-tab-btn` /
`.chat-tab-btn.is-active`. This ensures the Chat/History toggle is visually identical
to the existing Search scope toggle in weight and shape. The verbatim copy preserves
`.search-scope-toggle`'s `margin: 4px 10px 6px`, which correctly spaces the toggle as
a standalone row — matching its new DOM placement as a sibling of `.chat-header` on
`_panelEl`, not a child of it.

### Empty state (mirrors .outline-empty)

```css
.chat-empty-state {
  padding: 1rem;
  color: var(--text-dim);
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.chat-empty-state p {
  font-style: italic;
  margin: 0 0 0.25rem;
}
```

### Sample prompt buttons

```css
.chat-sample-prompt {
  background: transparent;
  border: 1px solid var(--border);
  color: var(--accent);
  border-radius: 4px;
  padding: 0.35rem 0.6rem;
  cursor: pointer;
  text-align: left;
  font-size: 0.85rem;
  transition: background 0.1s, color 0.1s;
}
.chat-sample-prompt:hover {
  background: var(--accent);
  color: var(--bg);
}
```

### History panel

```css
.chat-history-empty {
  padding: 1rem;
  color: var(--text-dim);
  font-style: italic;
}
.chat-history-item {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid var(--border);
  cursor: pointer;
  gap: 0.5rem;
}
.chat-history-item:hover {
  background: rgba(255, 255, 255, 0.04);
}
.chat-history-question {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.9rem;
}
.chat-history-ts {
  flex-shrink: 0;
  font-size: 0.75rem;
  color: var(--text-dim);
}
.chat-history-clear-btn {
  display: block;
  margin: 0.5rem 0.75rem;
  background: transparent;
  border: 1px solid var(--border);
  color: var(--text-dim);
  border-radius: 4px;
  padding: 0.25rem 0.5rem;
  cursor: pointer;
  font-size: 0.8rem;
}
.chat-history-clear-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}
```

## 11. Module Graph Update

After this phase the graph gains one new node:

```
chatHistory.ts    (standalone — no src imports)
chatManager.ts    → chatHistory
app.ts            → chatManager (and all others)
```

`chatHistory.ts` is a leaf (no src imports), matching every other standalone manager.
`chatManager.ts` imports `ChatHistoryManager` from `chatHistory.ts` — a one-way
dependency with no cycle. `npm run type-check` will enforce this at every build.

## 12. Error Handling Table

| Layer | Scenario | Handling |
|---|---|---|
| `activityDb.js` | Any SQLite write error | `logEvent()` catches + `console.error`; never re-throws; caller's response is unaffected |
| `server.js /api/ask` | ai-service down (ECONNREFUSED) | 503 `{ error: "service_unavailable" }` — unchanged from Phase 9 |
| `server.js /api/ask` | ai-service non-200 | 502 + forwarded body — unchanged from Phase 9 |
| `server.js GET /api/ask-history` | `root` param missing | 400 `{ error: "root_required" }` |
| `server.js DELETE /api/ask-history` | `root` param missing | 400 `{ error: "root_required" }` |
| `server.js POST /api/activity` | `type !== 'quick_open'` | 400 `{ error: "invalid_type" }` |
| `server.js POST /api/activity` | `root` missing | 400 `{ error: "root_required" }` |
| `server.js POST /api/activity` | `data.path` ≥ 2 000 chars | 400 `{ error: "invalid_data" }` |
| `server.js POST /api/activity` | `logEvent()` fails internally | 204 still returned; error is console-logged only |
| `chatHistory.ts onActivate()` | `GET /api/ask-history` throws | `_renderEmpty()` shown; no error propagated to UI |
| `chatHistory.ts _clearHistory()` | `DELETE /api/ask-history` throws | Swallowed; history panel re-renders empty anyway |
| `chatManager.ts` | History tab opened before ai-service ever used | `_renderEmpty()` shows "No questions asked yet in this project." |
| `app.ts quick_open log` | `POST /api/activity` throws or returns non-204 | `void` unawaited — failure ignored completely; navigation proceeds normally |
