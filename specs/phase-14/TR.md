# TR — Ad-Hoc File Open + Sidebar Restructure (md-reader Phase 14)

## Feature ID: adhoc-file-open | Date: 2026-07-08

---

## 1. Architecture Overview

```
Browser (src/*.ts, Vite bundle)
  │
  │  Drag-drop / file-picker
  ▼
adhocManager.ts
  │  FileReader.readAsText()         ← reads dropped file client-side
  │  POST /api/adhoc                 ← saves to SQLite
  │  callback → app.ts.openAdhocTab()
  │
  ▼
fileManager.ts.openAdhocFile()       ← injects content into cache, updates AppState
  │
  ▼
app.ts.renderActiveFile()
  ├─ ad-hoc markdown → renderingEngine.render(currentRaw, viewMode)
  └─ ad-hoc HTML    → renderAdhocHtmlFile() → htmlViewer.renderFromContent()
                                              → iframe.srcdoc (no server round-trip)

                      On reload
Browser                   │
  └─ GET /api/adhoc/:id   ← per persisted ad-hoc synthetic path
     (for each id found in openTabs)

server.js (CommonJS, Express, port 4400)
  ├─ POST   /api/adhoc        → adhocDb.saveAdhocFile()
  ├─ GET    /api/adhoc        → adhocDb.listAdhocFiles()
  ├─ GET    /api/adhoc/:id    → adhocDb.getAdhocFile(id)
  └─ DELETE /api/adhoc/:id    → adhocDb.deleteAdhocFile(id)

adhocDb.js (CommonJS, better-sqlite3)
  └─ data/adhoc.sqlite3
       └─ adhoc_files table
```

**What is unchanged:** `resolveSafe()`, all existing `/api/*` routes, `activityDb.js`,
`data/activity.sqlite3`, the `POST /api/ask` proxy, all Phase 9/12/13 functionality.

---

## 2. Dependencies

**No new npm dependencies.**

`better-sqlite3` (`^9.x`) is already in `package.json` (line 20) and used by
`activityDb.js`. `@types/better-sqlite3` is already in `devDependencies` (line 29).
`adhocDb.js` requires the same package — no installation step.

`server.js` is CommonJS. `adhocDb.js` uses `'use strict'` and `require()`/`module.exports`
throughout — never ESM syntax.

---

## 3. SQLite Schema

### 3a. Database file

`data/adhoc.sqlite3` — separate from `data/activity.sqlite3`. See FRD §4 Q1 for rationale.

The `data/` directory is already `.gitignore`'d. `adhocDb.js` creates it with
`fs.mkdirSync(DATA_DIR, { recursive: true })` (same as `activityDb.js`, no-ops if present).

### 3b. Table DDL

```sql
CREATE TABLE IF NOT EXISTS adhoc_files (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  file_type  TEXT    NOT NULL CHECK(file_type IN ('md', 'html')),
  content    TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);
```

No index is required at Phase 14 scale. The table will hold at most a few dozen rows for a
single-user local tool. If a future phase adds a history/search feature over ad-hoc files,
an index on `created_at DESC` can be added then without a migration (SQLite supports
`CREATE INDEX IF NOT EXISTS`).

`file_type` is a `CHECK` constraint — server-side validation confirms the value is `'md'`
or `'html'` before inserting, so the constraint is a belt-and-suspenders guard.

`content` is `TEXT NOT NULL` — SQLite stores arbitrary UTF-8 text. Both markdown and HTML
are UTF-8 text. Binary files (images, PDFs) are rejected at the extension-validation step
before reaching this column.

### 3c. Prepared statements

```javascript
const stmtInsert = db.prepare(
  'INSERT INTO adhoc_files (name, file_type, content, created_at) VALUES (?, ?, ?, ?)'
);
const stmtList = db.prepare(
  'SELECT id, name, file_type, created_at FROM adhoc_files ORDER BY created_at DESC'
);
const stmtGet = db.prepare(
  'SELECT id, name, file_type, content, created_at FROM adhoc_files WHERE id = ?'
);
const stmtDelete = db.prepare(
  'DELETE FROM adhoc_files WHERE id = ?'
);
```

