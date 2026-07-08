# TR — Dir-Picker Polish Pass (md-reader Phase 3)

## 1. Scope

All changes are confined to `src/dirPicker.ts` and `public/style.css`.
`server.js`, `app.ts`, and `index.html` are not modified.
No new npm packages or backend endpoints are introduced.

---

## 2. New Constants and Fields (src/dirPicker.ts)

Add alongside the existing top-level constants (`HISTORY_KEY`, `MAX_RECENT`, `DEBOUNCE_MS`, `MAX_NEARBY`):

```typescript
const PINS_KEY            = 'md-reader-dir-pins';
const NEARBY_FAIL_THRESHOLD = 2;
```

Add to the `DirPickerManager` class body alongside existing private fields:

```typescript
private _nearbyFailCount: number = 0;
private _lastNearby: string[]   = [];  // most recent successful nearby result
```

`_lastNearby` is needed so pin/remove button handlers can re-render the dropdown with accurate
nearby data without triggering a new fetch.

---

## 3. localStorage Schema — Pinned Directories

**Key:** `md-reader-dir-pins`
**Shape:** `string[]` — absolute path strings, most-recently-pinned first
**Cap:** None

**Helpers (private, mirroring `readHistory` / `writeHistory` at lines 280–305 exactly):**

```typescript
private readPins(): string[] {
  try {
    const raw = localStorage.getItem(PINS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

private writePins(pins: string[]): void {
  try {
    localStorage.setItem(PINS_KEY, JSON.stringify(pins));
  } catch { /* swallow — mirrors writeHistory */ }
}
```

---

## 4. renderDropdown() Changes

### 4.1 Updated Signature

```typescript
private renderDropdown(
  pinned: string[],
  recent: string[],
  nearby: string[],
  nearbyError?: boolean,
): void
```

### 4.2 Caller Updates

| Call site | Before | After |
|---|---|---|
| `showRecent()` | `renderDropdown(recent, [])` | `renderDropdown(this.readPins(), recent, [])` |
| `fetchNearby()` success | `renderDropdown(recent, nearby.slice(0, MAX_NEARBY))` | `renderDropdown(pins, recent, nearby.slice(0, MAX_NEARBY))` |
| `fetchNearby()` fail (count >= threshold) | `this.closeDropdown()` | `renderDropdown(pins, recent, [], true)` |

Store `nearby.slice(0, MAX_NEARBY)` into `this._lastNearby` on every successful fetch, before
calling `renderDropdown`, so inline button handlers have access to it.

### 4.3 Deduplication

Before rendering the Recent section, filter out any path already present in `pinned`:

```typescript
const recentFiltered = recent.filter(p => !pinned.includes(p));
```

Use `recentFiltered` everywhere in the Recent rendering block. The raw `recent` array (and the
localStorage history) is never modified by this filter.

### 4.4 Row Element: button → div

Current rows are `<button class="dir-suggestion">`. Because pin and remove actions require nested
interactive `<button>` elements, and nesting `<button>` inside `<button>` is invalid HTML, rows
change to `<div>` with an explicit click listener:

```html
<div class="dir-suggestion dir-suggestion--{category}" data-path="/abs/path">
  <span class="dir-suggestion-label">/abs/path</span>
  <button class="dir-suggestion-pin [is-pinned]" tabindex="-1" aria-label="…">…</button>
  <!-- Recent rows only: -->
  <button class="dir-suggestion-remove" tabindex="-1" aria-label="Remove from history">×</button>
</div>
```

`querySelectorAll('.dir-suggestion')` in the keyboard-nav and Enter-key handlers continues to work
because it matches `<div class="dir-suggestion">` elements unchanged. The Enter-key handler already
reads `item.dataset.path`, which is present on the div.

Selection click listener (same behavior as current button onclick):

```typescript
row.addEventListener('click', () => {
  this._inputEl.value = dir;
  this.closeDropdown();
});
```

### 4.5 Pinned Section Markup

Rendered first, before Recent and Nearby. Omitted entirely when `pinned.length === 0`.

