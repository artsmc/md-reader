# GS — Tree-Search Retrieval for Ask-Your-Docs (md-reader Phase 13)

## Feature ID: tree-search-retrieval | Date: 2026-07-08

---

## Feature: Heading Tree Building

Background:
  Given the ai-service process is running on 127.0.0.1:4401
  And the `tree.ts` module is loaded

Scenario: Build tree for a small root
  Given a root directory containing 3 markdown files with h1 and h2 headings
  When `buildTree(root)` is called
  Then it returns a `FileEntry[]` with exactly 3 entries
  And each entry has a `path` value that is relative to the root
  And each entry's `headings` array contains the correct top-level HeadingNodes
  And children of h1 nodes include the h2 nodes that follow them in the file

Scenario: Build tree for an empty root
  Given a root directory containing no markdown files
  When `buildTree(root)` is called
  Then it returns an empty array `[]`

Scenario: Build tree ignores SKIP_DIRS
  Given a root containing a `node_modules/` subdirectory with `.md` files
  And a `dist/` subdirectory with `.md` files
  When `buildTree(root)` is called
  Then no `FileEntry` paths begin with `node_modules/` or `dist/`

Scenario: Build tree handles an unreadable file without crashing
  Given a root containing a file whose permissions deny read access
  When `buildTree(root)` is called
  Then the FileEntry for that file has an empty `headings` array
  And all other FileEntries are populated normally
  And no exception is thrown

Scenario: parseHeadings handles a file with no headings
  Given a markdown file containing only paragraph text and no `#` headings
  When `parseHeadings(content)` is called
  Then it returns an empty array `[]`

Scenario: parseHeadings nests headings correctly
  Given markdown content:
    """
    # Title
    ## Section A
    ### Subsection A1
    ## Section B
    """
  When `parseHeadings(content)` is called
  Then the result has one root node with text "Title" and level 1
  And that node has two children: "Section A" (level 2) and "Section B" (level 2)
  And "Section A" has one child: "Subsection A1" (level 3)

Scenario: parseHeadings handles skipped heading levels
  Given markdown content:
    """
    # Title
    ### Deep Section
    """
  When `parseHeadings(content)` is called
  Then the result has one root node "Title" (level 1)
  And "Deep Section" (level 3) is a direct child of "Title"

Scenario: renderTreeAsText caps at MAX_OUTLINE_DEPTH
  Given a FileEntry tree containing h1, h2, and h3 headings
  When `renderTreeAsText(entries)` is called with the default `maxLevel` of 2
  Then the output contains h1 headings indented once
  And the output contains h2 headings indented twice
  And the output does NOT contain any h3 heading text

Scenario: renderTreeAsText output format
  Given a single FileEntry with path "docs/intro.md" and one h1 "Overview" containing one h2 "Background"
  When `renderTreeAsText([entry])` is called
  Then the output is exactly:
    """
    docs/intro.md
      # Overview
        ## Background
    """

---

## Feature: Root-Switching Tree Cache

Background:
  Given the ai-service is running
  And `cachedRoot` is initially null

Scenario: First request builds the tree
  Given no tree has been built yet
  When a `POST /ask` request arrives with `root = "/home/artsmc/applications"`
  Then `ensureTree("/home/artsmc/applications")` calls `buildTree` once
  And `cachedRoot` is set to "/home/artsmc/applications"
  And the response is returned with HTTP 200

Scenario: Second request for the same root uses the cache
  Given `cachedRoot` is "/home/artsmc/applications"
  When a second `POST /ask` arrives with the same root
  Then `ensureTree` returns immediately without calling `buildTree` again
  And the cached tree is used for the prompt

Scenario: Root switch invalidates the cache
  Given `cachedRoot` is "/home/artsmc/applications"
  When a `POST /ask` request arrives with `root = "/home/artsmc/tools"`
  Then `ensureTree` calls `buildTree("/home/artsmc/tools")`
  And `cachedRoot` is updated to "/home/artsmc/tools"
  And the new tree is used for the prompt

Scenario: No "Indexing..." state shown for tree build
  Given a user switches the active root in the md-reader browser
  When the user submits a question immediately after the root switch
  Then the frontend does NOT display an "Indexing…" spinner
  And the question response arrives normally (tree build is synchronous)

---

## Feature: Agentic Question Answering

Background:
  Given the ai-service is running
  And the corpus root contains markdown files with headings

Scenario: Agent answers a question by reading relevant files
  Given a corpus with a file "specs/phase-9/FRD.md" whose h1 is "FRD — Ask-Your-Docs"
  And the user asks "What is the success metric for Phase 9?"
  When `POST /ask` is called with that question
  Then the agent receives a prompt containing the corpus outline
  And the agent calls `readDocFile` with path "specs/phase-9/FRD.md"
  And the agent returns an answer citing "specs/phase-9/FRD.md"
  And the HTTP 200 response contains `sources: ["specs/phase-9/FRD.md"]`

Scenario: Answer for a 1,611-file corpus returns without crashing
  Given a corpus root containing 1,611 markdown files
  When `POST /ask` is called with any question
  Then the ai-service process does NOT crash
  And an HTTP 200 or non-500 response is returned

