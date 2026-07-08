# TR — Backlinks Panel

**Feature ID:** backlinks-panel
**Phase:** md-reader Phase 17
**Status:** Draft
**Date:** 2026-07-08

---

## 1. Architecture Summary

Four change surfaces, zero new npm dependencies:

| Surface | Change |
|---------|--------|
| `server.js` | Two new helper functions + one new GET endpoint |
| `src/backlinksManager.ts` | New standalone frontend module (mirrors `outlineManager.ts`) |
| `public/style.css` | New `#backlinks-panel` CSS section |
| `src/app.ts` | Wiring: panel DOM, toggle button, `update()`/`clear()` call sites |

Scope decision (explicit): **single-root only**. The endpoint operates against `ROOT_DIR` only.
Cross-root fan-out (like `/api/search-multi`) is deferred. This matches the outline panel and
`/api/tree`, which are also single-root.

---

## 2. API Contract

### `GET /api/backlinks?path=<relative-path>`

**Query parameter:**
- `path` — root-relative path to the target `.md` file (e.g. `memory-bank/progress.md`)

**Success (200):**
```json
{
  "path": "memory-bank/progress.md",
  "backlinks": [
    { "path": "memory-bank/activeContext.md", "name": "activeContext.md" },
    { "path": "specs/phase-16/FRD.md", "name": "FRD.md" }
  ]
}
```
Results are sorted by `path` (localeCompare), consistent with `/api/all-files`.

**Errors:**

| Status | Condition |
|--------|-----------|
| 400 | `path` param missing, not a string, or does not end with `.md` |
| 400 | `resolveSafe(path)` returns `null` (path-traversal attempt) |

If the target file does not exist on disk, the endpoint returns 200 with whatever backlinks
are found (possibly `[]`). Backlink lookup is a corpus scan; it does not read the target file.

---

## 3. Server-Side Implementation (`server.js`)

### 3.1 `normalizeRelativePath` (server-side mirror)

This function **must** be a character-for-character logic mirror of `domHelpers.ts`'s
`normalizeRelativePath` (lines 88–103). Any divergence causes the server's resolution to
disagree with what the frontend does when a user clicks a link — a silent, hard-to-detect bug.

```javascript
// Pure-string path normalization — no Node `path` module (hrefs use forward slashes, not OS sep).
// `href`: href as written in markdown source; `filePath`: root-relative path of the linking file.
function normalizeRelativePath(href, filePath) {
  const base = href.startsWith('/')
    ? ''
    : filePath.includes('/')
      ? filePath.slice(0, filePath.lastIndexOf('/'))
      : '';
  const combined = (base ? base + '/' : '') + href.replace(/^\//, '');
  const stack = [];
  for (const part of combined.split('/')) {
    if (part === '..') stack.pop();
    else if (part === '.' || part === '') continue;
    else stack.push(part);
  }
  return stack.join('/');
}
```

### 3.2 `extractLinks`

Mirrors the `isExternalOrSpecialHref` exclusion already present in `domHelpers.ts`.
Only inline `[text](href)` syntax is scanned — the only form that renders as a navigable
in-app link in this codebase's renderer.

```javascript
function extractLinks(content) {
  const results = [];
  const re = /\[[^\[\]]*\]\(([^)]+)\)/g;
  let m;
  while ((m = re.exec(content)) !== null) {
    const raw = m[1].trim();
    if (
      !raw ||
      raw.startsWith('#') ||
      raw.startsWith('mailto:') ||
      raw.startsWith('data:') ||
      /^([a-z][a-z0-9+.-]*:)?\/\//i.test(raw)
    ) continue;
    const withoutFragment = raw.split('#')[0];
    if (!withoutFragment) continue; // was fragment-only after stripping
    if (!withoutFragment.toLowerCase().endsWith('.md')) continue;
    results.push(withoutFragment);
  }
  return results;
}
```

### 3.3 Endpoint