```html
<div class="dir-suggestion-group dir-suggestion-group--pinned">Pinned</div>
<!-- one row per pinned path: -->
<div class="dir-suggestion dir-suggestion--pinned" data-path="…">
  <span class="dir-suggestion-label">…</span>
  <button class="dir-suggestion-pin is-pinned" tabindex="-1" aria-label="Unpin">★</button>
</div>
```

### 4.6 Recent Section Markup

Omitted entirely when `recentFiltered.length === 0`.

```html
<div class="dir-suggestion-group dir-suggestion-group--recent">Recent</div>
<div class="dir-suggestion dir-suggestion--recent" data-path="…">
  <span class="dir-suggestion-label">…</span>
  <button class="dir-suggestion-pin" tabindex="-1" aria-label="Pin">☆</button>
  <button class="dir-suggestion-remove" tabindex="-1" aria-label="Remove from history">×</button>
</div>
```

### 4.7 Nearby Section Markup — Normal State

Omitted when `nearby.length === 0` and `nearbyError` is falsy.

```html
<div class="dir-suggestion-group dir-suggestion-group--nearby">Nearby</div>
<div class="dir-suggestion dir-suggestion--nearby" data-path="…">
  <span class="dir-suggestion-label">…</span>
  <button class="dir-suggestion-pin" tabindex="-1" aria-label="Pin">☆</button>
</div>
```

### 4.8 Nearby Section Markup — Error State

Rendered when `nearbyError === true`. The group header still appears so the section is identifiable.

```html
<div class="dir-suggestion-group dir-suggestion-group--nearby">Nearby</div>
<div class="dir-suggestion-error">Could not load suggestions</div>
```

### 4.9 Dropdown Visibility Guard

Update the condition that decides whether to show the dropdown:

```typescript
// Before (Phase 2):
if (recent.length > 0 || nearby.length > 0)

// After (Phase 3):
if (pinned.length > 0 || recent.length > 0 || nearby.length > 0 || nearbyError)
```

---

## 5. Event Wiring

### 5.1 Pin Button Click Handler

`e.stopPropagation()` is called first, before any state mutation, to prevent the row's selection
listener from firing.

```typescript
pinBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const currentPins = this.readPins();
  const isPinned    = currentPins.includes(dir);
  const nextPins    = isPinned
    ? currentPins.filter(p => p !== dir)
    : [dir, ...currentPins];
  this.writePins(nextPins);
  this.renderDropdown(nextPins, this.readHistory(), this._lastNearby);
});
```

This handler is identical for Pinned, Recent, and Nearby rows. The `is-pinned` class on the button
and the `dir-suggestion--pinned` class on the row reflect the post-render state automatically
because `renderDropdown` rebuilds innerHTML from scratch.

### 5.2 Remove Button Click Handler (Recent rows only)

```typescript
removeBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  this.writeHistory(this.readHistory().filter(h => h !== dir));
  this.renderDropdown(this.readPins(), this.readHistory(), this._lastNearby);
});
```

`writeHistory` is already a private method (line 299). `_activeIndex` reset is guaranteed by
`renderDropdown`'s existing `this._activeIndex = -1` at line 123.

### 5.3 Keyboard Navigation — No Changes Required

The ArrowUp/ArrowDown/Enter logic at lines 68–96 is unchanged. `querySelectorAll('.dir-suggestion')`
correctly targets the new `<div>` rows and excludes group headers (`.dir-suggestion-group`), the
error div (`.dir-suggestion-error`), and the nested pin/remove buttons (different class names).

---

## 6. fetchNearby() Failure-Count Logic

Replace the current error handling in both the `if (!res.ok)` branch (line 198) and the `catch`
block (line 215) with:

```typescript
// shared helper — call from both branches:
this._nearbyFailCount++;
if (this._nearbyFailCount < NEARBY_FAIL_THRESHOLD) {
  this.closeDropdown();        // silent, preserves current behavior for first failure
} else {
  const pins   = this.readPins();
  const recent = this.readHistory();
  this.renderDropdown(pins, recent, [], true);  // show inline error
}
return;
```

On success, before calling `renderDropdown`:

```typescript
this._nearbyFailCount = 0;
this._lastNearby = nearby.slice(0, MAX_NEARBY);
```