All statements are prepared at module load time (same as `activityDb.js`), not per-call.

---

## 4. API Contracts

All endpoints live in `server.js`. Error responses always use the shape `{ error: string }`
(consistent with all existing routes: `/api/root`, `/api/file`, `/api/ask`, etc.).

### 4a. `POST /api/adhoc` — Save a file

**Request**
```
Content-Type: application/json
{
  "name":     string,           // original filename, e.g. "report.md"
  "fileType": "md" | "html",    // inferred client-side, re-validated server-side
  "content":  string            // raw UTF-8 text of the file
}
```

**Responses**

| Status | Body | Condition |
|--------|------|-----------|
| 200 | `{ "id": number }` | Row inserted successfully |
| 400 | `{ "error": "Missing required fields" }` | `name`, `fileType`, or `content` absent |
| 400 | `{ "error": "Invalid fileType" }` | `fileType` not `"md"` or `"html"` |
| 413 | `{ "error": "Content too large (max 10 MB)" }` | `content.length > 10_485_760` bytes |
| 500 | `{ "error": "Failed to save file" }` | DB write threw (disk full, etc.) |

**Server-side validation** (distinct from client-side, belt-and-suspenders):
- `typeof name === 'string' && name.length > 0`
- `fileType === 'md' || fileType === 'html'`
- `content.length <= 10_485_760` (10 MB expressed in characters — conservative, UTF-8 may
  encode some chars as multi-byte, but for text files this is a reasonable proxy)

`resolveSafe()` is NOT called here. Ad-hoc content goes to SQLite, not the filesystem.
The path-traversal guard is irrelevant for a route that never touches the filesystem.

### 4b. `GET /api/adhoc` — List metadata

**Request:** No parameters.

**Response 200**
```json
[
  {
    "id":        7,
    "name":      "report.md",
    "fileType":  "md",
    "createdAt": 1752019200000
  }
]
```

Returns all rows, ordered by `created_at DESC`. Does NOT include `content` — avoids
sending potentially large blobs for all stored files at once. Callers use
`GET /api/adhoc/:id` to fetch individual content.

**Response 500**: `{ "error": "Failed to list files" }` on DB read error.

### 4c. `GET /api/adhoc/:id` — Fetch one file's full content

**Request:** `:id` is the integer primary key.

**Response 200**
```json
{
  "id":        7,
  "name":      "report.md",
  "fileType":  "md",
  "content":   "# Report\n\n...",
  "createdAt": 1752019200000
}
```

**Responses**

| Status | Body | Condition |
|--------|------|-----------|
| 200 | Full record (see above) | Row found |
| 400 | `{ "error": "Invalid id" }` | `:id` is not a positive integer |
| 404 | `{ "error": "Not found" }` | No row for that id |
| 500 | `{ "error": "Failed to fetch file" }` | DB read error |

`id` validation: `const id = parseInt(req.params.id, 10); if (!Number.isFinite(id) || id < 1)`
→ 400.

### 4d. `DELETE /api/adhoc/:id` — Delete a file's record

**Request:** `:id` is the integer primary key.

**Responses**

| Status | Body | Condition |
|--------|------|-----------|
| 200 | `{ "deleted": 1 }` | Row existed and was deleted |
| 200 | `{ "deleted": 0 }` | No row for that id (idempotent — not a 404) |
| 400 | `{ "error": "Invalid id" }` | `:id` is not a positive integer |
| 500 | `{ "error": "Failed to delete file" }` | DB write error |

The 200/`{"deleted":0}` response for missing IDs is intentionally idempotent — a client
retrying a delete after a network hiccup should not receive an error.