```javascript
app.get('/api/backlinks', (req, res) => {
  const rel = req.query.path;
  if (typeof rel !== 'string' || !rel.toLowerCase().endsWith('.md')) {
    return res.status(400).json({ error: 'invalid path' });
  }
  const abs = resolveSafe(rel);
  if (!abs) return res.status(400).json({ error: 'invalid path' });

  // Canonical root-relative forward-slash path for the target
  const target = path.relative(ROOT_DIR, abs).split(path.sep).join('/');

  const allFiles = [];
  collectMdFiles(ROOT_DIR, allFiles);

  const backlinks = [];
  for (const fileAbs of allFiles) {
    const fileRel = path.relative(ROOT_DIR, fileAbs).split(path.sep).join('/');
    if (fileRel === target) continue; // exclude self-references
    let content;
    try { content = fs.readFileSync(fileAbs, 'utf8'); } catch { continue; }
    const hrefs = extractLinks(content);
    for (const href of hrefs) {
      if (normalizeRelativePath(href, fileRel) === target) {
        backlinks.push({ path: fileRel, name: path.basename(fileRel) });
        break; // one match per file is sufficient
      }
    }
  }

  backlinks.sort((a, b) => a.path.localeCompare(b.path));
  res.json({ path: target, backlinks });
});
```

`collectMdFiles` and `resolveSafe` are reused unchanged. `path.sep` join is a no-op on Linux
but future-proofs against Windows path separators from `path.relative`.

---

## 4. Frontend Module (`src/backlinksManager.ts`)

**Graph position:** standalone leaf — no `src/` imports. Wired only by `app.ts`.

```
backlinksManager.ts  (no src imports — standalone leaf, mirrors outlineManager.ts)
app.ts               → backlinksManager  (new import)
```

### Public interface

```typescript
export interface BacklinkEntry {
  path: string;
  name: string;
}

export class BacklinksManager {
  constructor(panelEl: HTMLElement, onNavigate: (path: string) => void)

  // Fetches /api/backlinks?path=<path>, shows "Loading…", then renders results.
  // MUST use the generation-counter guard (see below) — fast tab/root switching
  // can otherwise let a slow, stale fetch overwrite a newer file's results.
  update(path: string): Promise<void>

  // Empties the panel content; call on tab close or when no file is active.
  // Also bumps the generation counter, discarding any in-flight fetch's result.
  clear(): void

  show(): void
  hide(): void
}
```

### Generation-counter guard (REQUIRED — not optional)

