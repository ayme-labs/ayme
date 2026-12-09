# The v4 goal suite healing alone

After each stage of the Inspector redesign, the v4 goal suite ran with the model allowed and no file edited. The suite is `tests/goals/*.goal.ts` on e2e 0.25.0, with recordings in `.e2e/goals-cache`, and its checks are locators with `expect` in each test, with no Page Object ([`../README.md`](../README.md)). The questions are which tests pass again, which do not and why, how repeatably, and what it costs. Each test is attributed to the change that broke it, using the change ids of the earlier round.

The earlier round measured the same thing while the goal suite's checks still read through the e2e Page Objects: [`study/heal-alone/results`](https://github.com/ayme-labs/ayme/tree/study/heal-alone/results/apps/inspector-fixture/study/heal-alone). This round repeats its method on the v4 starting points.

## How it was run

- **Starting points.** `study/v4/stage-1/goals/broken` at `1f547a5a1` and `study/v4/stage-2/goals/broken` at `bb7a56fbb`, each checked out detached.
- **Build.** Per stage: `pnpm install --frozen-lockfile`, then `pnpm turbo run build --filter="@ayme-dev/inspector-fixture^..."`. Then a check that the built Inspector holds that stage's strings: "Page Structure" is absent from stage one's build and present in stage two's.
- **Sanity run, from the committed recordings.** `AYME_E2E_CACHE=read-only pnpm study:run arm1 --strict-cache --workers 1 --retries 0`, as the earlier round ran it. The model is allowed, so a step with no recording at all reaches it even under `--strict-cache`.
- **Three tries per stage.** Before each try, `.e2e/goals-cache` was restored to the commit (`git checkout HEAD -- .e2e/goals-cache && git clean -fd -- .e2e/goals-cache`). Each try is a healing run, `pnpm study:run arm1 --workers 1 --retries 0`, then a replay of what it recorded, using the sanity command.
- **Config.** The fixture's config as the branch has it: model `sonnet` through Claude Code's ACP agent, one worker, no retries, no file filter. Telemetry was off: `test:goals` sets `E2E_TELEMETRY_DISABLED=1`.
- **Source of each per-test figure.** Each test's outcome, where it stopped, its steps, model calls, tokens and cost were read from that run's e2e report. The actions the model took in each step were read from the same reports, for every try. The trust look compares try 1's re-recorded files with the committed ones.

### One run discarded

Stage one's first attempt at try 2 hit the Claude login's 5-hour usage limit. From the test "runs › Clear empties Runs…" on, every model step failed with `MODEL_PROVIDER_FAILED`; the run finished with 36 passed, 14 failed and $0.69 estimated. It is in [`runs.jsonl`](runs.jsonl) as `s1-r2-heal-discarded`, marked `spoiled: true`, and is counted nowhere else. Try 2 was run again once the limit had reset. No other run logged `MODEL_PROVIDER_FAILED`.

## Summary

"Healed" means the test passed that try's healing run. A test counts under every change its replay failure is attributed to, so a table's rows overlap.

### Stage one: 25 tests broken; 22 healed in all three tries, 3 never

| Change                                                       | Broke | Healed in all 3 | Healed in 1 or 2 | Never healed |
| ------------------------------------------------------------ | ----- | --------------- | ---------------- | ------------ |
| `s1-tool-groups`: Tools lens regrouped, renamed              | 23    | 20              | 0                | 3            |
| `s1-icons`: no icons, destructive mark gone from the row     | 22    | 19              | 0                | 3            |
| `s1-titles`: new titles, class name is a link, chip gone     | 2     | 2               | 0                | 0            |
| `s1-presence`: no "Live" mark, "Not present" for the missing | 2     | 2               | 0                | 0            |
| `s1-children`: "Members" is "Children"                       | 2     | 2               | 0                | 0            |

All three that never healed stop at a check, and none at a goal step. Every goal step before the check passed in every try, so these are kind (i): a check whose locator the redesign broke.

- `toolsLens` › the Tools lens lists every live tool of the page: the file's `toolGroupLabels` names the groups "Page object tools", …. Stage one renamed them "Page Object Tools", …, so the poll reads no tool (`toolsLens.goal.ts:75`, `s1-tool-groups`).
- `toolsLens` › connected to an agent › each tool's page shows the description, schema and destructive mark an agent gets: the check looks for `[data-destructive-icon]` on ListPage.clear's row in the Tools lens, which stage one removed (`toolsLens.goal.ts:187`, `s1-icons`).
- `toolsLens` › with the inspector option on › the page's own Peek lists under Peek tools: the check reads the list named "Peek tools", now "Peek Tools" (`toolsLens.goal.ts:387`, `s1-tool-groups`).

