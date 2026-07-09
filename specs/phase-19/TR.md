# Phase 19 — AI-Assisted Snippet Editing: Technical Requirements

**Date:** 2026-07-08
**References:** FRD.md

---

## 1. ai-service Changes

### 1.1 New File: `ai-service/src/agentSuggest.ts`

Tools-free, single-shot rewriting agent. Mirrors `createDocsAgent`'s model-tier pattern; `createDocsAgent` in `agent.ts` is **not touched**.

```ts
import { Agent } from '@mastra/core/agent';
import { inferenceModel } from './inference.js';
import type { ModelTier } from './types.js';

const MODEL_ALIAS: Record<ModelTier, string> = {
  cheap: 'claude-3-haiku',
  smart: 'claude-4.5-sonnet',
};

const INSTRUCTIONS =
  'You are a markdown editing assistant. You receive a snippet of markdown text ' +
  'and its surrounding document context. Rewrite or improve the snippet. ' +
  'Return ONLY the rewritten markdown — no explanation, no preamble, no ' +
  'surrounding text. Your output is inserted verbatim to replace the original snippet.';

export function createSuggestAgent(tier: ModelTier): Agent {
  return new Agent({
    id: 'suggest-edit',
    name: 'Suggest Edit',
    instructions: INSTRUCTIONS,
    model: inferenceModel(MODEL_ALIAS[tier]),
  });
}
```

No `maxSteps` needed — single-shot `agent.generate(prompt)`, no tools.

### 1.2 `ai-service/src/types.ts` Additions

Append to existing file (do not modify existing interfaces):

```ts
/** POST /suggest-edit request body. */
export interface SuggestRequest {
  snippet: string;
  context: string;  // Raw markdown of the full document; may be empty string
  model: ModelTier;
}

/** POST /suggest-edit success response (HTTP 200). */
export interface SuggestResponse {
  suggestion: string;
}
// Error responses reuse the existing AskErrorResponse shape { error: string }.
```

### 1.3 `ai-service/src/index.ts` Additions

Add alongside (not inside) the existing `handleAsk` function. Reuses `readBody()` and `sendJson()` without modification.

```ts
// Add import at top:
import { createSuggestAgent } from './agentSuggest.js';

const suggestRequestSchema = z.object({
  snippet: z.string().min(1),
  context: z.string(),
  model: z.enum(['cheap', 'smart']),
});

async function handleSuggestEdit(req, res): Promise<void> {
  let parsedBody: unknown;
  try {
    const raw = await readBody(req);
    parsedBody = raw ? JSON.parse(raw) : {};
  } catch {
    sendJson(res, 400, { error: 'invalid_request' });
    return;
  }
  const parsed = suggestRequestSchema.safeParse(parsedBody);
  if (!parsed.success) { sendJson(res, 400, { error: 'invalid_request' }); return; }

  const { snippet, context, model } = parsed.data;
  const prompt = context
    ? `Document context:\n${context}\n\nSnippet to rewrite:\n${snippet}`
    : `Snippet to rewrite:\n${snippet}`;

  try {
    const agent = createSuggestAgent(model);
    const result = await agent.generate(prompt);
    sendJson(res, 200, { suggestion: result.text });
  } catch (err) {
    console.error('[ai-service] suggest agent.generate failed:', err);
    sendJson(res, 502, { error: 'llm_unavailable' });
  }
}
```

Wire into the router block (add before the `sendJson(res, 404, ...)` fallthrough):

```ts
if (req.method === 'POST' && req.url === '/suggest-edit') {
  handleSuggestEdit(req, res).catch((err) => {
    console.error('[ai-service] unexpected handleSuggestEdit error:', err);
    if (!res.headersSent) sendJson(res, 500, { error: 'internal_error' });
  });
  return;
}
```

---

## 2. `server.js` Proxy: `POST /api/suggest-edit`

Add after the existing `POST /api/ask` handler. Mirrors its exact structure.

