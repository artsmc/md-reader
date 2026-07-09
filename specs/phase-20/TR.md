# Phase 20 — AI Action Menu: Technical Requirements

**Date:** 2026-07-08
**References:** FRD.md
**Iteration of:** Phase 19 TR.md — read that document first for the full Phase 19 contract.

---

## 1. New Request Field: `instruction`

A single `instruction: string` field is added throughout the suggest-edit stack. All other Phase 19 fields (`snippet`, `context`, `model`) are unchanged.

### 1.1 `ai-service/src/types.ts`

Update `SuggestRequest` (add one field; do not touch other interfaces):

```ts
export interface SuggestRequest {
  snippet: string;
  context: string;
  model: ModelTier;
  instruction: string;  // ADD: the specific edit instruction, e.g. "Make this shorter."
}
```

### 1.2 `ai-service/src/index.ts`

Update `suggestRequestSchema` (add one field):

```ts
const suggestRequestSchema = z.object({
  snippet: z.string().min(1),
  context: z.string(),
  model: z.enum(['cheap', 'smart']),
  instruction: z.string().min(1),   // ADD
});
```

Update `handleSuggestEdit` prompt construction (replace the existing two-branch ternary):

```ts
const { snippet, context, model, instruction } = parsed.data;

const promptParts: string[] = [];
if (context) promptParts.push(`Document context:\n${context}`);
promptParts.push(`Snippet:\n${snippet}`);
promptParts.push(`Instruction: ${instruction}`);
const prompt = promptParts.join('\n\n');
```

### 1.3 `ai-service/src/agentSuggest.ts`

Update only the opening sentence of `INSTRUCTIONS` — all no-preamble/verbatim-output rules stay:

```ts
// Before: "Rewrite or improve the snippet."
// After:
'You are a markdown editing assistant. You receive a snippet of markdown text, ' +
'its surrounding document context, and a specific instruction for how to edit it. ' +
'Follow the instruction exactly. ...'
```

The `stripPreamble()` safety net in `index.ts` is preserved and applies to all preset and custom instructions equally.

### 1.4 `server.js`

Update `POST /api/suggest-edit` handler:

```js
app.post('/api/suggest-edit', async (req, res) => {
  const { snippet, context, model, instruction } = req.body || {};
  if (typeof snippet !== 'string' || !snippet.trim())
    return res.status(400).json({ error: 'invalid_request' });
  if (typeof instruction !== 'string' || !instruction.trim())
    return res.status(400).json({ error: 'invalid_request' });
  const effectiveContext = typeof context === 'string' ? context : '';
  const effectiveModel   = model || 'cheap';
  // ... existing fetch block: add instruction to JSON.stringify body
  body: JSON.stringify({ snippet, context: effectiveContext, model: effectiveModel, instruction }),
```

---

## 2. New Module: `src/suggestMenu.ts`

**Responsibility:** AI action menu lifecycle — DOM construction, open/close/positioning, item click handling, custom-input submission. Fires `onSelect(instruction: string)` callback; knows nothing about the suggest-edit panel or the POST request. Standalone (no `src/` imports); all dependencies injected by `app.ts`.

**Target size:** ≤150 lines. No `src/` imports.

### 2.1 Interface and Class Shape

```ts
export interface SuggestMenuCallbacks {
  onSelect: (instruction: string) => void;
}

export class SuggestMenuManager {
  private menuEl: HTMLElement | null = null;
  private inputEl: HTMLInputElement | null = null;
  private _open = false;
  private _outsideClick: ((e: MouseEvent) => void) | null = null;

  isOpen(): boolean { return this._open; }

  /** Opens the menu anchored near `range`; fires callbacks.onSelect on item pick. */
  open(range: Range, callbacks: SuggestMenuCallbacks): void { ... }

  close(): void { ... }

  private _ensureMenu(callbacks: SuggestMenuCallbacks): HTMLElement { ... }
  private _position(range: Range): void { ... }
  private _submit(instruction: string, callbacks: SuggestMenuCallbacks): void { ... }
}
```

