# Arm 2: Page Objects, breakage

`pnpm study:run arm2 --workers 1 --retries 0`: 40 passed, 8 failed, 4 skipped (the dogfood tests), 368 s.

The suite's own Page Objects (`tests/e2e/pom/Inspector.ts`) still drive the stage one panel: a Structure lens, a panel that opens on the Model lens, and refs in search.

## The Structure lens is gone, 6 tests

Each times out after 30 s clicking the Lens group's `button "Structure"` (`tests/e2e/tab.ts:79`), which stage two replaced with the Page lens and its Page Structure view:

- `detailRuns` › a structure node's Browser tool runs on that node, and Runs shows the run as yours
- `detailRuns` › a checked checkbox reads as checked in its node's What the model sees, as in the page state snapshot gives
- `inspector` › the Structure view follows typing and text changes on the page
- `inspector` › connected to an agent › the Inspector's looks at the page leave the agent's view of it alone
- `structure` › hovering a structure node highlights it on the page, and selecting it keeps it highlighted
- `structure` › a text field's node offers fill, and a button's does not

## Search no longer lists refs in the Page Objects view, 1 test

- `inspector` › the app's DOM gains no attribute while an element is highlighted: times out clicking the search result `button "Add item"` after searching "Add item". The Page lens searches refs only while its tree shows Page Structure (`pageLens.tsx`: `searchEntries: showsStructure ? refEntries(rows) : objects.searchEntries`), and the panel opens on Page Objects.

## The panel opens on the Page lens, not the Model lens, 1 test

- `modelLens` › the model list shows every Page Object Model snapshot describes, including those not on the page: `ModelLens.modelNames()` reads `[]` (`tests/modelLens.e2e.ts:44`). The test reads the Model lens's list without opening the lens, and stage two's panel opens on the Page lens (`viewState.ts`: the default lens was `"model"`, now `"page"`).