Scenario: Sources list contains only files the agent actually read
  Given the agent calls `readDocFile` on "file-a.md" and "file-b.md"
  And the corpus outline contains many other files
  When the `POST /ask` response is returned
  Then `sources` contains exactly ["file-a.md", "file-b.md"] (deduplicated)
  And `sources` does NOT contain files that were only in the outline, not read

Scenario: Empty corpus returns a graceful message without an LLM call
  Given a root directory containing no markdown files
  When `POST /ask` is called
  Then the response is HTTP 200
  And `answer` is "No markdown files found in this root."
  And `sources` is `[]`
  And no `agent.generate()` call is made

Scenario: Question with no matching files returns a graceful answer
  Given a corpus whose files cover only "deployment" topics
  And the user asks "What is the quadratic formula?"
  When `POST /ask` is called
  Then the agent reads files it thinks might be relevant
  And the answer states that the information was not found in the documentation
  And the response is HTTP 200 (not an error code)

Scenario Outline: Model tier routes to correct LiteLLM alias
  Given a `POST /ask` request with `model = "<tier>"`
  When `createDocsAgent("<tier>", ...)` is called
  Then `inferenceModel("<alias>")` is called with model alias "<alias>"

  Examples:
    | tier  | alias              |
    | cheap | claude-3-haiku     |
    | smart | claude-4.5-sonnet  |

---

## Feature: Tool-Call Budget Enforcement

Background:
  Given `MAX_READ_CALLS` is set to 8

Scenario: Agent reads exactly 8 files and stays within budget
  Given a question that the agent answers by reading 8 files
  When all 8 `readDocFile` calls are made
  Then each call returns real file content
  And `onFileRead` is called 8 times
  And the response includes all 8 paths in `sources`

Scenario: 9th readDocFile call returns budget-exceeded message
  Given the agent has already made 8 successful `readDocFile` calls
  When the agent makes a 9th `readDocFile` call
  Then `readCount` equals `MAX_READ_CALLS`
  And the tool returns `{ content: "(budget exceeded — 8 files already read..." }`
  And `onFileRead` is NOT called for the 9th invocation
  And `readCount` remains at 8 (budget counter does not increment)

Scenario: Budget is per-question, not shared across requests
  Given a first request that exhausts all 8 reads
  When a second `POST /ask` request arrives for the same root
  Then a new `createDocsAgent()` call creates a fresh closure with `readCount = 0`
  And the second question can read up to 8 files again

Scenario: Budget-exceeded answer includes a user-facing note
  Given the agent hit the read budget mid-question
  When the agent synthesizes a final answer
  Then the answer text notes that the search scope was too broad
  Or the answer provides a partial result with the caveat that not all relevant files were read

---

## Feature: Error Observability

Background:
  Given the ai-service process is running

Scenario: LiteLLM unreachable during generation returns HTTP 502
  Given the LiteLLM sandbox is not reachable
  When `POST /ask` is called
  Then `agent.generate()` throws an error
  And `console.error('[ai-service] agent.generate failed:', err)` is logged to stderr
  And the response is HTTP 502 `{ "error": "llm_unavailable" }`

Scenario: Unexpected error in handleAsk returns HTTP 500
  Given an unexpected runtime error occurs inside `handleAsk`
  When the outer catch block is reached
  Then `console.error('[ai-service] unexpected handleAsk error:', err)` is logged
  And the response is HTTP 500 `{ "error": "internal_error" }`

Scenario: uncaughtException logs before process exit
  Given a synthetic `process.emit('uncaughtException', new Error('test'))` is triggered
  When the `uncaughtException` handler fires
  Then `'[ai-service] uncaughtException — process will exit:'` is written to stderr with the error
  And `process.exit(1)` is called

Scenario: unhandledRejection logs but does not exit
  Given a synthetic unhandled promise rejection is triggered
  When the `unhandledRejection` handler fires
  Then `'[ai-service] unhandledRejection (continuing):'` is written to stderr
  And the process does NOT exit
  And subsequent `POST /ask` requests are still handled

Scenario: ai-service process not running returns service_unavailable to browser
  Given ai-service is not running (ECONNREFUSED on port 4401)
  When a user submits a question in the chat panel
  Then `server.js` proxy returns HTTP 503 `{ "error": "service_unavailable" }`
  And the chat panel displays "AI service unavailable"

---

## Feature: Phase 9 Contract Compatibility

Background:
  Given Phase 12's activity-logging gate is active in `server.js`

Scenario: Successful answer triggers Phase 12 activity log entry
  Given ai-service returns HTTP 200 `{ answer: "...", sources: ["a.md"] }`
  When `server.js`'s `POST /api/ask` proxy relays the response
  Then `activityDb.logEvent('ask', root, { answer, sources, question })` is called
  And the response forwarded to the browser is the same unmodified `{ answer, sources }`

Scenario: Error response does NOT trigger activity log entry
  Given ai-service returns HTTP 502 `{ error: "llm_unavailable" }`
  When `server.js`'s proxy relays the response
  Then `activityDb.logEvent` is NOT called
  And the browser receives HTTP 502 `{ error: "llm_unavailable" }`

Scenario: Frontend generation counter discards stale response
  Given the user submits question A (generation = 1)
  And the user switches roots before question A completes (generation = 2)
  When question A's response arrives
  Then the generation counter check `gen !== this._generation` is true
  And the response is silently discarded (not rendered)