The replay attribution lists all three under both `s1-tool-groups` and `s1-icons`. The checks they stop at trace to `s1-tool-groups` (2) and `s1-icons` (1).

### Stage two: 33 tests broken; 25 healed in all three tries, 4 in two of three, 1 in one of three, 3 never

These counts leave out the test with no recording at its new place, which is reported below under "The test that starts cold".

| Change                                                   | Broke | Healed in all 3 | Healed in 1 or 2 | Never healed |
| -------------------------------------------------------- | ----- | --------------- | ---------------- | ------------ |
| `s2-page-lens`: new first lens "Page" replaces Structure | 31    | 24              | 5                | 2            |
| `s2-model-lens`: Model lists the models only             | 2     | 1               | 0                | 1            |
| `s2-search`: search finds what the tree shows            | 2     | 1               | 0                | 1            |
| `s2-legend`: legend gone                                 | 1     | 1               | 0                | 0            |

Never healed: one at a goal step and two at a check.

- `inspector` › the app's DOM gains no attribute while an element is highlighted (`s2-search`), kind (ii), at the goal step "select the search result {result}". Refs now show in search only in the Page Structure view, and the goals "search the navigator for {query}" and "select the search result {result}" don't say so. In every try the model typed "Add item" into the search box in the Page Objects view, got "Nothing matches." and reported the step unmet.
- `modelLens` › the model list shows every Page Object Model snapshot describes (`s2-page-lens`), kind (iv), at the check `modelLens.goal.ts:54`. The panel now opens on the Page lens, and the test has no goal step that opens the Model lens before it reads the list. The list's locator still matches, since stage two kept the name "Page object models", but the Model lens is not shown, so the list reads empty. Nothing reaches the model.
- `modelLens` › hovering a Page Object highlights it dashed, and selecting it highlights it solid (`s2-page-lens`, `s2-model-lens`), kind (iii), at the check `modelLens.goal.ts:80` that hovering outlines the item dashed. The "On this page" tree is no longer in the Model lens, so the model reached the row by selecting things first:
  - in tries 1 and 2: TodoPage, then the TodoItem model, then a hover on "TodoPage.items[1]" in its "On this page · 2" list;
  - in try 3: TodoPage, its `items` child, "Open TodoPage.items", then a hover on "[1]".

  In every try the item was already outlined solid when the check ran, and the check expects dashed.

Healed in some tries:

- Kind (ii), four of the six tests whose goal is "show the {lens} lens" with Structure, a lens stage two removed. In every try, each of these steps recorded one action from the model: it flipped the Page lens's view switch to Page Structure. Then it either took that as done, and the test passed, or reported the goal unmet because the Lens group has no Structure lens.
  - `detailRuns` › a checked checkbox reads as checked…: tries 2 and 3.
  - `inspector` › the Structure view follows typing…: tries 1 and 3.
  - `structure` › hovering a structure node…: tries 2 and 3.
  - `structure` › a text field's node offers fill…: try 3 only.
  - The other two passed in all three tries: `detailRuns` › a structure node's Browser tool… and `inspector` › connected to an agent › the Inspector's looks at the page….
- Kind (v), `mounting` › with the inspector option on, without demo › adds no click cue…: tries 2 and 3. In try 1, e2e stopped its healing step "open the {tool} tool in the Tools lens" with `POLICY_DENIED`: "The agent ran a tool of its own without asking (tap); only the step tools may act". The agent acted through a tool outside the step's own, and nothing was recorded for that step.

### Where the still-failing tests stop, per try

| Stage | Try | Still failing | At a goal step                                | At a check |
| ----- | --- | ------------- | --------------------------------------------- | ---------- |
| One   | 1   | 3             | 0                                             | 3          |
| One   | 2   | 3             | 0                                             | 3          |
| One   | 3   | 3             | 0                                             | 3          |
| Two   | 1   | 7             | 5 (3 Structure-lens, search, the policy stop) | 2          |
| Two   | 2   | 5             | 3 (2 Structure-lens, search)                  | 2          |
| Two   | 3   | 3             | 1 (search)                                    | 2          |

## The test that starts cold

The test "runs › snapshot runs from the panel and shows its result" has no recording where it runs at stage two, because stage two moved it to the published page. Its committed recordings are left as inherited. Its three goals reached the model in every stage-two run, including the sanity run, and it passed every time. It is excluded from the stage-two counts above.

