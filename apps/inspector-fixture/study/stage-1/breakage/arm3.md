# Arm 3: goals with Page Object Tools, breakage

## Replay only

`AYME_E2E_CACHE=read-only pnpm study:run arm3 --strict-cache --workers 1 --retries 0`: 17 passed, 25 failed, 2 skipped. The same 25 tests as arm 1 fail at the same steps, with the same causes. Of the 70 goal steps that ran, 45 replayed; each failed test stopped at its first step whose recording no longer replays (`REPLAY_STALE`, end-mismatch: every recorded action ran, but the recorded end state did not show).

- The Tools lens's group headings, 23 tests: the step's recorded end state holds `heading "Page object tools · 3"` (`· 4` on `/session.html`) and `node "Destructive"`, which stage one no longer shows. The step is "open the {tool} tool in the Tools lens" in:
  - `inspector` › a host member named like one of the panel's controls stays one match, and its tool runs; › on a React host with aggressive global CSS › the panel works beside the host's own React
  - `mounting` › mounted after the runtime started › records a run on a Page Object built before it and shows its click cue in demo mode; › with the inspector option on, without demo › adds no click cue to an agent's call or a run, and records the run
  - `refPicking` › a ref picked by clicking the page is the element the tool acts on
  - `runs` › a Page Object Tool run from the panel shows in Runs as the Inspector's, with its Interactions; a Custom Tool runs from the panel and shows in Runs; a collection action runs on the item and choice picked with the mouse; goal runs from the panel and shows in Runs with the Runs its steps executed and its Handover result; Clear empties Runs, and the run after it is the only one shown; press_key presses the key the page receives; the fill_form editor fills only the fields still changed after an undo; generate_locator offers the locator of each target in each group; › connected to an agent › a tool that fails on the page shows its error; › with WebMCP publication off › a Page Object tool runs from the panel; › a Custom Tool runs from the panel; › snapshot runs from the panel and shows its result
  - `toolsLens` › connected to an agent › reading What the model sees leaves the agent's view of the page alone; a Page Object tool's page shows its model's definition as snapshot returns it; a tool that can't run now shows dimmed with its reason, and Run gives the refusal

  and is "show the {lens} lens" (Tools) in `toolsLens` › the Tools lens lists every live tool of the page; › connected to an agent › each tool's page shows the description, schema and destructive mark an agent gets; › with the inspector option on › the page's own Peek lists under Peek tools, and its tool page reads it.

- The Model lens, 2 tests: the recorded end state holds the selected object's heading and its presence mark (`heading "TodoPage.items[1]"` and `node "Live"`; `heading "TodoPage"` and `node "page object"`), which stage one shows differently:
  - `modelLens` › hovering a Page Object highlights it dashed on the page, and selecting it highlights it solid ("select the row labelled …")
  - `modelLens` › clicking a member selects it: the page highlights it solid and the panel shows it ("select {object} under On this page in the Model lens")

## Model allowed

`pnpm study:run arm3 --workers 1 --retries 0`, recording into a scratch copy: 39 passed, 3 failed, 2 skipped. 133 goal steps: 93 replayed, 40 reached the model (40 model calls, 2,008,953 tokens, $1.62), 870 s. Of the 40: 39 were stale end states, as above, and 1 was a recorded Page Object Tool call that failed on replay (`action-failed`): "select its {member} member" in `modelLens` › clicking a member selects it, where `ModelDetailView_selectMember` was refused: "ModelDetailView is not on the page". Where arm 1's recorded clicks lost their target 13 times, arm 3's recorded Page Object Tool calls (`RunCard_run`, `RunCard_pickItem` and the like) still ran; only the end state they had recorded no longer showed.

The 3 that fail fail in the test's own checks, through the same Page Objects as arm 2, after every goal passed, as in arm 1:

- `toolsLens` › the Tools lens lists every live tool of the page: `listed()` reads `[]`.
- `toolsLens` › connected to an agent › each tool's page shows the description, schema and destructive mark an agent gets: `markedDestructive` is `false`.
- `toolsLens` › with the inspector option on › the page's own Peek lists under Peek tools, and its tool page reads it: `listed()["Peek tools"]` is `undefined`.

## Did it heal itself?

Read-only with `--strict-cache` against that scratch copy: 39 passed, the same 3 failed; 131 of 133 steps replayed, and 2 reached the model (128,122 tokens, $0.15): "show the {lens} lens" in two of the 3 failing tests, whose recordings e2e did not save because the test failed after them. So the 39 passing tests replay without the model again; the 3 others need their checks repaired, which no goal can do.
