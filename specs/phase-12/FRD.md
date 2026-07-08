# FRD — Activity Log (SQLite) + Chat Panel Onboarding / History (md-reader Phase 12)

## Feature ID: activity-log-chat-history | Date: 2026-07-08

---

## 1. Overview

The Ask-Your-Docs chat panel (Phase 9) opens to a mostly-blank slide-in with a header
and input row but no explanation of what it does and no quick way to get started.
Separately, every question asked in the panel is lost on root switch or page reload —
`reset()` in `chatManager.ts` wipes the DOM and there is no way to look back at a
question asked an hour ago or compare answers across two sessions.

This phase addresses both gaps:

1. **Onboarding empty state.** When the chat panel has no conversation in progress it
   shows a one-line explainer and four sample prompts that auto-submit on click, removing
   the friction of a blank text field for first-time and returning users alike.

2. **Persistent activity log.** A `better-sqlite3` database (`data/activity.sqlite3`)
   records five event types as they happen — `ask`, `search`, `quick_open`, `file_view`,
   `root_switch` — in a single generic `events` table. The log is owned by the core
   app's `server.js`, not the `ai-service` subprocess, and survives process restarts.

3. **History tab.** A Chat / History toggle added to the chat panel header lets users
   browse past single-turn Q&A results for the current root, restore any past answer
   into the Chat view, and clear the history for that root.

**Scope note — this is NOT multi-turn conversational memory.** Phase 9 explicitly scoped
out "Conversation history / multi-turn memory — single-turn Q&A" and that boundary
remains fully in effect. The LLM still receives exactly one question at a time with no
prior chat context fed into the prompt; the retrieval/generation flow in `ai-service` is
completely unchanged. What this phase adds is *passive persistence of single-turn
results* — the History tab lets users read back answers that were already generated, not
replay or continue a conversation. This feature does not silently contradict Phase 9's
design decision; it extends the UI layer only.

**Log-now, UI-later.** All five event types begin accumulating from the day this phase
ships. Only `ask` events get a browsing UI this phase (the History tab). The other four
event types (`search`, `quick_open`, `file_view`, `root_switch`) will power future
features (e.g. a "most-viewed files" report, cross-session search history) without
requiring a schema change. Their absence of UI this phase is intentional, not an
oversight — it is explicitly in scope as a deferred-UI item.

---

## 2. User Stories

**US-1 — Onboarding empty state**
As a user who opens the Ask-Your-Docs panel for the first time (or after a root switch
clears it), I want to see a brief explanation of the feature and a few example questions
I can click, so I understand what the panel does without reading any documentation.

Acceptance: The panel shows a one-line explainer and four `.chat-sample-prompt` buttons.
Clicking any of them immediately submits that question (no "populate and wait for Enter"
intermediate step).

**US-2 — Sample prompt auto-submit**
As a user clicking a sample prompt, I want the question submitted immediately on click,
so I can explore the feature with zero typing friction.

Acceptance: `void this.submit(promptText)` is called directly from the click handler;
the loading state appears without the user pressing Enter or editing the input.

**US-3 — History tab: browse past Q&As**
As a user who asked several questions in a previous session, I want to open the History
tab and see a list of those questions (most recent first) with timestamps and question
previews, so I can quickly locate and re-read an answer without asking again.

Acceptance: History tab fetches `GET /api/ask-history?root=<current>&limit=50`, renders
each entry as a clickable row. Clicking a row switches to the Chat tab and renders the
stored question and answer via existing `appendMessage`/`renderAnswer` — no network
call, no generation-counter increment.

**US-4 — Restore a past answer into Chat view**
As a user browsing History, I want to click a past entry and have it displayed in the
Chat view exactly as it appeared when first answered (question bubble, answer bubble,
source paths), so I can read it in full without scrolling a long history list.

Acceptance: The restored view is rendered via the existing `appendMessage`/`renderAnswer`
path. No new question is sent to the backend.

**US-5 — Clear history for current root**
As a user who wants a clean slate for the current project, I want a "Clear history"
button that removes all ask events for this root and leaves other roots' history and all
non-ask event types untouched.

Acceptance: `DELETE /api/ask-history?root=<current>` is called; the History tab
re-renders as empty immediately. Other roots' history is unaffected. The four other event
types for this root continue to accumulate normally after the clear.

**US-6 — Activity accumulates silently for all five event types**
As a developer building future dashboard features, I want `ask`, `search`, `quick_open`,
`file_view`, and `root_switch` events recorded from day one, so the data is already
there when a UI is built for them without requiring a schema change.

