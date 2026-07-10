# TanStack Store Migration: Gherkin Specification

**Feature:** `tanstack-store-migration`
**Date:** 2026-07-10
**References:** FRD.md §4, FRS.md §3–§6

---

## Feature: Persistent state survives page reloads

```gherkin
Background:
  Given the md-reader app has been migrated to TanStack Store
  And src/state.ts has been deleted
  And src/store.ts and src/storePersistence.ts exist

Scenario: Persisted fields are written to localStorage on state change
  Given the app is loaded and no file is open
  When the user opens a file at path "docs/intro.md"
  Then localStorage key "md-reader-state" exists
  And the parsed JSON value contains "currentPath" equal to "docs/intro.md"
  And the parsed JSON value contains "openTabs" as an array including "docs/intro.md"

Scenario: Persisted state is restored after reload
  Given the user has opened "docs/intro.md" with viewMode "raw"
  And the user has expanded the sidebar folder "docs"
  When the user reloads the page
  Then the active file is "docs/intro.md"
  And the view mode is "raw"
  And the sidebar folder "docs" is expanded

Scenario: Transient fields are never persisted
  Given the user has entered edit mode on the current file
  When localStorage key "md-reader-state" is read and parsed
  Then the parsed JSON does not contain "isEditing"
  And the parsed JSON does not contain "dirtyPaths"
  And the parsed JSON does not contain "currentRaw"

Scenario: Corrupt localStorage falls back to defaults gracefully
  Given localStorage key "md-reader-state" contains the string "{invalid json}"
  When the app loads
  Then the app renders without throwing a JavaScript error
  And the state uses default values (currentPath null, viewMode "rendered", no open tabs)
```

---

## Feature: Set-typed fields round-trip correctly through localStorage

```gherkin
Background:
  Given the app is loaded fresh with the TanStack Store migration applied

Scenario: expandedPaths is serialized as an array and rehydrated as a Set
  Given the user expands the sidebar folder at path "applications/low-code"
  When localStorage key "md-reader-state" is read and parsed
  Then the "expandedPaths" field is a JSON array containing "applications/low-code"
  When the page is reloaded
  Then the in-memory store's expandedPaths field is a Set instance
  And the Set contains "applications/low-code"

Scenario: hiddenFolders is serialized as an array and rehydrated as a Set
  Given the user hides the folder "drafts" via the folder filter panel
  When localStorage key "md-reader-state" is read and parsed
  Then the "hiddenFolders" field is a JSON array containing "drafts"
  When the page is reloaded
  Then the in-memory store's hiddenFolders field is a Set instance
  And the Set contains "drafts"

Scenario: dirtyPaths Set mutation does not persist
  Given the user opens "docs/guide.md" for editing
  And the user makes a change that marks the file dirty
  When localStorage key "md-reader-state" is read and parsed
  Then the parsed JSON does not contain a "dirtyPaths" key

Scenario: expandedPaths Set grows correctly via immutable store update
  Given the sidebar folder "docs" is not expanded
  When the user expands the folder "docs"
  And the user also expands the folder "specs"
  Then the in-memory store's expandedPaths Set contains both "docs" and "specs"
  And localStorage reflects both paths in the "expandedPaths" array
```

---

## Feature: Reactive updates fire correctly for concrete UI scenarios

```gherkin
Background:
  Given the app is loaded with the TanStack Store migration applied
  And the file "docs/api.md" is open in the current tab

Scenario: viewMode state change updates the view toggle UI without full re-render
  Given the current viewMode is "rendered"
  And the rendered content is visible in #content
  When the user clicks the "Raw" view toggle button
  Then appStore.state.viewMode equals "raw"
  And the #mode-raw button has the "active" CSS class
  And the #mode-rendered button does not have the "active" CSS class
  And the raw markdown text of "docs/api.md" is displayed in #content
  And the viewMode value in localStorage is "raw"

Scenario: currentPath change causes tab bar to reflect the active tab
  Given tabs are open for "docs/api.md" and "docs/guide.md"
  And "docs/api.md" is the active tab
  When the user clicks the tab for "docs/guide.md"
  Then appStore.state.currentPath equals "docs/guide.md"
  And the tab button for "docs/guide.md" has the "active" CSS class
  And the tab button for "docs/api.md" does not have the "active" CSS class

Scenario: dirtyPaths change shows unsaved indicator on the active tab
  Given "docs/api.md" is open and not dirty
  When the user enters edit mode and makes a change
  Then appStore.state.dirtyPaths contains "docs/api.md"
  And the tab button for "docs/api.md" shows an unsaved indicator (e.g., a dot or asterisk)

Scenario: rootDir change clears tab state and triggers a tree reload
  Given tabs are open for "docs/api.md" and "docs/guide.md"
  When the user switches the root directory to a new path
  Then appStore.state.rootDir is updated to the new path
  And appStore.state.openTabs is emptied
  And appStore.state.currentPath is null
  And the sidebar tree reloads from the new root
```

---

## Feature: Module graph remains strictly acyclic after migration

```gherkin
Background:
  Given the TanStack Store migration is complete

Scenario: Build toolchain confirms no circular imports
  When the developer runs "npm run type-check"
  Then the command exits with code 0
  And no TypeScript error contains the phrase "circular"

Scenario: No remaining imports of the deleted state.ts module
  When the developer runs: grep -r "from './state'" src/
  Then the command produces no output (no matches found)
  And src/state.ts does not exist on disk

Scenario: store.ts is a leaf module with no src/ imports
  Given src/store.ts exists
  When its import statements are inspected
  Then it imports only from "@tanstack/store" and TypeScript built-ins
  And it does not import from any other file in src/

Scenario: storePersistence.ts imports only from store.ts within src/
  Given src/storePersistence.ts exists
  When its import statements are inspected
  Then within src/, it imports only from "./store"
  And it does not import from app.ts or any manager module

Scenario: app.ts remains the sole top-level leaf importer
  When the module import graph is traced
  Then no module other than app.ts imports from app.ts
  And npm run type-check exits with code 0
```

---

## Feature: sidebarLayout placeholder field is present in persisted state

```gherkin
Background:
  Given the TanStack Store migration is complete
  And no sidebar-layout-preferences feature has been implemented yet

Scenario: sidebarLayout field appears in localStorage with null value
  Given the app is loaded fresh (no prior localStorage entry)
  When localStorage key "md-reader-state" is read and parsed
  Then the parsed JSON contains the key "sidebarLayout"
  And its value is null

Scenario: sidebarLayout null value survives reload
  Given localStorage key "md-reader-state" contains sidebarLayout: null
  When the page is reloaded
  Then appStore.state.sidebarLayout is null
  And no JavaScript error is thrown
```