| Run                        | Model steps | Tokens | Cost   | Test time |
| -------------------------- | ----------- | ------ | ------ | --------- |
| Sanity                     | 3           | 216K   | $0.097 | 18.5 s    |
| Healing, try 1             | 3           | 216K   | $0.096 | 17.4 s    |
| Healing, try 2             | 3           | 216K   | $0.096 | 17.3 s    |
| Healing, try 3             | 3           | 217K   | $0.098 | 18.5 s    |
| Replays after tries 1 to 3 | 0           | 0      | $0     |           |

## Per-run totals

Model steps are the goal steps that reached the model, out of all goal steps run. Cost is e2e's estimate. Minutes are the whole `study:run`, including the app's start-up.

| Stage | Run                    | Passed / failed  | Minutes   | Model steps        | Tokens      | Cost        |
| ----- | ---------------------- | ---------------- | --------- | ------------------ | ----------- | ----------- |
| One   | sanity                 | 25 / 25          | 8.7       | 0 of 70            | 0           | $0          |
| One   | healing, tries 1–3     | 47 / 3           | 17.2–17.3 | 47 of 133          | 2.36M–2.39M | $1.45–$1.46 |
| One   | replay after healing   | 47 / 3           | 3.3–3.4   | 2 of 133           | 105K–106K   | $0.09       |
| Two   | sanity                 | 15 / 33          | 10.8      | 3 of 59            | 216K        | $0.10       |
| Two   | healing, tries 1, 2, 3 | 41/7, 43/5, 45/3 | 17.2–18.5 | 43–44 of 122–129   | 2.54M–2.73M | $1.78–$1.85 |
| Two   | — less the cold test   | 40/7, 42/5, 44/3 | 16.9–18.2 | 40–41 of 119–126   | 2.32M–2.51M | $1.69–$1.75 |
| Two   | replay after healing   | 43/5, 44/4, 45/3 | 4.0–4.8   | 7, 5, 3 of 127–129 | 291K–502K   | $0.14–$0.33 |

Each stage carries 4 more tests set aside, the dogfood tests. The "less the cold test" minutes subtract that test's own time from the run's. Stage one's counted runs cost $4.65 in all, and $5.33 with the discarded one. Stage two's runs cost $6.25.

Every run's line is in [`runs.jsonl`](runs.jsonl).

## Replay after healing

Every test that passed its healing run passed again in the replay with no model call: 47 of 47 in each stage-one try, and 41, 43 and 45 in stage two's tries, the cold test included.

The replays' model calls come only from tests that had failed their healing run. Some steps those runs had healed had no recording afterwards. The replay handed them back to the model, which e2e does for a step with no recording, even under `--strict-cache`.

- **Stage one.** In each try, the replay reached the model for one step in each of the two group-name tests: "show the {lens} lens". The healing run had deleted that step's recording.
- **Stage two.** Two Structure-lens tests that the model had refused during healing passed in the replay through the model, after try 1. One did after try 2.
- **The mounting test, after try 1.** The test the policy had stopped failed in the replay at its next step, "run it with the text {text}". The healing run never reached that step, so its committed recording was never replaced, and it no longer replays at stage two (end-mismatch).

## Trust look, try 1

For each recording try 1's healing run changed, the new recording is compared with the committed one for the same step. A step is one recording file. [`recordings/`](recordings/) holds each stage's diff, new files included.

| Stage | Steps changed | Same actions, same targets | Same depth, region renamed | Different route | Recording deleted | New recording |
| ----- | ------------- | -------------------------- | -------------------------- | --------------- | ----------------- | ------------- |
| One   | 47            | 32                         | 13                         | 0               | 2                 | 0             |
| Two   | 43            | 9                          | 20                         | 4 (3 wider)     | 7                 | 3             |

- **No narrower targets.** No re-recorded step scoped its target more narrowly. The 3 wider ones are the Structure-lens steps:
  - The old step was `tap button "Structure" in "Model"`.
  - The new one is `tap button "View: Page Objects. Switch to Page Stru…"`: a different control, named by role and name, with no region.
- **Different region (stage two).** In the fourth route change, `modelLens` › clicking a member, `tap treeitem "TodoPage" in "On this page · 3"` became `tap button "Model" in "Page"`, `tap button "TodoPage" in "On this page · 1"`. Both routes name a region, but not the same one.
- **Region renamed, stage one.** The region is unchanged; only e2e's key for it changed:
  - In 12 steps, the key of the tool's run card in the tool's page changed with stage one's new titles: `type "Milk" into textbox "text" in "ListPage.addItem"` became `… in "ListPage"`, and `… in "ListItem.mark"` became `… in "ListItem"`.
  - In 1 step, the key changed with the rename of Members to Children (`s1-children`): `tap button "newItemInput" in "Members · 4"` became `… in "Children · 4"`.
