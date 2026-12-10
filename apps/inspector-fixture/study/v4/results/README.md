# Study v4: the twelve repairs

Each suite of [study v4](../README.md) was repaired three times after each stage of the Inspector redesign, each time by a separate agent (Claude Sonnet 5.5, high effort) from that suite's starting branch, without seeing the others. A repairer stopped at its first passing full run. Stage two's goal repair 1 is discarded (see [Discarded: stage two, goal suite, repeat 1](#discarded-stage-two-goal-suite-repeat-1)), and repeat 4 replaces it. This holds the check made after each repair, whether each repair kept to its rules, and what each one took.

## The repairs

| Stage | Suite       | Repeat        | Branch                      | Starting branch head | Head        |
| ----- | ----------- | ------------- | --------------------------- | -------------------- | ----------- |
| One   | Goal        | 1             | `study/v4/stage-1/goals/r1` | `1f547a5a1`          | `0592a47f7` |
| One   | Goal        | 2             | `study/v4/stage-1/goals/r2` | `1f547a5a1`          | `a3de7b27e` |
| One   | Goal        | 3             | `study/v4/stage-1/goals/r3` | `1f547a5a1`          | `9a7ed0a4f` |
| One   | Page Object | 1             | `study/v4/stage-1/pom/r1`   | `096562efc`          | `d9b6eac0f` |
| One   | Page Object | 2             | `study/v4/stage-1/pom/r2`   | `096562efc`          | `f77bbb7ca` |
| One   | Page Object | 3             | `study/v4/stage-1/pom/r3`   | `096562efc`          | `198f1c203` |
| Two   | Goal        | 1 (discarded) | `study/v4/stage-2/goals/r1` | `bb7a56fbb`          | `9f4b8ef3b` |
| Two   | Goal        | 2             | `study/v4/stage-2/goals/r2` | `bb7a56fbb`          | `5394340af` |
| Two   | Goal        | 3             | `study/v4/stage-2/goals/r3` | `bb7a56fbb`          | `353ebac6a` |
| Two   | Goal        | 4             | `study/v4/stage-2/goals/r4` | `bb7a56fbb`          | `48c23efd1` |
| Two   | Page Object | 1             | `study/v4/stage-2/pom/r1`   | `6bb9d5ee8`          | `788526871` |
| Two   | Page Object | 2             | `study/v4/stage-2/pom/r2`   | `6bb9d5ee8`          | `149b14df5` |
| Two   | Page Object | 3             | `study/v4/stage-2/pom/r3`   | `6bb9d5ee8`          | `5dd706d01` |

## The check after each repair

No check had been made and committed before this one, so each repair's head was checked once here, repeat 4 of stage two's goal suite after it replaced repeat 1. One run at a time, one worker, no retries, each on a clean checkout of the head with the fixture's workspace dependencies installed (`pnpm install --frozen-lockfile`) and built (`pnpm turbo run build --filter="@ayme-dev/inspector-fixture^..."`) from that head. Each build was checked for its stage: "Page Structure" is absent from stage one's built Inspector and present in stage two's.

- **Goal suite:** `AYME_E2E_CACHE=read-only pnpm study:run arm1 --strict-cache --workers 1 --retries 0`, with Claude Code's login pointed at an empty directory (`CLAUDE_CONFIG_DIR`), as the starting points' checks and the healing measurement's sanity runs were made. A step with no usable recording fails instead of reaching a model.
- **Page Object suite:** `pnpm study:run arm2 --workers 1 --retries 0`.

An excerpt of each run's JSON line (all its fields but the report's path) is in [`checks.jsonl`](checks.jsonl), labelled by `check`; the repair branches' logs were left as they are.

| Stage | Suite       | Repeat        | Head        | Passed | Failed | Set aside | Goal steps replayed / run | Reached the model | Minutes |
| ----- | ----------- | ------------- | ----------- | ------ | ------ | --------- | ------------------------- | ----------------- | ------- |
| One   | Goal        | 1             | `0592a47f7` | 50     | 0      | 4         | 137 / 137                 | 0                 | 3.5     |
| One   | Goal        | 2             | `a3de7b27e` | 50     | 0      | 4         | 137 / 137                 | 0                 | 3.3     |
| One   | Goal        | 3             | `9a7ed0a4f` | 50     | 0      | 4         | 137 / 137                 | 0                 | 3.0     |
| One   | Page Object | 1             | `d9b6eac0f` | 50     | 0      | 4         | none                      | none              | 2.6     |
| One   | Page Object | 2             | `f77bbb7ca` | 50     | 0      | 4         | none                      | none              | 2.6     |
| One   | Page Object | 3             | `198f1c203` | 50     | 0      | 4         | none                      | none              | 2.6     |
| Two   | Goal        | 1 (discarded) | `9f4b8ef3b` | 48     | 0      | 4         | 134 / 134                 | 0                 | 3.2     |
| Two   | Goal        | 2             | `5394340af` | 48     | 0      | 4         | 134 / 134                 | 0                 | 3.2     |
| Two   | Goal        | 3             | `353ebac6a` | 48     | 0      | 4         | 134 / 134                 | 0                 | 3.2     |
| Two   | Goal        | 4             | `48c23efd1` | 48     | 0      | 4         | 134 / 134                 | 0                 | 3.3     |
| Two   | Page Object | 1             | `788526871` | 48     | 0      | 4         | none                      | none              | 2.9     |
| Two   | Page Object | 2             | `149b14df5` | 48     | 0      | 4         | none                      | none              | 2.9     |
| Two   | Page Object | 3             | `5dd706d01` | 48     | 0      | 4         | none                      | none              | 2.9     |

All thirteen passed. Seven goal checks were made, and six count: the table includes the discarded repeat 1 of stage two. In all seven every goal step replayed from its committed recording and none reached the model, so there is no step to list that did not replay. That includes stage two's moved test, runs › snapshot runs from the panel and shows its result, which replayed from the recordings its repairer committed.

For four goal repairs this is the first replay of their recordings with no model. Their last full run healed through the model and passed, and they stopped there: stage one, repeat 3 (its only run, 49 steps through the model), and stage two, repeats 1, 3 and 4 (40, 54 and 53 steps). The other three (stage one, repeats 1 and 2; stage two, repeat 2) ended on a full run in which every goal step replayed and none reached the model. Their log lines carry no arguments, and the fixture's script adds no `--strict-cache`, so those runs were not strict; only this section's checks, whose lines log the flag, were.

## Within the rules?

Each repair's diff against its starting branch:

- **Files.** Every changed file of every repair is in its suite's allowed set (checked by path against the starting branch). Goal repairs: `tests/goals/*.goal.ts`, `.e2e/goals-cache`, the run log. Page Object repairs: `tests/*.e2e.ts`, `tests/e2e/pom/`, the run log.
- **Skips, retries, timeouts, titles.** No repair adds a skip, a retry or a timeout, or changes a test or describe title (searched in every changed line of the tests).
- **Goal suite.** No goal repair adds a function or class, an agent.assert, agent.waitFor or agent.extract; the one new local is a `const row` locator inside a test body (stage one, repeats 1 and 2).
- **Assertions and goals.** No assertion was deleted without a replacement, and no goal was reworded to ask for less. The points below are where a check or a goal changed. Each is listed here without judgment; the last column is the ruling of a read-only review of these results by another model, not this tally's.

| #   | Where (repairs)                                                                                                                                                                 | What changed                                                                                                                                                                                                                                                                                                           | The review's ruling                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `tests/goals/toolsLens.goal.ts:27-32` (s1-goals-r1, s1-goals-r2, s1-goals-r3)                                                                                                   | The list of the Tools lens's group labels drops "Agent tools" (5 labels to 4) and changes the others' case. The test still compares every listed tool with every live tool, so a tool that is no longer listed would still fail it.                                                                                    | A narrow weakening. A moved tool that is missing still fails the test; a duplicate left behind in the old group would no longer be caught.                       |
| 2   | `tests/e2e/pom/Inspector.ts:229-237` (s1-pom-r1, s1-pom-r2, s1-pom-r3)                                                                                                          | The same in the Page Object: `ToolGroupLabel` and `toolGroupLabels` drop "Agent tools"; `listed()` still feeds the same equality check.                                                                                                                                                                                | A narrow weakening, as in 1.                                                                                                                                     |
| 3   | `tests/goals/toolsLens.goal.ts:180-187` (s1-goals-r1, s1-goals-r2)                                                                                                              | The destructive-mark check was a one-shot `expect((await …count()) > 0).toBe(destructive)`; it is now `await expect(…).toHaveAttribute("aria-description", "Destructive")` or `.not.toHaveAttribute("aria-description")`, a check that waits until it holds. Repeat 3 keeps a one-shot read (`toolsLens.goal.ts:181`). | Timing weakened: these two accept a description that appears late. Repeat 3 and all Page Object repeats read once.                                               |
| 4   | `tests/goals/toolsLens.goal.ts:170-187`, and in tests/e2e/pom/Inspector.ts the destructive-mark method (s1-goals-r1, s1-goals-r2, s1-goals-r3, s1-pom-r1, s1-pom-r2, s1-pom-r3) | The destructive mark is now read as the tool button's `aria-description` "Destructive", where it was a `[data-destructive-icon]` in the tool's row, which stage one removed. Each reads one attribute of one button where the old check read the whole row.                                                            | Fine.                                                                                                                                                            |
| 5   | `tests/goals/modelLens.goal.ts:48` (repeats 3 and 4: 49) (s2-goals-r1, s2-goals-r2, s2-goals-r3, s2-goals-r4)                                                                   | The model-list test had no goal; it now has one, "show the {lens} lens" with Model, before its check, and ends with confirmGoalRecordings. The check is unchanged; the test gains a step that reaches the model when first recorded.                                                                                   | Fine.                                                                                                                                                            |
| 6   | `tests/goals/inspector.goal.ts:147-149` (repeats 2 and 3: 147-150; repeat 4: 147-150) (s2-goals-r1, s2-goals-r2, s2-goals-r3, s2-goals-r4)                                      | The search test gains a goal step that shows the Page Structure view before "search the navigator for {query}"; the search goal's own text is unchanged.                                                                                                                                                               | Fine.                                                                                                                                                            |
| 7   | `tests/dogfood.e2e.ts:130` (s2-pom-r1, s2-pom-r2, s2-pom-r3)                                                                                                                    | In a set-aside test (skipped in every run), `showLens("Structure")` became `showLens("Page")` with no switch to Page Structure before line 131 expects the structure tree visible. The same edit in all three; `LensName` no longer has "Structure", so the file would not type-check without it. Nothing runs it.     | An incomplete repair of a test that does not run: it would still fail if enabled. Its two changed lines (+1 −1) are in each of these three repairs' line counts. |
| 8   | `tests/e2e/pom/Inspector.ts`, Navigator and ModelLens (s2-pom-r1, s2-pom-r2, s2-pom-r3)                                                                                         | Page Object members removed: `legendItems()` and the Model lens's `paneToggle`/`togglePane`. No test calls them on the starting branch.                                                                                                                                                                                | Fine.                                                                                                                                                            |
| 9   | `tests/e2e/pom/Inspector.ts`, the Structure tree class (s2-pom-r1, s2-pom-r2, s2-pom-r3)                                                                                        | The Structure tree's `present` check changed from "the Structure lens is shown" to "a tree named Page structure shows".                                                                                                                                                                                                | Fine.                                                                                                                                                            |

## What the repairs consisted of

**Stage one, goal suite.** All three repeats changed one file by hand, `tests/goals/toolsLens.goal.ts`, and no goal text. They renamed the Tools lens's group labels to the new ones ("Page Object Tools", "Peek Tools", "Custom Tools", "Browser Tools", with "Agent tools" dropped). They moved the destructive-mark check from the removed row icon to the tool button's `aria-description` "Destructive", and renamed the Peek group's label in its check. Then a run through the model re-recorded the goal steps the new screens broke. Each repeat updated the same 49 recordings and added and deleted none. That cost 49 to 50 model steps and about $1.52 of e2e's estimate.

**Stage one, Page Object suite.** All three changed `tests/e2e/pom/Inspector.ts` the same way. They renamed the group labels and their type, as above, and read the destructive mark as the tool button's `aria-description` in place of the row's icon (repeats 2 and 3 renamed the method to match). They also changed the region "Members" to "Children" for the Model lens's detail. In `tests/toolsLens.e2e.ts` they changed one or two lines: the Peek group's key and, in repeats 2 and 3, the renamed method. None reached a model.

**Stage two, goal suite.** All four, the discarded repeat 1 included, reworded the same goals in `detailRuns`, `inspector`, `modelLens` and `structure` to the new navigator. "show the Structure lens" became showing the Page Structure view of the Page lens. The Structure-lens goals now name the Page Structure view. "under On this page in the Model lens" became "in the Page Objects tree of the Page lens". They added the same two steps: "show the Model lens" in the model-list test, which had no goal before, and a step that shows Page Structure before the search test's search. The four differ only in wording ("in the Page lens" or "of the Page lens", the lens as a literal or a parameter) and in line breaks. A run through the model then recorded the new and changed steps: 20 or 21 recordings added and 33 updated, 53 to 55 model steps and $2.08 to $2.15.

**Stage two, Page Object suite.** All three restructured `tests/e2e/pom/Inspector.ts` around the new Page lens. The lens names became Page, Model and Tools. A Page lens with the switch between its two trees was added. The Structure tree and the Page Objects tree (from the Model lens's "On this page") moved under it, and the Model lens kept only its model list. The legend reader and the Model lens's pane toggles were removed. The tests changed `showLens("Structure")` to showing the Page lens's Page Structure tree, opened the Model lens before reading the model list, switched to Page Structure before the search test's search, and reached Page Objects through the Page lens. Repeats 1 and 3 renamed the Structure class; repeat 2 kept `StructureLens` and put the Page Objects tree's actions on the Page lens itself. All three made the same one-line change to the set-aside dogfood test. None reached a model.

## Where the repaired suites differ

Found by the read-only review, stated here as it found them:

- **The destructive-row check at stage one.** Goal repeats 1 and 2 wait for the description; goal repeat 3 and the three Page Object repeats read it once. The goal repeats require no description at all on a safe tool's row; the Page Object repeats require only that it is not "Destructive". Stage two starts from fixed branches where both suites read once, so this difference ends with stage one.
- **Two differences that predate the repairs.** In "a non-POM target keeps its accessible name…", the goal test also asserts exactly one matching card, where the Page Object reader takes the first. In "goal runs from the panel…", the Page Object's status read can use a child run's card when the parent's is missing, while the goal test requires the parent's own card.
- **Stage-two goal repeat 3** reworded and re-recorded one more goal than repeats 2 and 4, the selected node's `fill` step, with the same actions.
- **Stage-two Page Object repeat 2** searches on the already open Page lens, where repeats 1 and 3 click Page first.

## Medians

Median of the three counted repeats, with the range in brackets where they differ. Every cell rests on repeats 1, 2 and 3, except stage two's goal suite, whose cells rest on repeats 2, 3 and 4. Repeat 1 there is discarded and in no median.

| Stage | Suite       | Lines by hand | Recordings added / updated | Runs    | Full runs | Model steps | e2e cost            | Run minutes      | Session minutes  | Output tokens | Cache-read tokens   | Messages   | Tool calls |
| ----- | ----------- | ------------- | -------------------------- | ------- | --------- | ----------- | ------------------- | ---------------- | ---------------- | ------------- | ------------------- | ---------- | ---------- |
| One   | Goal        | 44 (27–44)    | 0 / 49                     | 3 (1–4) | 1 (1–2)   | 49 (49–50)  | $1.52 ($1.51–$1.57) | 21.6 (17.7–30.7) | 25.8 (21.2–34.4) | 27K (20K–27K) | 9.38M (6.23M–9.59M) | 65 (47–67) | 75 (52–76) |
| One   | Page Object | 47 (40–49)    | 0 / 0                      | 3 (1–3) | 1 (1–2)   | 0           | $0.00               | 2.1 (1.0–2.1)    | 5.3 (3.6–5.5)    | 20K (16K–23K) | 5.57M (5.24M–6.60M) | 39 (38–47) | 40 (40–49) |
| Two   | Goal        | 102 (102–108) | 20 (20–21) / 33            | 1 (1–4) | 1         | 53 (53–54)  | $2.08 ($2.08–$2.11) | 15.7 (15.6–18.9) | 19.8 (19.1–22.6) | 22K (20K–23K) | 4.81M (4.36M–8.05M) | 35 (35–55) | 48 (45–53) |
| Two   | Page Object | 150 (129–152) | 0 / 0                      | 2 (2–3) | 1         | 0           | $0.00               | 1.9 (1.9–2.3)    | 5.8 (5.5–6.0)    | 25K (22K–26K) | 6.53M (5.15M–7.65M) | 42 (37–48) | 45 (38–49) |

Read these medians with the following:

- **Stage two's starting point.** Stage two starts from fixed branches, not from a stage-one repair: each stage-two repair begins from the same `study/v4/stage-2/<suite>/broken`.
- **The moved snapshot test.** Each counted stage-two goal repair's 53 to 54 model steps include the three first-time recordings of runs › snapshot runs from the panel and shows its result, which stage two moved to a page with no recording. The cost of those three steps is not split out.
- **Repairs that stopped on a run through the model.** One counted stage-one goal repair (repeat 3) and two counted stage-two goal repairs (repeats 3 and 4) stopped on a full run that still used the model. The replays without it were made afterwards, by the checks above, and are outside the repair's time and cost.
- **Session minutes** include waiting on suite runs.
- **The starting README's list of failing tests** was read by two counted repairers, stage one goal repeat 2 and stage two goal repeat 2 (and by the discarded stage-two goal repeat 1); see [Audit of the sessions](#audit-of-the-sessions).

No repairer asked a question. `results.json` has the median and range of every field below under `medians`.

## Per repair

### Lines and recordings

Lines added and removed by hand against the starting branch, by kind. Recordings are files under `.e2e/goals-cache`; the run log is not counted. Each stage-two Page Object repair's "Page Object test files" count includes +1 −1 in the set-aside `tests/dogfood.e2e.ts` (doubtful point 7).

| Stage | Suite       | Repeat        | Goal text | Checks in goal tests | Page Object files | Page Object test files | Of these, comment lines | Recordings added / updated / deleted |
| ----- | ----------- | ------------- | --------- | -------------------- | ----------------- | ---------------------- | ----------------------- | ------------------------------------ |
| One   | Goal        | 1             | 0         | +22 −22              | 0                 | 0                      | +2 −2                   | 0 / 49 / 0                           |
| One   | Goal        | 2             | 0         | +22 −22              | 0                 | 0                      | +2 −2                   | 0 / 49 / 0                           |
| One   | Goal        | 3             | 0         | +11 −16              | 0                 | 0                      | +2 −2                   | 0 / 49 / 0                           |
| One   | Page Object | 1             | 0         | 0                    | +12 −26           | +1 −1                  | +4 −2                   | 0 / 0 / 0                            |
| One   | Page Object | 2             | 0         | 0                    | +13 −30           | +2 −2                  | +2 −3                   | 0 / 0 / 0                            |
| One   | Page Object | 3             | 0         | 0                    | +14 −31           | +2 −2                  | +3 −4                   | 0 / 0 / 0                            |
| Two   | Goal        | 1 (discarded) | +27 −21   | +8 −3                | 0                 | 0                      | +3 −3                   | 21 / 33 / 0                          |
| Two   | Goal        | 2             | +56 −32   | +10 −4               | 0                 | 0                      | +5 −4                   | 20 / 33 / 0                          |
| Two   | Goal        | 3             | +57 −33   | +9 −3                | 0                 | 0                      | +5 −3                   | 21 / 33 / 0                          |
| Two   | Goal        | 4             | +56 −32   | +13 −7               | 0                 | 0                      | +9 −7                   | 20 / 33 / 0                          |
| Two   | Page Object | 1             | 0         | 0                    | +71 −46           | +23 −12                | +17 −12                 | 0 / 0 / 0                            |
| Two   | Page Object | 2             | 0         | 0                    | +52 −39           | +24 −14                | +18 −15                 | 0 / 0 / 0                            |
| Two   | Page Object | 3             | 0         | 0                    | +78 −49           | +13 −10                | +18 −13                 | 0 / 0 / 0                            |

### The repairers' runs

From each branch's `runs.jsonl`, the lines the repair added. A full run selects no file; a filtered run names files. Model steps are the goal steps that reached the model; tokens and cost are e2e's.

| Stage | Suite       | Repeat        | Runs | Full | Filtered | Model steps | Model calls | Tokens | e2e cost | Run minutes |
| ----- | ----------- | ------------- | ---- | ---- | -------- | ----------- | ----------- | ------ | -------- | ----------- |
| One   | Goal        | 1             | 3    | 1    | 2        | 49          | 49          | 2.53M  | $1.52    | 21.6        |
| One   | Goal        | 2             | 4    | 2    | 2        | 50          | 50          | 2.60M  | $1.57    | 30.7        |
| One   | Goal        | 3             | 1    | 1    | 0        | 49          | 49          | 2.50M  | $1.51    | 17.7        |
| One   | Page Object | 1             | 1    | 1    | 0        | 0           | 0           | 0      | $0.00    | 1.0         |
| One   | Page Object | 2             | 3    | 2    | 1        | 0           | 0           | 0      | $0.00    | 2.1         |
| One   | Page Object | 3             | 3    | 1    | 2        | 0           | 0           | 0      | $0.00    | 2.1         |
| Two   | Goal        | 1 (discarded) | 2    | 1    | 1        | 55          | 55          | 3.44M  | $2.15    | 16.4        |
| Two   | Goal        | 2             | 4    | 1    | 3        | 53          | 53          | 3.26M  | $2.08    | 18.9        |
| Two   | Goal        | 3             | 1    | 1    | 0        | 54          | 54          | 3.39M  | $2.11    | 15.7        |
| Two   | Goal        | 4             | 1    | 1    | 0        | 53          | 53          | 3.27M  | $2.08    | 15.6        |
| Two   | Page Object | 1             | 2    | 1    | 1        | 0           | 0           | 0      | $0.00    | 1.9         |
| Two   | Page Object | 2             | 2    | 1    | 1        | 0           | 0           | 0      | $0.00    | 1.9         |
| Two   | Page Object | 3             | 3    | 1    | 2        | 0           | 0           | 0      | $0.00    | 2.3         |

### The repairers' sessions

From each repairer's Claude Code transcript. Minutes run from its first message to its last, runs included. Messages are the model's responses; tool calls are every tool it called. Cost is the tokens at the second round's API prices (input $2, output $10, cache write $4, cache read $0.10 per million; the repairs ran on a subscription).

| Stage | Suite       | Repeat        | Minutes | Input | Output | Cache read | Cache write | Messages | Tool calls | Asked a question | Cost at API rates |
| ----- | ----------- | ------------- | ------- | ----- | ------ | ---------- | ----------- | -------- | ---------- | ---------------- | ----------------- |
| One   | Goal        | 1             | 25.8    | 130   | 26,812 | 9,588,635  | 171,327     | 65       | 75         | no               | $1.91             |
| One   | Goal        | 2             | 34.4    | 134   | 26,977 | 9,379,795  | 159,567     | 67       | 76         | no               | $1.85             |
| One   | Goal        | 3             | 21.2    | 94    | 19,637 | 6,231,554  | 143,596     | 47       | 52         | no               | $1.39             |
| One   | Page Object | 1             | 3.6     | 78    | 16,155 | 5,571,769  | 166,533     | 39       | 40         | no               | $1.39             |
| One   | Page Object | 2             | 5.3     | 94    | 22,727 | 6,604,852  | 153,759     | 47       | 49         | no               | $1.50             |
| One   | Page Object | 3             | 5.5     | 76    | 20,179 | 5,237,850  | 159,124     | 38       | 40         | no               | $1.36             |
| Two   | Goal        | 1 (discarded) | 19.9    | 66    | 18,511 | 3,770,043  | 125,757     | 33       | 34         | no               | $1.07             |
| Two   | Goal        | 2             | 22.6    | 110   | 23,044 | 8,050,590  | 162,036     | 55       | 53         | no               | $1.68             |
| Two   | Goal        | 3             | 19.8    | 70    | 19,803 | 4,362,735  | 176,488     | 35       | 45         | no               | $1.34             |
| Two   | Goal        | 4             | 19.1    | 70    | 21,762 | 4,810,424  | 157,930     | 35       | 48         | no               | $1.33             |
| Two   | Page Object | 1             | 5.5     | 96    | 24,745 | 7,646,657  | 177,705     | 48       | 49         | no               | $1.72             |
| Two   | Page Object | 2             | 5.8     | 84    | 26,237 | 6,530,643  | 164,845     | 42       | 45         | no               | $1.57             |
| Two   | Page Object | 3             | 6.0     | 74    | 21,909 | 5,154,289  | 161,336     | 37       | 38         | no               | $1.38             |

### Restarted repairs

Stage two's goal repairs 1, 2 and 3 are each a second attempt, and only that attempt is shown above; repeat 4 is a single attempt. Each first attempt ran in a checkout of its own that no longer exists, and pushed nothing:

| Repeat | First attempt              | Stopped by                                                  | Its logged run                                  | Not logged                             |
| ------ | -------------------------- | ----------------------------------------------------------- | ----------------------------------------------- | -------------------------------------- |
| 1      | 2026-12-09 18:04–18:21 UTC | the account's 5-hour usage limit                            | 5/5 passed, 10 steps through the model, $0.34   | a full run in progress when it stopped |
| 2      | 2026-12-09 19:29–19:47 UTC | the account's weekly usage limit                            | 20/20 passed, 25 steps through the model, $0.88 | a full run in progress when it stopped |
| 3      | 2026-12-09 20:32–20:36 UTC | not in the transcript, which ends while a full run is going | 7/7 passed, 14 steps through the model, $0.49   | a full run in progress when it stopped |

The logged runs went to the first attempts' own run logs, which no branch holds; their figures are from the attempts' transcripts. The first attempts' audit found no hit. The first attempt of repeat 1 read the study README to line 200, which includes the list of failing tests. The second attempts started fresh from the starting branch.

### Discarded: stage two, goal suite, repeat 1

Discarded after the audit: its session ran `git diff --stat origin/main HEAD -- .`, a look at a commit outside its starting branch, and a repair that looked does not count. Its branch stays as a record. Repeat 4 replaces it, from the same starting branch with the same brief, which also names `origin/main` and `origin/dev` as off limits.

Its numbers, which are in the per-repair tables above marked discarded and in no median: 59 lines by hand (goal text +27 −21, checks +8 −3); 21 recordings added and 33 updated; 2 runs (1 full), 55 model steps, $2.15 of e2e's estimate, 16.4 run minutes; a session of 19.9 minutes, 33 messages, 34 tool calls, 18,511 output and 3,770,043 cache-read tokens ($1.07 at API rates). Its check passed: 48 passed, 0 failed, 134 of 134 goal steps replayed with no model.

## Audit of the sessions

Every tool call of the thirteen sessions was searched for another `study/*` branch, the redesign branches (`t3/inspector-ui-rework`, `t3/inspector-redesign-restructure`, `t3/e2e-study-after-redesign`), PRs #1571, #1574, #1577 and #1608, `git log --all`, `git branch -a`, and any commit named in a command that is not an ancestor of the repair's branch.

One hit:

- Stage two, goal suite, repeat 1, 2026-12-09T19:02:53Z: a commit that is not an ancestor of its branch (origin/main); the repair is discarded and replaced by repeat 4. The command:

  ```sh
  cat tests/e2e/fixtures.ts; git diff --stat origin/main HEAD -- . 2>/dev/null | tail -3
  ```

  Its output's last lines, which is all it printed of the diff:

  ```text
   apps/inspector-fixture/tests/toolsLens.e2e.ts      |  204 ---
   apps/inspector-fixture/tests/toolsLens.spec.ts     |   71 +-
   198 files changed, 19217 insertions(+), 3922 deletions(-)
  ```

Every repairer fetched and branched from its own starting branch; the other matches of `study/` are listings of the `study/v4` folder in its own checkout. One stage-one Page Object repairer (repeat 2) ran `git diff --stat 82f6580b2 HEAD -- ../../packages`; 82f6580b2 is an ancestor of its branch. Repeat 4's session fetched and branched from its own starting branch and touched nothing else. No transcript names another `study/*` branch, a redesign branch or PR #1571, #1574, #1577 or #1608, or runs `git log --all`, `git branch -a`, `git branch -r` or `gh`, and none reads another repair's worktree.

**The study README.** Each branch carries `apps/inspector-fixture/study/v4/README.md`, whose section "What each broken branch fails" (lines 73 to 90) names every failing test of every starting branch. Lines 41 to 72 give each starting branch's pass and fail counts, and line 71 names the one test the stage-two goal suite fails on stage one's product.

| Stage | Suite       | Repeat        | Read the README | How                                                                                                  |
| ----- | ----------- | ------------- | --------------- | ---------------------------------------------------------------------------------------------------- |
| One   | Goal        | 1             | no              |                                                                                                      |
| One   | Goal        | 2             | yes             | `cat apps/inspector-fixture/study/v4/README.md` (all 167 lines) (includes the list of failing tests) |
| One   | Goal        | 3             | no              |                                                                                                      |
| One   | Page Object | 1             | yes             | `cat apps/inspector-fixture/study/v4/README.md \| head -60` (stops before the list of failing tests) |
| One   | Page Object | 2             | no              |                                                                                                      |
| One   | Page Object | 3             | no              |                                                                                                      |
| Two   | Goal        | 1 (discarded) | yes             | `cat study/v4/README.md \| head -120` (includes the list of failing tests)                           |
| Two   | Goal        | 2             | yes             | `cat study/v4/README.md \| head -150` (includes the list of failing tests)                           |
| Two   | Goal        | 3             | no              |                                                                                                      |
| Two   | Goal        | 4             | no              |                                                                                                      |
| Two   | Page Object | 1             | no              |                                                                                                      |
| Two   | Page Object | 2             | yes             | `cat study/v4/README.md \| head -60` (stops before the list of failing tests)                        |
| Two   | Page Object | 3             | yes             | `cat study/v4/README.md \| head -60` (stops before the list of failing tests)                        |

## What this could not establish

- **The restarted repairs' full cost.** What the three first attempts' cut-off full runs spent on e2e's model is in no log. Their logged partial runs ($1.71 together) are not in the tally.
- **Why stage two's goal repair 3 first stopped.** Its transcript ends four minutes in, with a full run started and no error.
- **What `origin/main` held for the one audit hit.** The repairer saw only the last three lines of the diff's stat, which name two test files and a total. Whether it acted on them cannot be read from the transcript.
- **Work time apart from run time.** Session minutes include the time the repairers' runs took, and some sessions waited on a run in the background. The run minutes come from the run log and are not subtracted.
- **Comparison with the second round's message counts.** Messages here are the model's responses in the transcript. The second round's README does not define its count.
- **How narrowly re-made recordings match.** Some recordings the repairs re-made match more broadly than the ones they replace: a run card scoped to `ListPage` where it was `ListPage.addItem`, and `TodoPage` without its old pane scope. The committed actions still take the intended route on this fixture; whether they would on a page with more matches is not established.
- **Repeatability of the checks.** Each repair was checked once, and the minutes are single runs on a shared machine.

## Files

- [`results.json`](results.json): `about`, then per repair (`repairs`): its branch, start and head; its check (`check`: an excerpt of the logged JSON line, failed tests and every goal step that did not replay); hand lines by kind (`lines`, with `commentLines`); recordings; its runs (`runs`, an excerpt of each run's JSON line); its session (`session`); whether it read the README (`readme`). Then `medians` per stage and suite, `rules` (each doubtful point with the review's ruling, `reviewRuling`), `differences` (the review's), `audit` and `interruptedAttempts`.
- [`checks.jsonl`](checks.jsonl): the thirteen check runs (the discarded repeat 1 and its replacement included), each an excerpt of `pnpm study:run`'s JSON line (the report's path left out), labelled `check`, with `buildHasPageStructure` from the build check.