---

## 5. Data Model

### 5a. Synthetic path key format

```
adhoc:<numericId>/<originalFilename>
```

Examples:
- `adhoc:1/report.md`
- `adhoc:42/quarterly-slides.html`
- `adhoc:100/README.markdown`

**Properties this format satisfies:**

1. **Non-colliding with real paths.** No real root-relative path begins with `adhoc:`.
   Real paths take the form `folder/file.md` or `file.md`.

2. **Tab label extraction works without code change.** `renderTabs()` line 498 does
   `path.slice(path.lastIndexOf('/') + 1)`. For `adhoc:42/slides.html`, `lastIndexOf('/')`
   is at position 8, so `.slice(9)` = `"slides.html"`. Correct, no change needed.

3. **ID extraction is deterministic.** `parseInt(path.slice(6, path.lastIndexOf('/')))`.
   `path.slice(6)` drops the `adhoc:` prefix; `lastIndexOf('/')` finds the separator;
   the slice between them is the numeric ID string.

4. **`FileManager.isAdhocPath()` is a single string test.** `path.startsWith('adhoc:')`.

5. **`setActiveLabel(currentPath)` in `app.ts` silently no-ops.** It looks for a
   `.tree-label[data-path="adhoc:42/slides.html"]` which doesn't exist in the file tree.
   No change needed.

### 5b. `AppState` impact

`state.ts`'s `AppState` is NOT modified. `openTabs: string[]` already holds the synthetic
paths. `currentPath: string | null` already holds the active synthetic path. `currentRaw`
(the raw text content) already works as the in-memory content carrier for both markdown
and HTML content. No new fields are added to `AppState` or `PersistedState`.

The `PersistedState` written to `localStorage` will contain synthetic paths in `openTabs`.
These round-trip correctly: `loadPersisted()` restores them as strings, and the
rehydration loop (FRS §6g) repopulates the file cache from SQLite before any render occurs.

---

## 6. Security Considerations

### 6a. No `resolveSafe()` bypass

`resolveSafe()` in `server.js` is the path-traversal guard for all filesystem-reading
routes (`/api/file`, `/raw-html`, `/assets/*`). The new `/api/adhoc*` routes do NOT
serve filesystem content — they read from and write to SQLite only. `resolveSafe()` does
not apply here and is intentionally absent from these routes. A future reader should not
read that omission as a security gap.

### 6b. Extension allowlist — double enforcement

Extensions are validated at TWO points, independently:

1. **Client-side** (`adhocManager.ts`, `isAllowed()`): rejects before `FileReader` runs,
   before any network call is made.
2. **Server-side** (`POST /api/adhoc`, `fileType` parameter): `fileType` must be `'md'` or
   `'html'` — the server never infers file type from a filename; it relies on the
   client-supplied type which it validates. Even if a client bypassed the frontend
   validation and sent a crafted POST with `fileType: 'sh'`, the server would reject it
   with 400.

### 6c. Ad-hoc HTML is always sandboxed by default

Dropped HTML is arbitrary, untrusted, unvetted content from the user's local filesystem.
It may contain `<script>` tags, `<iframe>` embeds, or arbitrary inline handlers. The
security posture is identical to how tree-based HTML files have been treated since
Phase 7:

- `renderFromContent()` sets `sandbox="allow-same-origin"` only — no `allow-scripts`.
- The trust banner requires an explicit user click to enable scripts.
- Script-enabled state is per-session-open (not persisted); re-opening the same file
  defaults back to sandboxed.

This is MORE important for ad-hoc content (arbitrary origin) than for tree files (at
least confined to a known root directory). Do not weaken this posture.

### 6d. Content size limits

The 10 MB cap is enforced client-side (before FileReader, before network call) and
server-side (before DB write). This prevents a crafted very-large file from:
- Consuming excessive SQLite storage
- Causing a slow-loading `iframe.srcdoc` attribute