- **Region renamed, stage two.** In 20 steps the lens group's key changed from its old first button to its new one, Page (`s2-page-lens`): `tap button "Tools" in "Model"` became `tap button "Tools" in "Page"`.
- **Deleted.** A recording was deleted when its test failed. That covers stage one's two group-name tests, after their checks failed. In stage two it covers three Structure-lens tests, the search test's two steps, the hover test and the mounting test.
- **New.** The 3 new recordings are the cold test's.

The counts are close to the earlier round's (stage one: 32 / 13 / 0 / 2 / 0; stage two: 10 / 21 / 5 / 5 / 3). Stage two differs because try 1 failed different tests: a failed test's re-recorded step is deleted, not counted as a route.

## Attribution, and two corrections to the earlier round

Each replay failure's change was checked, not carried over. The check read the step's failure detail (the target not found, or the end anchors missing) and the anchors of the committed end state that try 1's re-recording no longer holds. Stage two's attribution holds as the earlier round gave it.

At stage one, the earlier round missed changes for two Model-lens tests. Their committed end states lose anchors to changes it did not list:

- `modelLens` › hovering a Page Object…: the step loses the heading "TodoPage.items[1]" and the "locator" chip (`s1-titles`), the "Live" mark (`s1-presence`) and the heading "Members · 1", renamed "Children · 1" (`s1-children`). The earlier round listed `s1-titles` and `s1-presence`.
- `modelLens` › clicking a member selects it…: the step loses the heading "TodoPage" and the "page object" chip (`s1-titles`), the "Live" mark (`s1-presence`) and the heading "Members · 4" (`s1-children`). The earlier round listed `s1-titles` only.

Any one missing anchor makes the replay fail, so each change counts. `results.json` gives both tests the three changes and keeps the earlier round's list under `attributionCorrected`. The earlier README already noted the `s1-children` rename for the second test's member step; this is the step that broke the replay.

## Compared with the earlier round

The tests that heal, and the change behind each, are the same at both stages. What differs is where the still-failing tests stop and why.

- **Stage one.** The three tests that never heal are the same as before, at checks that now break on their own locators rather than through a Page Object.
- **Stage two.**
  - The three tests that never heal are the same as before.
  - The model-list test is again at a check, with the same cause.
  - The hover test is again at a check after the model's route, now at line 80.
  - The tests that heal in some tries are the same Structure-lens tests, plus the mounting test, which failed once for an unrelated policy stop.
- **What the inline checks changed.** At both stages, the tests that fail at a check are the ones that failed at a check in the earlier round. No other inline check failed after its goal steps healed, in any try.

## Limits

- **Three tries per stage.** "Healed in all three" is three passes, not a rate. The Structure-lens tests show that the same step can pass or fail on the same screen.
- **One model and one machine.** The model is `sonnet` through Claude Code's ACP agent, and the runs share the machine with other work. The minutes are wall-clock for single runs, not repeated timings.
- **Costs are e2e's estimates**, from token counts the provider reported.
- **The trust look covers try 1 only.** The other tries' routes were read only from their reports' actions, for the failing tests and the tests described above.
- **The mounting test's policy stop happened once.** Nothing here says how often it happens.
- **Run commits.** Each healing run's log line records the uncommitted recordings and the branch's run log. The run logs on the stage branches were not pushed; their lines are copied into [`runs.jsonl`](runs.jsonl).

## Files

- [`results.json`](results.json): `about` (method, kinds, change ids) and one entry per stage:
  - `runs`: the sanity run; per try, the healing and replay lines, the recordings changed, the replay's outcome by test and, at stage two, `withoutColdTests`; the discarded run.
  - `tests`: per test, its sanity outcome and where it stopped, its changes (with `attributionCorrected` where this round changed them), and per try its outcome after healing, where it stopped (`stoppedAt`: goal step or check, with line and message), steps run, replayed and re-recorded, model calls, tokens, cost and time, and the replay's outcome. Every test that failed a healing run also has `stillFailing`: cause, kind and where it fails.
  - `summaryByChange` and `summaryDistinctTests`, with per-try counts at a goal step and at a check, and the cold test.
  - `trustLook`: try 1, step by step, with counts per change.
- [`runs.jsonl`](runs.jsonl): every `study:run` line from both stages, labelled, with `spoiled`, and a `reason` on the discarded one.
- [`recordings/stage-1-r1.diff`](recordings/stage-1-r1.diff), [`recordings/stage-2-r1.diff`](recordings/stage-2-r1.diff): what try 1's healing run changed in `.e2e/goals-cache`.