`update()` is called on every tab activation. If the user switches tabs (or roots)
faster than a `/api/backlinks` request resolves, a stale response arriving late must
NOT overwrite the panel with the wrong file's backlinks. This exact bug shape has
shipped and been fixed twice already in this codebase (`dirPicker.ts`'s `fetchNearby()`
and `chatManager.ts`'s `submit()`) — mirror their pattern exactly, do not invent a new one:

```typescript
private _generation = 0;

async update(path: string): Promise<void> {
  this._generation++;
  const generation = this._generation;

  this.renderLoading();

  let data: { backlinks: BacklinkEntry[] } | null;
  try {
    const res = await fetch('/api/backlinks?path=' + encodeURIComponent(path));
    if (generation !== this._generation) return; // superseded while fetch was in flight
    data = res.ok ? await res.json() : null;
    if (generation !== this._generation) return; // superseded while .json() was parsing
  } catch {
    data = null;
    if (generation !== this._generation) return;
  }

  this.render(data?.backlinks ?? []);
}

clear(): void {
  this._generation++; // discard any in-flight fetch's result
  this.panelEl.innerHTML = '';
}
```

Three check points, matching `chatManager.ts` exactly: after `fetch()` resolves, after
`.json()` resolves, and in the catch branch. `clear()` bumping `_generation` is what
makes a tab-close-during-fetch or root-switch-during-fetch safe.

### Render states

- **Loading:** `<div class="backlinks-empty">Loading…</div>` (set before fetch resolves)
- **Empty:** `<div class="backlinks-empty">No backlinks found.</div>` (mirrors `.outline-empty`)
- **Results:** `<ul class="backlinks-list">` → `<li class="backlinks-item">` →
  `<button class="backlinks-entry" type="button" title="{entry.path}">{entry.name}</button>`
  — click calls `onNavigate(entry.path)`

`title` attribute carries the full relative path as a tooltip so users can distinguish
same-named files in different directories.

**Size:** must stay ≤ 150 lines (CLAUDE.md SRP rule). `outlineManager.ts` is 121 lines and is
the structural template.

---

## 5. CSS (`public/style.css`)

Append a new section **after** the `/* ── Heading Outline ── */` block. All values mirror the
outline panel directly; only the ID and class prefixes change.

Key rules (exact values to match existing outline panel):
- `#backlinks-panel`: `background: var(--bg-panel)`, `border-left: 1px solid var(--border)`,
  `width: 240px`, `min-width: 160px`, `max-width: 50vw`, `overflow-y: auto`, `flex-shrink: 0`
- `#backlinks-panel.hidden`: `display: none` — **must be its own ID-scoped rule**; do not
  rely on any generic `.hidden` utility class (it does not exist in this codebase; past phases
  shipped bugs by assuming it did)
- `.backlinks-header`: `position: sticky`, `top: 0`, `z-index: 5`, mirrors `.outline-header`
- `.backlinks-title`: 14px, `var(--text-dim)`, 600 weight, uppercase, `0.05em` letter-spacing
- `.backlinks-list`: `list-style: none`, `margin: 0`, `padding: 8px 0`
- `.backlinks-item`: `list-style: none`, `margin: 0`
- `.backlinks-entry`: block button, full width, left-aligned, no background, hover uses
  `var(--accent)` at low opacity — mirror `.outline-entry` exactly
- `.backlinks-empty`: `padding: 10px 12px`, `font-size: 12px`, `color: var(--text-dim)`

---

## 6. `app.ts` Wiring

Mirror the outline panel pattern (current `app.ts` lines ~179–196 for DOM construction,
~501–513 for toggle button).

**DOM construction** (after `outlinePanelEl` is appended to `sidebarEl`):
```typescript
const backlinksPanelEl = document.createElement('div');
backlinksPanelEl.id = 'backlinks-panel';
backlinksPanelEl.className = 'backlinks-panel hidden';
// ... header + content child, same shape as outline panel ...
sidebarEl.appendChild(backlinksPanelEl);
const backlinksManager = new BacklinksManager(backlinksContentEl, navigateTo);
```

**Toggle button** (append to `toolbarViewClusterEl` alongside `outlineToggleBtn`):
```typescript
const backlinksToggleBtn = document.createElement('button');
backlinksToggleBtn.id = 'backlinks-toggle';
backlinksToggleBtn.className = 'icon-btn';
backlinksToggleBtn.title = 'Show/hide backlinks';
// SVG icon: inbound-arrow or link-chain motif (13×13, stroke="currentColor")
toolbarViewClusterEl.appendChild(backlinksToggleBtn);

backlinksToggleBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const wasHidden = backlinksPanelEl.classList.contains('hidden');
  animateHeightToggle(backlinksPanelEl, wasHidden, 'hidden');
});
```

**Update call sites** — wherever `outlineManager.render()` is called after a file loads,
also call `backlinksManager.update(activePath)` (fire-and-forget; the Promise rejection
should be caught and silently ignored, consistent with the codebase's silent-catch pattern).

**Clear call sites** — wherever `outlineManager.clear()` is called (tab switch, tab close,
no-active-file state), also call `backlinksManager.clear()`.

---

## 7. Dependencies & Constraints

| Item | Status |
|------|--------|
| New npm packages | **None** |
| `collectMdFiles` (server.js) | Reused unchanged |
| `resolveSafe` (server.js) | Reused unchanged |
| `animateHeightToggle` (domHelpers.ts) | Already imported in `app.ts` |
| `ai-service/` subprocess | **Not involved** — backlinks index is built in core app only |

---

## 8. Performance

The endpoint does a synchronous walk of all `.md` files + per-file `readFileSync` + regex —
identical in character to `/api/search`. Expected latency on a 1,000-file root: 50–300 ms.
The panel shows "Loading…" while in flight; no other UI is blocked.

No persistent index in Phase 17. If latency is measured as a problem for very large roots,
a lazy in-memory cache (Map keyed by target path, invalidated on POST /api/root) is the
natural upgrade path.
