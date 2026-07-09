# Phase 22 — Continue Writing: Technical Requirements

**Date:** 2026-07-09
**References:** FRD.md; Phase 20 TR.md (read that document first — this extends it)

---

## 1. Backend Scope: Zero Changes Confirmed

`POST /api/suggest-edit`, `server.js`, `ai-service/src/index.ts` (`handleSuggestEdit`), and `ai-service/src/types.ts` (`SuggestRequest`) require **no changes**.

The replace-vs-continue decision is entirely a frontend concern. The backend receives an instruction string (§6) and returns generated text — exactly as it does for every other preset. The `SuggestRequest` schema (`snippet`, `context`, `model`, `instruction`) already carries all information the backend needs.

**agentSuggest.ts — no change, with a noted risk:** The existing `INSTRUCTIONS` say the response is inserted "to replace the original snippet." For continue mode, this is technically inaccurate — the response is inserted *after* the selection, not replacing it. However:
- The model's primary directive is "Follow the instruction exactly."
- The continue instruction string (§6) explicitly says "do not repeat or rephrase any part of the original text," directly countering any confusion.
- `stripPreamble()` in `index.ts` continues to apply regardless of mode.

**Known risk:** claude-3-haiku may occasionally prefix the continuation with a rephrased version of the original. Mitigation: the "do not repeat" clause in the instruction string. If observed in testing, the Phase 22.1 fix is adding a mode-specific clause to `INSTRUCTIONS` — not required for v1. `agentSuggest.ts` is left unchanged.

---

## 2. New Shared Type: `SuggestMode`

Exported from `src/suggestMenu.ts`; defined identically as a local type in `src/suggestEdit.ts` (keeps both modules standalone — no new import arc).

```ts
export type SuggestMode = 'replace' | 'continue';
```

---

## 3. `src/suggestMenu.ts` Changes

### 3.1 PRESETS — new shape

Change from `Record<string, string>` to `Record<string, { instruction: string; mode: SuggestMode }>`.
Existing 7 preset instruction strings (Phase 20 TR.md §5) are unchanged; all get `mode: 'replace'`.
Add the new `continue` entry with `mode: 'continue'`:

```ts
const PRESETS: Record<string, { instruction: string; mode: SuggestMode }> = {
  continue:     { instruction: "<see §6>", mode: 'continue' },
  rewrite:      { instruction: "Rewrite this for clarity and flow.", mode: 'replace' },
  grammar:      { instruction: "Fix grammar, spelling, and punctuation only. Do not change meaning, tone, or structure — make the minimum changes needed.", mode: 'replace' },
  shorter:      { instruction: "Condense this text. Preserve all key meaning but use fewer words.", mode: 'replace' },
  descriptive:  { instruction: "Make this more vivid and specific. Add concrete sensory or contextual detail.", mode: 'replace' },
  detailed:     { instruction: "Expand this with more thorough explanation and supporting context.", mode: 'replace' },
  friendly:     { instruction: "Rewrite in a casual, warm, and approachable tone.", mode: 'replace' },
  professional: { instruction: "Rewrite in a formal, polished, and professional tone.", mode: 'replace' },
};
```

### 3.2 SECTIONS — placement of "Continue writing"

Add `["continue", "Continue writing"]` as the **first** item in the null-label (ungrouped) section:

```ts
const SECTIONS = [
  {
    label: null,
    items: [
      ["continue", "Continue writing"],  // NEW — first
      ["rewrite",  "Rewrite"],
      ["grammar",  "Check grammar"],
    ],
  },
  { label: "MAKE IT", items: [["shorter","Shorter"],["descriptive","Descriptive"],["detailed","Detailed"]] },
  { label: "CHANGE TONE TO", items: [["friendly","Friendly"],["professional","Professional"]] },
];
```

### 3.3 `SuggestMenuCallbacks` — updated signature

```ts
export interface SuggestMenuCallbacks {
  // Before: onSelect: (instruction: string) => void;
  onSelect: (instruction: string, mode: SuggestMode) => void;
}
```

### 3.4 `_submit()` — pass mode

```ts
private _submit(instruction: string, mode: SuggestMode): void {
  const trimmed = instruction.trim();
  if (!trimmed || !this._currentCallbacks) return;
  this._currentCallbacks.onSelect(trimmed, mode);
  this.close();
}
```

Preset button click handlers: `btn.addEventListener('click', () => this._submit(PRESETS[action].instruction, PRESETS[action].mode))`.

Custom input submit: `this._submit(input.value, 'replace')` — custom instructions always use replace mode (FRD AC-08).

