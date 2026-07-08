# Task List: Cross-Root Search

**Feature ID:** cross-root-search | **Phase:** md-reader Phase 4

Full design in `specs/overnight-plan.md` Phase 4 section. Self-approved,
no separate FRD/TR — scope is small and precedent-following enough that
the plan doc's detail suffices.

---

## Phase 1 — Backend (server.js)

- [ ] **Task 1** — Add `GET /api/search-multi` endpoint.
  - File: `server.js`
  - Query params: `q` (same validation as existing `/api/search`: trim,
    require length >= 2, else return `{ query: q, results: [], truncated: false }`),
    `roots` (comma-separated absolute paths).
  - For each root in `roots`: validate with `fs.statSync` + `isDirectory()`
    (mirror the try/catch pattern in `/api/nearby-dirs`); skip silently on
    any failure (missing, not a directory, permission error) — do not fail
    the whole request for one bad root.
  - For each valid root: run the exact same `collectMdFiles` + substring
    match + snippet-extraction logic already in `/api/search`, but tag each
    result with `root: <that root's absolute path>`.
  - Merge all roots' results into one array. Cap the combined total at
    `MAX_SEARCH_RESULTS` (existing constant, 50) — not per-root.
  - `truncated: true` if the combined match count across all roots exceeds
    the capped result count, same semantics as the existing endpoint.
  - Response shape: `{ query, results: [{ path, root, snippet }], truncated }`.
  - Verify: `curl "http://localhost:4400/api/search-multi?q=test&roots=/home/artsmc/tools/md-reader,/home/artsmc/tools"`
    returns merged results tagged by root. Test with one bad root mixed in
    (nonexistent path) — must not 400, must return results from the valid
    root(s).
  - Size: small

---

## Phase 2 — Frontend (src/searchManager.ts)

- [ ] **Task 2** — Add multi-root toggle and grouped rendering to SearchManager.
  - File: `src/searchManager.ts`
  - Read current implementation first — this task extends existing search
    UI, does not replace it.
  - Add a toggle control (checkbox or two-state button) near the search
    input: "This project" (default, calls existing `/api/search`, zero
    behavior change) vs "Pinned + Recent" (calls new `/api/search-multi`
    with `roots` built from `JSON.parse(localStorage.getItem('md-reader-dir-pins'))`
    concatenated with `JSON.parse(localStorage.getItem('md-reader-dir-history'))`,
    deduplicated; both keys read-only here, silent-catch on parse failure
    → empty array, mirroring the pattern already established in
    `dirPicker.ts`).
  - When rendering multi-root results, group by `root` field with a small
    header per group showing the root's basename or full path (implementer's
    call on truncation for long paths — reuse ellipsis/truncation CSS
    already present for dropdown suggestion text if applicable).
  - Toggle state does not need to persist across reloads (keep scope small;
    defaults to "This project" every time the search UI opens).
  - Verify: toggle to "Pinned + Recent" with at least 2 roots in localStorage
    history, search for a term known to exist in files under both roots,
    confirm results appear grouped under two distinct root headers.
  - Dependency: Task 1.
  - Size: medium

---

## Phase 3 — Styling (public/style.css)

- [ ] **Task 3** — Add CSS for the root toggle and per-root result group headers.
  - File: `public/style.css`
  - Toggle control styling consistent with existing button/control chrome
    already in the file (match, don't reinvent).
  - Group header styling can closely mirror `.dir-suggestion-group` (font
    size, uppercase, letter-spacing, dim color) — this is the third feature
    now needing a "small label above a list of items" pattern; matching it
    keeps the UI visually coherent rather than introducing a fourth variant.
  - Dependency: Task 2 (need real markup to style against).
  - Size: small

---

## Notes

- No new npm dependencies.
- No changes to `/api/search` (existing single-root endpoint stays exactly
  as-is — this is additive, not a replacement).
- Gate before moving to Phase 5: `npm run lint`, `npx tsc --noEmit --strict`,
  `npm run build` all clean, plus `agent-browser` interactive test of both
  toggle states.