`open()` re-uses an already-built menu (lazy construction via `_ensureMenu`), clears any previous `onSelect` bindings, re-wires item clicks with the new `callbacks`, then positions and shows the menu. The `callbacks` argument is passed at open-time, not at construction-time, so the same manager instance handles every trigger with the correct per-trigger snippet/range closure from `app.ts`.

### 2.2 DOM Structure

Built once by `_ensureMenu()`, appended to `document.body`. Item `data-instruction` attributes carry the preset strings (see §5).

```html
<div id="suggest-menu" class="suggest-menu hidden">
  <!-- Ungrouped top actions -->
  <button class="suggest-menu-item" data-action="rewrite">Rewrite</button>
  <button class="suggest-menu-item" data-action="grammar">Check grammar</button>
  <!-- MAKE IT section -->
  <div class="suggest-menu-divider"></div>
  <div class="suggest-menu-section">MAKE IT</div>
  <button class="suggest-menu-item" data-action="shorter">Shorter</button>
  <button class="suggest-menu-item" data-action="descriptive">Descriptive</button>
  <button class="suggest-menu-item" data-action="detailed">Detailed</button>
  <!-- CHANGE TONE TO section -->
  <div class="suggest-menu-divider"></div>
  <div class="suggest-menu-section">CHANGE TONE TO</div>
  <button class="suggest-menu-item" data-action="friendly">Friendly</button>
  <button class="suggest-menu-item" data-action="professional">Professional</button>
  <!-- Custom instruction -->
  <div class="suggest-menu-divider"></div>
  <div class="suggest-menu-custom">
    <input type="text" class="suggest-menu-input"
           placeholder="Custom instruction…" maxlength="500" />
    <button type="button" class="suggest-menu-send" aria-label="Send">↵</button>
  </div>
</div>
```

Preset instruction strings are stored as a `const` map in `suggestMenu.ts` and written into the DOM at build time via `button.dataset.instruction = PRESETS[action]`.

### 2.3 Positioning

Use `range.getBoundingClientRect()` — the cloned Range passed from `copyPopover.ts`'s callback retains valid coordinates after the popover hides. Menu appears below the selection's bottom edge (or above if less than ~280 px remain to the viewport bottom). Clamp left/right to 8 px insets. CSS: `position: fixed`.

### 2.4 Outside-Click and Escape

- On `open()`: register a `document` `mousedown` listener (`_outsideClick`) that closes if `!menuEl.contains(e.target)`.
- On `close()`: remove the listener; clear the input value.
- Escape: handled by `app.ts`'s existing priority chain. `suggestMenuManager.isOpen()` returns `true` → `suggestMenuManager.close()` fires. Priority: menu closes before the result panel is checked (menu opens first, so it's outermost).

---

## 3. Modified: `src/suggestEdit.ts`

Only the `trigger()` signature changes; all result-panel logic, Accept/Reject, and error states are **unchanged**.

```ts
// Before:
public async trigger(snippet: string, range: Range, capturedPath: string): Promise<void>

// After:
public async trigger(
  snippet: string,
  range: Range,
  capturedPath: string,
  instruction: string,
): Promise<void>
```

In the fetch body, add `instruction` to the JSON payload:
```ts
body: JSON.stringify({ snippet, context, model: 'cheap', instruction }),
```

`suggestEdit.ts` currently sits at ~177 lines (slightly over the 150-line guideline). The `instruction` parameter adds 2 lines. No SRP violation exists — the module owns one concern (result panel lifecycle). No split required; note it in code comments.

---

## 4. Modified: `src/copyPopover.ts`

**No changes.** The `onSuggestEdit(snippet, range, path)` callback signature and click-handler logic are identical to Phase 19. The trigger button's visual label/icon change is applied only in `index.html` (§6 below).

---

## 5. Preset Instruction Strings