Acceptance: All five event types are logged by the time this phase ships. No user-facing
UI surfaces the non-ask types this phase; they are write-only from the user's perspective.

---

## 3. Acceptance Criteria

| # | Criterion |
|---|---|
| AC-1 | Chat panel opened on a root with no prior asks renders the empty state (explainer + 4 sample prompts), not a blank panel |
| AC-2 | Clicking a sample prompt calls `submit()` immediately; loading state appears without the user pressing Enter |
| AC-3 | After a successful `POST /api/ask`, switching to the History tab shows the new entry at the top of the list |
| AC-4 | History survives page reload — data is SQLite-backed, not DOM-only |
| AC-5 | "Clear history" removes all `ask` events for the current root only; other event types and other roots are unaffected |
| AC-6 | History tab is scoped to the current root; switching roots triggers a fresh `GET /api/ask-history` for the new root |
| AC-7 | `logEvent()` never throws; a disk-full or corrupt-db condition never converts a successful `/api/ask`, `/api/search`, `/api/file`, or `/api/root` response into a 500 |
| AC-8 | `quick_open`, `file_view`, `search`, and `root_switch` events are logged but have no browsing UI this phase |
| AC-9 | `data/` directory is gitignored; `data/activity.sqlite3` is never committed |
| AC-10 | `npm run lint`, `npm run type-check`, `npm run build` all clean |
| AC-11 | Restoring a past History entry into Chat view renders correctly without firing a new `/api/ask` network request |
| AC-12 | History list is capped at 50 entries server-side; no pagination UI is required |

---

## 4. Edge Cases

| Scenario | Expected Behavior |
|---|---|
| First launch — `data/` does not exist | `activityDb.js` creates it via `fs.mkdirSync(DATA_DIR, { recursive: true })` before opening the DB |
| SQLite write fails (disk full, bad permissions) | `logEvent()` catches + `console.error`; the originating request still responds 200 normally |
| History tab activated when no questions have been asked for this root | Empty state: "No questions asked yet in this project." — distinct copy from the Chat empty state |
| Root switch while History tab is open | `chatHistory.onActivate()` is called again for the new root; previous root's entries are replaced |
| More than 50 ask events for a root | Server clamps `limit` to `Math.min(limit, 200)`, but UI requests `limit=50`; the 50 most recent are shown; no "load more" |
| "Clear history" fires while a new question is in-flight | The in-flight result is logged after the clear; it appears as the only entry on the next History tab open |
| `POST /api/activity` with an unsupported `type` value | 400 — strict `type !== 'quick_open'` allowlist; only `quick_open` is accepted this phase |
| `POST /api/activity` with `data.path` ≥ 2 000 chars | 400 — length cap enforced before `logEvent()` is called |
| `data/activity.sqlite3` manually deleted at runtime | better-sqlite3 WAL mode; next `logEvent()` call re-creates the file |
| `DELETE /api/ask-history` sent without `root` param | 400 — no unscoped wipe permitted |
| Rapid Ctrl+P usage firing many `POST /api/activity` calls | Fire-and-forget from `app.ts`; failures silently swallowed; no user-visible errors |

---

## 5. Out of Scope (Phase 12 Boundary)

- Browsing UI for `search`, `quick_open`, `file_view`, `root_switch` events — logging starts now, dashboard is future scope
- Pagination or "load more" in the History tab — list is capped at 50 entries
- Cross-root history browsing — History tab is scoped to the active root
- **Conversational memory or multi-turn context** — the LLM still receives one question at a time with no prior chat context; Phase 9's "Conversation history / multi-turn memory — single-turn Q&A" out-of-scope item remains fully in effect for the generation flow; this phase adds only passive result persistence, not AI memory
- History search or filter within the History tab
- History export (JSON, CSV, etc.)
- Any analytics dashboard or aggregate query UI
- Schema migrations — the `events` table is designed to accommodate all future event types without alteration

---

## 6. Success Metrics

- Zero user-visible errors attributable to `logEvent()` failures across any endpoint
- Chat panel opened cold presents the onboarding empty state, not a blank panel
- All five event types accumulating from the day the phase ships, verifiable by querying `data/activity.sqlite3` directly
- History tab renders correctly and survives page reload
- `npm run lint` + `npm run type-check` + `npm run build` all clean
- `chatManager.ts` remains manageable after the split: new history-panel logic lives in `chatHistory.ts` (target ~90–110 lines), keeping `chatManager.ts` from unbounded growth past its current 230 lines