`_nearbyFailCount` is never reset by `showRecent()`, `reset()`, or `closeDropdown()`. It resets
only on a successful response, accurately tracking consecutive network failures across
open/close cycles.

---

## 7. CSS Additions (public/style.css — "Root Dir Dropdown" section)

### 7.1 CSS Variables

Add to the Root Dir Dropdown section (or to `:root` if other sections need them):

```css
--dir-pin-accent:    #c8a84b;      /* amber  */
--dir-recent-accent: var(--accent); /* existing blue */
--dir-nearby-accent: #5abda8;      /* teal   */
```

### 7.2 Row Layout — block → flex

Change `.dir-suggestion` from `display: block` to `display: flex`. Move text-overflow rules to a
new `.dir-suggestion-label` rule:

```css
.dir-suggestion {
  display: flex;
  align-items: center;
  /* keep: width, background, border, color, cursor, padding, font-size, font-family */
  /* remove from here: white-space, overflow, text-overflow — moved to label */
}

.dir-suggestion-label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
```

### 7.3 Category Left-Border Accents

```css
.dir-suggestion--pinned { border-left: 3px solid var(--dir-pin-accent);    padding-left: 7px; }
.dir-suggestion--recent { border-left: 3px solid var(--dir-recent-accent); padding-left: 7px; }
.dir-suggestion--nearby { border-left: 3px solid var(--dir-nearby-accent); padding-left: 7px; }
```

`padding-left: 7px` compensates for the 3 px border so text stays horizontally aligned with group
headers (which have `padding: 6px 10px 2px`).

### 7.4 Group Header Colors

```css
.dir-suggestion-group--pinned { color: var(--dir-pin-accent);    }
.dir-suggestion-group--recent { color: var(--dir-recent-accent); }
.dir-suggestion-group--nearby { color: var(--dir-nearby-accent); }
```

### 7.5 Pin and Remove Action Buttons

```css
.dir-suggestion-pin,
.dir-suggestion-remove {
  background: transparent;
  border: none;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.1s;
  padding: 0 3px;
  color: var(--text-dim);
  font-size: 12px;
  line-height: 1;
  flex-shrink: 0;
}

.dir-suggestion:hover .dir-suggestion-pin,
.dir-suggestion:hover .dir-suggestion-remove,
.dir-suggestion.active .dir-suggestion-pin,
.dir-suggestion.active .dir-suggestion-remove {
  opacity: 0.7;
}

/* Pinned state: always visible, amber */
.dir-suggestion-pin.is-pinned {
  opacity: 1;
  color: var(--dir-pin-accent);
}
```

Revealing action buttons on `.dir-suggestion.active` (keyboard highlight) ensures keyboard users
can see the affordance on the focused row.

### 7.6 Error Message

```css
.dir-suggestion-error {
  padding: 6px 10px 8px;
  font-size: 11px;
  color: var(--text-dim);
  font-style: italic;
  pointer-events: none;
}
```

---

## 8. Error Handling Strategy

| Scenario | Current Behavior | Phase 3 Behavior |
|---|---|---|
| `fetchNearby` non-2xx (1st consecutive failure) | `closeDropdown()` silently | Increment `_nearbyFailCount` (→1); `closeDropdown()` — unchanged |
| `fetchNearby` non-2xx (2nd+ consecutive failure) | `closeDropdown()` silently | Increment `_nearbyFailCount` (→2+); `renderDropdown(…, true)` — inline error, dropdown stays open |
| `fetchNearby` network/parse exception (1st) | `closeDropdown()` silently | Same as non-2xx 1st failure |
| `fetchNearby` network/parse exception (2nd+) | `closeDropdown()` silently | Same as non-2xx 2nd+ failure |
| `fetchNearby` success after prior failures | No counter existed | `_nearbyFailCount = 0`; normal nearby render; error message gone |
| `readPins()` localStorage error | N/A | Returns `[]`; UI renders without crashing |
| `writePins()` localStorage error | N/A | Swallowed silently; same pattern as `writeHistory()` line 303 |
| `readHistory()` / `writeHistory()` localStorage error | Returns `[]` / swallows | Unchanged |
| Stale `fetchNearby` response (generation mismatch) | Discarded before render | Discarded before fail-count increment — generation guard fires first |