These exact strings are stored as `const PRESETS` in `src/suggestMenu.ts` and forwarded verbatim to the AI:

| Action key | Instruction string |
|---|---|
| `rewrite` | `"Rewrite this for clarity and flow."` |
| `grammar` | `"Fix grammar, spelling, and punctuation only. Do not change meaning, tone, or structure — make the minimum changes needed."` |
| `shorter` | `"Condense this text. Preserve all key meaning but use fewer words."` |
| `descriptive` | `"Make this more vivid and specific. Add concrete sensory or contextual detail."` |
| `detailed` | `"Expand this with more thorough explanation and supporting context."` |
| `friendly` | `"Rewrite in a casual, warm, and approachable tone."` |
| `professional` | `"Rewrite in a formal, polished, and professional tone."` |
| custom | User-typed string sent verbatim (capped at 500 chars by `maxlength` + server validation) |

---

## 6. `index.html` Change

Update the existing `#suggest-btn` label and add a chevron indicator:

```html
<!-- Before: -->
<button id="suggest-btn" class="suggest-btn" hidden>Suggest edit</button>

<!-- After: -->
<button id="suggest-btn" class="suggest-btn" hidden>✦ AI edits ▾</button>
```

---

## 7. `app.ts` Wiring Changes

```ts
const suggestMenuManager = new SuggestMenuManager();

// Change onSuggestEdit wiring (was: direct trigger call):
const copyPopoverManager = new CopyPopoverManager(
  state, copyPopoverEls,
  (snippet, range, path) => {
    suggestMenuManager.open(range, {
      onSelect: (instruction) =>
        void suggestEditManager.trigger(snippet, range, path, instruction),
    });
  },
);

// Escape priority (updated, highest → lowest):
// 1. suggestMenuManager.isOpen()   → suggestMenuManager.close()
// 2. suggestEditManager.isOpen()   → suggestEditManager.closePanel()
// 3. copyPopoverManager (existing) ...
```

No new imports from `app.ts` to `suggestEdit.ts` — it is already imported. Add `import { SuggestMenuManager } from './suggestMenu';`.

---

## 8. `public/style.css` Additions

Follow existing conventions (`--bg`, `--accent`, `--text-dim`, `--border`). Section label style mirrors `.dir-suggestion-group` exactly (10 px, `var(--text-dim)`, uppercase, 0.06em letter-spacing, 600 weight).

New selectors to add (append after Phase 19's suggest block):
- `.suggest-menu` — `position: fixed`, min-width ~220 px, `z-index` above copy popover, shadow matching dir-picker modal
- `.suggest-menu.hidden` — `display: none`
- `.suggest-menu-item` — full-width button, left-aligned, hover with `--accent`-tinted background
- `.suggest-menu-section` — mirrors `.dir-suggestion-group` (uppercase label)
- `.suggest-menu-divider` — 1 px `--border` horizontal rule, small vertical margin
- `.suggest-menu-custom` — flex row: input grows, send button fixed width
- `.suggest-menu-input` — matches codebase input style (`--bg`, `--border`, `--text`)
- `.suggest-menu-send` — small square button, `--accent` on hover

The existing `.suggest-btn` styles are updated in-place to accommodate the new "✦ AI edits ▾" label (font-size, letter-spacing) — no new selector required.

---

## 9. Updated Module Graph

```
suggestMenu.ts    (no src/ imports — standalone; callbacks injected by app.ts)
suggestEdit.ts    (no src/ imports — standalone; unchanged except trigger() signature)
copyPopover.ts    → state, domHelpers   [NO change to this file]
app.ts            → all of the above + suggestMenu.ts
```

---

## 10. Dependencies

**Zero new npm packages in either runtime.** All building blocks are already present:
- **ai-service:** `zod` (schema extension), `@mastra/core` (agent unchanged), existing `inference.ts`
- **core app:** no new runtime dependencies; `suggestMenu.ts` uses vanilla DOM APIs only
