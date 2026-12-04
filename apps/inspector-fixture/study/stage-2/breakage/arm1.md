# Arm 1: plain goals, breakage

## Replay only

`AYME_E2E_CACHE=read-only pnpm study:run arm1 --strict-cache --workers 1 --retries 0`: 9 passed, 32 failed, 2 skipped, 617 s. Of the 59 goal steps that ran, 24 replayed; each failed test stopped at its first step whose recording no longer replays (`REPLAY_STALE`). The other 3 steps reached the model: they are the moved `snapshot` test's, which has no recording on the published page, and e2e hands a step with no recording to the model even with `--strict-cache`. That test passed.

- The panel opens on the Page lens, 21 tests: the recorded target is `button "Tools" in "Model"`, the Lens group's Tools button found inside the Model lens the stage one panel opened on, and it is gone (`target-not-found`). The step is "open the {tool} tool in the Tools lens" in:
  - `inspector` › a host member named like one of the panel's controls stays one match, and its tool runs; › on a React host with aggressive global CSS › the panel works beside the host's own React
  - `mounting` › mounted after the runtime started › records a run on a Page Object built before it and shows its click cue in demo mode; › with the inspector option on, without demo › adds no click cue to an agent's call or a run, and records the run
  - `refPicking` › a ref picked by clicking the page is the element the tool acts on
  - `runs` › a Page Object Tool run from the panel shows in Runs as the Inspector's, with its Interactions; a Custom Tool runs from the panel and shows in Runs; a collection action runs on the item and choice picked with the mouse; goal runs from the panel and shows in Runs with the Runs its steps executed and its Handover result; Clear empties Runs, and the run after it is the only one shown; press_key presses the key the page receives; the fill_form editor fills only the fields still changed after an undo; generate_locator offers the locator of each target in each group; › connected to an agent › a tool that fails on the page shows its error; › with WebMCP publication off › a Page Object tool runs from the panel
  - `toolsLens` › connected to an agent › reading What the model sees leaves the agent's view of the page alone; a Page Object tool's page shows its model's definition as snapshot returns it; a tool that can't run now shows dimmed with its reason, and Run gives the refusal

  and is "show the {lens} lens" (Tools) in `toolsLens` › the Tools lens lists every live tool of the page; › connected to an agent › each tool's page shows the description, schema and destructive mark an agent gets; › with the inspector option on › the page's own Peek lists under Peek tools, and its tool page reads it.

- The Structure lens is gone, 6 tests: "show the {lens} lens" (Structure), recorded as `tap button "Structure" in "Model"`, in `detailRuns` › a structure node's Browser tool runs on that node, and Runs shows the run as yours; a checked checkbox reads as checked in its node's What the model sees, as in the page state snapshot gives; `inspector` › the Structure view follows typing and text changes on the page; › connected to an agent › the Inspector's looks at the page leave the agent's view of it alone; `structure` › hovering a structure node highlights it on the page, and selecting it keeps it highlighted; a text field's node offers fill, and a button's does not.
- The Model lens's "On this page" tree is gone, 2 tests: the recorded target is a tree item in `"On this page · 3"`, in `modelLens` › hovering a Page Object highlights it dashed on the page, and selecting it highlights it solid ("hover the row labelled …, under On this page in the Model lens"); clicking a member selects it: the page highlights it solid and the panel shows it ("select {object} under On this page in the Model lens").
- The search box was renamed, 2 tests: its recordings name `searchbox "Search page objects, actions, members a…"`, now "Search objects, actions". `inspector` › the app's DOM gains no attribute while an element is highlighted ("search the navigator for {query}", `target-not-found`); › the header's menus and switches work by mouse inside the closed shadow root ("open the panel from the ayme logo with the mouse", end-mismatch: the recorded end state holds that search box and `button "Model"`).
- The legend is gone, 1 test: `runs` › a non-POM target keeps its accessible name after clicking removes it and after reload ("show all runs in Runs", end-mismatch: missing `node "10 refs"`).

## Model allowed

`pnpm study:run arm1 --workers 1 --retries 0`, recording into a scratch copy: 39 passed, 2 failed, 2 skipped. 129 goal steps: 85 replayed, 44 reached the model (44 model calls, 2,687,813 tokens, $1.87), 1,008 s. Of the 44: 31 had a recorded target that is gone (`target-not-found`: the 18 "open the {tool} tool in the Tools lens" and 9 "show the {lens} lens" above, the 2 "On this page" steps, "search the navigator for {query}" and "select the search result {result}"); 10 were stale end states: 8 hold the legend's refs count ("run it with the text {text}" in 6 tests, "show all runs in Runs", "run it with the goal {goal} and at most {maxSteps} steps"), "open the panel from the ayme logo with the mouse" holds the old search box, and "select its {member} member" holds `treeitem "TodoPage"` of the gone "On this page" tree; 3 were the moved `snapshot` test's, with no recording.

The 2 that fail:

- `inspector` › the app's DOM gains no attribute while an element is highlighted, in a goal: "select the search result {result}" fails. The agent typed "Add item" into search in the Page Objects view, got "Nothing matches.", and gave up without trying the Page Structure view, where search lists refs.
- `modelLens` › hovering a Page Object highlights it dashed on the page, and selecting it highlights it solid, in the test's own check: `expected "solid" to be "dashed"`. With no "On this page" tree in the navigator, the agent selected TodoItem in the Model lens and hovered the "TodoPage.items[1]" row of its detail's "On this page" list; selecting TodoItem already highlights its instances solid.

## Goals that name what stage two removed

What the agent did, in the model-allowed run:

- "show the {lens} lens" with Structure, 6 steps: each time the agent flipped the Page lens's view switch to Page Structure ("It now reads "View: Page Structure. Switch to Page Objects.""), and the steps after it, such as "select the node tagged {tag} in the Structure lens", replayed their recordings against the "Page structure" tree. All 6 tests pass.
- "select {object} under On this page in the Model lens": the agent switched to the Model lens and tapped TodoPage; the test passes.
- "hover the row labelled …, under On this page in the Model lens": the agent reached an "On this page" list through TodoItem's detail, as above; the test fails in its own check.

## Did it heal itself?

Read-only with `--strict-cache` against that scratch copy: 39 passed, the same 2 failed, 236 s; 126 of 130 steps replayed, and 3 reached the model (330,976 tokens, $0.18), all in the 2 failing tests, whose recordings e2e did not save because the test failed after them. One of them behaved differently from the model-allowed run: for "select the search result {result}" the agent this time switched to Page Structure and selected `e8 button "Add item"`, and the test then failed on its next search, whose recording still names the old search box. The modelLens test failed in its check as before. So the 39 passing tests replay without the model again.