**Timeout justification:** 30 s vs `/api/ask`'s 90 s. The suggest-edit agent is single-shot with no tool-calling loop; worst-case observed latency for a claude-4.5-sonnet single completion is ~25 s, so 30 s gives a 5 s safety margin without the 90 s wait `/ask` needs for multi-turn agentic calls.

```js
app.post('/api/suggest-edit', async (req, res) => {
  const { snippet, context, model } = req.body || {};
  if (typeof snippet !== 'string' || !snippet.trim())
    return res.status(400).json({ error: 'invalid_request' });
  const effectiveContext = typeof context === 'string' ? context : '';
  const effectiveModel   = model || 'cheap';
  try {
    const r = await fetch('http://127.0.0.1:4401/suggest-edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ snippet, context: effectiveContext, model: effectiveModel }),
      signal: AbortSignal.timeout(30_000),
    });
    const body = await r.json();
    if (r.ok) logEvent('suggest_edit', ROOT_DIR, {
      snippetLength: snippet.length, model: effectiveModel,
    });
    return res.status(r.ok ? 200 : 502).json(body);
  } catch (err) {
    const down = err.code === 'ECONNREFUSED' || err.name === 'TypeError';
    return res.status(503).json({ error: down ? 'service_unavailable' : 'proxy_error' });
  }
});
```

---

## 3. Frontend

### 3.1 New Module: `src/suggestEdit.ts`

**Responsibility:** suggestion panel lifecycle, fetch, Accept/Reject DOM logic. No `src/` imports — standalone (like `paletteManager.ts`); all dependencies injected by `app.ts`.

```ts
export interface SuggestEditCallbacks {
  enterEditMode: () => void;     // editManager.enterEditMode()
  markDirty: () => void;         // closure: editManager.markDirtyForPath(state.currentPath)
  getCurrentPath: () => string | null;
  getFileContent: (path: string) => string | undefined;
}

export class SuggestEditManager {
  private panelEl: HTMLElement | null = null;
  private _open = false;

  constructor(private readonly callbacks: SuggestEditCallbacks) {}

  isOpen(): boolean { return this._open; }

  async trigger(snippet: string, range: Range, capturedPath: string): Promise<void> {
    // 1. Show loading panel
    // 2. Build context: this.callbacks.getFileContent(capturedPath)?.slice(0, 8_000) ?? ''
    //    (8 000-char cap — generous context window without ballooning prompt size)
    // 3. POST /api/suggest-edit { snippet, context, model: 'cheap' }
    // 4. On 200: renderResult(data.suggestion, range, capturedPath)
    // 5. On non-200 / network error: renderError(errorMessage)
  }

  private applyAccept(suggestion: string, range: Range, capturedPath: string): void {
    // Guard: if getCurrentPath() !== capturedPath → show "Tab changed" notice, return
    // if (!editManager.isEditMode()) callbacks.enterEditMode();
    // const tmp = document.createElement('div');
    // tmp.innerHTML = (marked as { parse(s: string): string }).parse(suggestion);
    // const frag = document.createDocumentFragment();
    // while (tmp.firstChild) frag.appendChild(tmp.firstChild);
    // range.deleteContents(); range.insertNode(frag);
    // callbacks.markDirty();
    // this.closePanel();
    //
    // Note: marked.parse() may produce block elements (e.g. <p>) inserted inside
    // inline containers. This is accepted for v1 — turndownService handles the
    // resulting HTML faithfully on save.
  }

  closePanel(): void { /* add 'hidden', set _open = false */ }
}
```

`marked` is accessed as an ambient UMD global via the cast pattern already used elsewhere; it is NOT imported. Keep the file ≤150 lines; split `_buildPanel()` DOM construction into a private helper if needed.

### 3.2 Additive Changes to `copyPopover.ts`

**`CopyPopoverElements` interface** — add one optional field:
```ts
suggestBtnEl?: HTMLElement;
```