10 MB is conservative for text-based formats (markdown and HTML). A 10 MB plain-text
markdown file is approximately 5 million words — far beyond any realistic document.

### 6e. No path exposure in `/api/adhoc` responses

The stored and returned `name` field is the original filename only (e.g. `report.md`),
never the original filesystem path (e.g. `/home/user/Downloads/report.md`). `adhocManager.ts`
passes `file.name` (not `file.path` — browser's `File` API does not expose the full path
in standard `FileReader` usage, which is by design).

---

## 7. Performance Notes

### 7a. SQLite write on drop

`saveAdhocFile()` is a synchronous `better-sqlite3` prepared statement insert. For a 1 KB
markdown file: < 1 ms. For a 1 MB file: < 5 ms. For a 10 MB file: < 50 ms. These are
local single-user operations; no network latency is involved beyond the Express HTTP
round-trip to localhost (< 5 ms additional).

### 7b. Reload rehydration: parallel fetches

Rehydration fetches all ad-hoc file content in parallel (`Promise.allSettled()`), not
sequentially. For a user with 5 ad-hoc files averaging 50 KB each, total rehydration
time is dominated by the slowest single `GET /api/adhoc/:id` call (~5 ms on localhost),
not the sum. Worst-case for 10 files of 1 MB each: ~50 ms.

### 7c. `iframe.srcdoc` for large HTML files

`iframe.srcdoc` is set as an attribute value. Modern browsers handle large attribute
values (up to the 10 MB cap) without issue. The iframe parses the HTML asynchronously
after the attribute is set; the calling JS thread is not blocked.

### 7d. `fileManager.clearAll()` on root switch

Modified `clearAll()` iterates over `tabContentCache` and `tabScrollPositions` and skips
ad-hoc keys. For a typical user with 3–5 ad-hoc tabs and a few dozen tree tabs cached,
this iteration is negligible (< 1 ms).

---

## 8. File Layout After Phase 14

```
md-reader/
├── adhocDb.js          (NEW — sibling of activityDb.js)
├── activityDb.js       (unchanged)
├── server.js           (modified — 4 new routes)
├── index.html          (modified — hamburger btn, drop-error div)
├── public/
│   └── style.css       (modified — new selectors)
├── src/
│   ├── adhocManager.ts  (NEW)
│   ├── app.ts           (modified)
│   ├── fileManager.ts   (modified)
│   ├── htmlViewer.ts    (modified — new renderFromContent export)
│   └── ...              (state.ts, rendering.ts, etc. — unchanged)
└── data/
    ├── activity.sqlite3  (unchanged)
    └── adhoc.sqlite3     (NEW — created at first server start after Phase 14)
```

---

## 9. Quality Gate

Per this repo's established practice (`CLAUDE.md`, `specs/phase-7/task-list.md` Notes
section, and `memory-bank/activeContext.md`'s documented history of features that passed
static gates but exhibited interactive bugs): the final quality gate is NOT just the
static toolchain.

**Static gate (necessary but not sufficient):**
- `npm run lint` — clean
- `npm run type-check` — clean
- `npm run build` — clean

**Live interactive verification (required):**
- Drag-and-drop a `.md` file → tab opens, renders, persists across reload
- Drag-and-drop a `.html` file → sandboxed iframe + trust banner; enable scripts works
- Drag multiple files → multiple tabs
- Drop an unsupported file → inline error, no alert
- Hamburger button → dropdown appears; "Switch project/root…" → root modal; "Open file…" → file picker
- File picker selection → tab opens identically to drag-drop
- Reload → ad-hoc tabs rehydrate correctly
- Trash icon → tab closes + row deleted + tab absent after next reload
- Root switch → ad-hoc tabs survive; tree tabs cleared; tree-based file open unregressed
- Existing features regression check: open a tree-file tab, switch views, run search, open the quick-open palette, open/close the chat panel