`btn.dataset.instruction` update: `btn.dataset.instruction = PRESETS[action].instruction` (was already accessing the string; now it's `.instruction`).

**Size note:** These changes add ~8 lines. Current file is ~167 lines — remains in the "slightly over the ~150-line guideline, no SRP violation" range established by Phase 20 TR.md §3.

---

## 4. `src/suggestEdit.ts` Changes

### 4.1 Local `SuggestMode` type

Add at file top (no import — keeps module standalone):

```ts
type SuggestMode = 'replace' | 'continue';
```

### 4.2 `trigger()` — 5th parameter

```ts
public async trigger(
  snippet: string,
  range: Range,
  capturedPath: string,
  instruction: string,
  mode: SuggestMode,          // NEW
): Promise<void>
```

Thread `mode` to `_showResult()`:

```ts
this._showResult(data.suggestion ?? '', range, capturedPath, mode);
```

### 4.3 `_showResult()` — 4th parameter

```ts
private _showResult(suggestion: string, range: Range, capturedPath: string, mode: SuggestMode): void {
  this._setState(false, true, false);
  this.resultEl!.textContent = suggestion;
  this._setActions(
    ['Accept', 'suggest-accept', () => this.applyAccept(suggestion, range, capturedPath, mode)],
    ['Reject', 'suggest-reject', () => this.closePanel()],
  );
}
```

### 4.4 `applyAccept()` — mode-aware DOM mutation

```ts
private applyAccept(suggestion: string, range: Range, capturedPath: string, mode: SuggestMode): void {
  if (this.callbacks.getCurrentPath() !== capturedPath) {
    this._showNotice('Tab changed — cannot apply suggestion');
    return;
  }
  this.callbacks.enterEditMode();
  const tmp = document.createElement('div');
  tmp.innerHTML = marked.parse(suggestion) as string;
  const frag = document.createDocumentFragment();
  while (tmp.firstChild) frag.appendChild(tmp.firstChild);
  if (mode === 'replace') {
    range.deleteContents();
    range.insertNode(frag);
  } else {
    // Insert as a sibling AFTER the enclosing block, not at the raw collapsed
    // point — that point is still inside the block (e.g. a <p>), so
    // range.insertNode() there would nest the new block element inside it.
    const endNode = range.endContainer;
    const endEl = endNode.nodeType === Node.TEXT_NODE ? endNode.parentElement : (endNode as Element);
    const block = endEl?.closest('p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th, pre');
    if (block?.parentNode) {
      block.parentNode.insertBefore(frag, block.nextSibling);
    } else {
      range.collapse(false);
      range.insertNode(frag);
    }
  }
  this.callbacks.markDirty();
  this.closePanel();
}
```

**Block-insertion rationale, revised during implementation (FRD §5 edge case):** The original design called for `range.collapse(false); range.insertNode(frag)` unconditionally. Live browser verification found this nests the new block element *inside* the original one — e.g. selecting an entire paragraph and accepting a continuation produced `<p>original<p>continuation</p></p>`, invalid HTML — because a collapsed range endpoint inside a `<p>` is still a position *within* that `<p>`, so `insertNode` there inserts as its child. This is not the narrow "selection ends mid-paragraph" quirk the original FRD anticipated; it reproduces on the ordinary case of selecting a whole paragraph, which TR.md itself named as the expected v1 usage pattern. Fixed by walking up from the range's end container to the nearest block-level ancestor and inserting the fragment as that block's *next sibling* instead of at the raw range point. The narrower mid-paragraph-selection quirk (continuation breaks an inline run into two blocks) remains an accepted v1 limitation, per the original rationale.

**Size note:** Adding `SuggestMode` + threading `mode` through 3 private methods adds ~20 lines (larger than originally estimated, due to the sibling-insertion fix above). Current file is ~190 lines. Slightly over the ~150-line SRP guideline but consistent with the existing precedent for this module (Phase 20 TR.md §3 already noted `suggestMenu.ts` sitting in this same "no SRP violation" range); no split required.

---

## 5. `src/app.ts` Wiring Change

One-line change in the `SuggestMenuManager.open()` call — thread `mode` through `onSelect`:

```ts
// Before (Phase 20):
onSelect: (instruction) =>
  void suggestEditManager.trigger(snippet, range, path, instruction),

// After (Phase 22):
onSelect: (instruction, mode) =>
  void suggestEditManager.trigger(snippet, range, path, instruction, mode),
```

No other app.ts changes. The Escape priority chain, copyPopover wiring, tab-change guard, and all Phase 19/20 error-state handling are unchanged.

---

## 6. Continue Writing Instruction String

```
"Continue writing from where this text ends. Write 1–3 more sentences in the same voice, tone, and style, picking up naturally where the selection leaves off. Output ONLY the new continuation — do not repeat or rephrase any part of the original text."
```

**Rationale:** The "Output ONLY the new continuation" clause directly counters the potential confusion from agentSuggest.ts's "to replace the original snippet" system prompt (§1). The "same voice, tone, and style" nudge produces coherent output. Length guidance (1–3 sentences) prevents runaway completions.

---

## 7. Updated Module Graph

No new modules, no new import arcs. All files remain standalone where they were:

```
suggestMenu.ts  (standalone — no src/ imports; exports SuggestMode, SuggestMenuCallbacks)
suggestEdit.ts  (standalone — no src/ imports; defines SuggestMode locally)
copyPopover.ts  → state, domHelpers   [UNCHANGED]
app.ts          → all of the above
```

---

## 8. Dependencies

Zero new npm packages in either runtime. No new routes, no new files, no schema changes.