**Constructor** — add third optional parameter:
```ts
constructor(
  private readonly state: StateManager,
  private readonly els: CopyPopoverElements,
  private readonly onSuggestEdit?: (snippet: string, range: Range, path: string) => void,
) {}
```

**`init()`** — add inside the existing block (only when both `els.suggestBtnEl` and `onSuggestEdit` are present):
```ts
this.els.suggestBtnEl.addEventListener('click', () => {
  const { viewMode, currentPath } = this.state.getState();
  const markdown = getSelectionAsMarkdown(this.els.contentEl, viewMode);
  const sel = window.getSelection();
  if (!markdown || !sel || sel.rangeCount === 0 || !currentPath) return;
  const range = sel.getRangeAt(0).cloneRange(); // cloned — survives selection collapse
  this.onSuggestEdit!(markdown, range, currentPath);
  this.hide();
});
```

**`showForSelection()` and contextmenu handler** — add after `this.resetLabel()`:
```ts
if (this.els.suggestBtnEl) {
  this.els.suggestBtnEl.hidden = this.state.getState().viewMode !== 'rendered';
}
```

### 3.3 `index.html` Change

Inside the existing copy popover container `<div>`, add immediately after the existing copy button:
```html
<button id="suggest-btn" class="suggest-btn" hidden>Suggest edit</button>
```

### 3.4 `app.ts` Wiring

```ts
const suggestEditManager = new SuggestEditManager({
  enterEditMode: () => editManager.enterEditMode(),
  markDirty: () => {
    const p = state.getState().currentPath;
    if (p) editManager.markDirtyForPath(p);
  },
  getCurrentPath: () => state.getState().currentPath,
  getFileContent: (p) => fileManager.getContent(p),
});

// Pass as third arg to CopyPopoverManager:
const copyPopoverEls: CopyPopoverElements = {
  /* existing fields */,
  suggestBtnEl: document.getElementById('suggest-btn') as HTMLElement,
};
const copyPopoverManager = new CopyPopoverManager(
  state, copyPopoverEls,
  (snippet, range, path) => void suggestEditManager.trigger(snippet, range, path),
);
```

**Escape priority chain** — add `suggestEditManager` before `copyPopoverManager` in app.ts's existing Escape handler, since the suggestion panel overlays the entire UI:
```ts
// Escape priority (highest → lowest):
// 1. suggestEditManager.isOpen() → suggestEditManager.closePanel()
// 2. copyPopoverManager (existing) …
```

### 3.5 `editManager.ts` Addition (minimal)

Add one public method — thin wrapper over the existing private `_markDirty`:
```ts
markDirtyForPath(path: string): void {
  this._markDirty(path);
}
```

### 3.6 `public/style.css` Additions

Follow existing conventions (`--bg`, `--accent`, `--text-dim`, `--border` custom properties):

- `.suggest-btn` — mirrors `.view-toggle button` (font, padding, border, accent hover)
- `.suggest-panel` — `position: fixed`, `z-index` above copy popover; shadow matches dir-picker modal
- `.suggest-panel pre.suggest-result` — `max-height: 40vh; overflow-y: auto; font-family: monospace`
- `.suggest-panel .suggest-actions` — flex row, gap; Accept = `--accent` fill, Reject = ghost border
- `.suggest-panel.is-loading .suggest-result` — hidden; `.suggest-panel.is-loading .suggest-loading` — visible

---

## 4. Updated Module Graph

```
suggestEdit.ts    (no src/ imports — standalone; callbacks injected by app.ts)
copyPopover.ts    → state, domHelpers   [additive: suggestBtnEl + onSuggestEdit param]
editManager.ts                          [additive: markDirtyForPath() public method only]
app.ts            → all of the above + suggestEdit.ts
```

---

## 5. Dependencies

No new npm packages in either runtime. All required dependencies are already present:
- **ai-service:** `@mastra/core`, `zod`, `inference.ts` (LiteLLM-backed model)
- **core app:** `marked` UMD global already loaded via `<script>` in `index.html`; `turndownService` singleton in `domHelpers.ts` handles save roundtrip
