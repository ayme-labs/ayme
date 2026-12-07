Act as the implementation sub-agent for this task.

You are repairing one end-to-end test suite after a UI change, in the public repo `ayme-labs/ayme`. Your work is measured: it is one of several repairs in a study that compares what it takes to get a suite trustworthy again with four test methods. Do the work yourself; start no sub-agents. Read the repo's `AGENTS.md` first, and `apps/inspector-fixture/README.md` for how the suites run, and `packages/e2e-tools/README.md` for how the Page Objects become the agent's tools (project commands run inside Devbox: `devbox run -- <cmd>`).

## Brief

### The situation

`apps/inspector-fixture` holds end-to-end tests of the Ayme Inspector, a panel that shows a page's Page Objects and tools. The same tests exist in four forms:

- Arm 1: goal tests, `tests/goals/*.goal.ts`. Each action is an `agent.act` goal that an agent carries out; a recording of each goal's steps is committed in `.e2e/goals-cache` and replayed without a model. Script: `test:goals`.
- Arm 2: deterministic tests, `tests/*.e2e.ts`, acting through Page Objects in `tests/e2e/pom/`. Script: `e2e`.
- Arm 3: the goal tests again, with the agent given arm 2's Page Objects as tools (`tests/e2e/tools/`); recordings in `.e2e/goals-tools-cache`. Script: `test:goals:tools`.
- Playwright: `tests/*.spec.ts`, acting and reading through the Inspector's own Page Objects in `packages/inspector/testing`. Script: `test:e2e`.

In arms 1 to 3, what a test asserts is read through the Page Objects in `tests/e2e/pom/`; only the actions differ. `scripts/check-goal-mirror.mjs` (part of the fixture's `lint`) enforces that a goal file and its `*.e2e.ts` twin are the same test apart from the actions, and that all four forms hold the same test titles.

The Inspector's UI was then changed. Branch `study/v2/stage-1/broken` (head `83ce9a27b`) is the suite as it was, with the changed Inspector source on top; commit `5114f4dc8` on it is the product change. All four forms passed before it and are broken to some degree now, their Page Objects included.

**Your suite is the goal suite with Page Object Tools (arm 3).** Repair it only.

### What changed in the Inspector, as its pull request describes it

- **Tools lens:** the groups are regrouped and renamed. "Page Object Tools" comes first, with `page_objects` at its top; then "Peek Tools"; then "Custom Tools" and "Browser Tools", where `snapshot` leads and `goal` ends. The "Agent" group is gone; its tools moved as just said. The kind label under a tool's name on its page is capitalised the same way ("Page Object Tool", "Peek Tool").
- **Icons:** action cards and tool rows have no icon any more; each section title keeps one. A destructive tool's row shows no warning sign; the row is described as "Destructive" to assistive technology, and the tool's page keeps its Destructive badge.
- **Presence:** what is on the page carries no mark: no green dot, no "on page" text, no "Live" badge. What is missing is muted, says "Not present" in a tooltip and once in its detail. "Not on page" and "absent" both read "Not present" now. A collection no longer shows "N live". A missing child can be selected.
- **Titles:** an instance's title reads like `ListPage.items[0]: ListItem`, a child Page Object's like `ListPage.archiveDialog: ArchiveDialog`, a tool's like `ListItem.archive`. The class name in the title is a link that opens Model. The `{} ListItem ›` chip and the "page object" text on an instance are gone.
- **Labels removed:** Model's "Page object model" subtitle; the "ref" label beside each instance in the instance picker.
- **"Members" is "Children":** in Model's detail, in search results ("Child"), and on a structure node ("Page object children"). A plain locator child shows no "locator" label.
- **Tooltips:** icon-only buttons show a tooltip instead of a native title, after 500 ms: the theme switch, the layout menu, the collapsed logo, a ref field's pick button, the Copy buttons, the key field's mode switch, the fill order's grip and Undo.
- **An action that is present but cannot run** shows its run card with its reason.

### One change to a test that is already decided

In the test "each tool's page shows the description, schema and destructive mark an agent gets", the check on the tools list becomes: the tool's row is described as "Destructive". The check of the Destructive mark on the tool's page stays as it is. The change is made the same way in every form of that test your lint requires to agree.

Apart from this, no test may change what it checks. A UI text that an existing check reads and that the list above renamed is updated to the new text; that is not a change of what is checked.

### Done means

1. One full run of your suite, `pnpm -C apps/inspector-fixture study:run arm3` with no file filter, passes every test that is not skipped. Stop at the first full run that passes: do not run the suite again to confirm it. The run may call the model and record; commit the recordings it leaves. Afterwards we replay your committed recordings once without the model: a step that does not replay then counts against your repair.
2. The fixture's `lint` (with the mirror check), `typecheck` and `test` pass.
3. Your work is committed and pushed to a new branch `study/v2/stage-1/arm3-r2`, created from `origin/study/v2/stage-1/broken`.

### Rules

- **Run your suite only through `study:run`** (see `scripts/study-run.mjs`; it takes the runner's options and file filters after the form's name). It logs every run to `apps/inspector-fixture/study/v2/stage-1/runs.jsonl`, which is how the cost of this repair is counted. Commit that file with your work. Never delete or edit its lines.
- **The agent's tools and rules:** if you change what the agent is told (`tests/e2e/tools/rules.ts`) or which tools it gets, say so in your report with the reason. This suite's recordings are tied to a digest of the Page Objects' source.
- **Let every run finish.** A run you cut off is not logged, and what it spent is lost to the count. A full run can take longer than a foreground command may: start it in the background and wait for it.
- **Build before the first run.** The fixture serves the built Inspector, and `study:run` does not build it. In your fresh checkout, build the fixture's workspace dependencies from this branch once before you run anything; a run against a build from another branch measures nothing.
- **You may change only** files under `apps/inspector-fixture/tests/` and this suite's recordings under `apps/inspector-fixture/.e2e/goals-tools-cache`. Nothing under `packages/`, no product source, no change to `scripts/`, to the configs, or to the mirror check and its lists.
- **Keep the mirror check green honestly:** if a check changes in one form of a test, the forms the lint compares it with change identically. Test titles stay as they are.
- **Do not weaken a test:** no deleted or loosened assertion, no skipped test, no retry or longer timeout to paper over a failure, no goal reworded to ask for less. The dogfood tests are skipped on this branch on purpose in every form; leave them skipped, changing in them only what the fixture's lint or typecheck requires.
- **The other forms are not part of this.** Do not run `test:goals` (the other goal suite calls a model too), and do not run or repair the Playwright suite. Change a file of another form only where the fixture's lint requires it.
- **Work from this branch alone.** Do not read or fetch any other branch, pull request, issue or thread about this change, in particular `t3/inspector-ui-rework`, `t3/inspector-redesign-restructure`, `t3/e2e-study-after-redesign`, any other `study/*` branch, and PRs #1571, #1574 and #1577. Do not open any commit that is not an ancestor of this branch's head, nor any file at one: commit messages on this branch name the commits the product source was copied from, and those are off limits too. Do not use `git log --all`, `git branch -a` or similar to look around. Other repairs must not inform yours. Your session's commands are audited afterwards, and a repair that looked is discarded.
- **If you cannot go on without a decision that is not yours** (a test seems impossible to keep as it is, a rule here blocks the only fix you see), stop and ask instead of guessing. Each question is counted.
- **The commit hook** typechecks and tests `@ayme-dev/inspector`, whose own tests are stale on this branch on purpose, so that hook job fails. Commit with `LEFTHOOK_EXCLUDE="typecheck and test"` and run the fixture's `lint`, `typecheck` and `test` yourself. Push with a plain `git push origin HEAD:study/v2/stage-1/arm3-r2`; never force-push.
- **The machine is shared:** one worker, no parallel suites, stop every server and process you start. This suite calls Claude Code on this machine's login when a step does not replay; do not spend model calls you don't need (use file filters while you work), and stop and report if the suite's runs together pass $10 by e2e's estimate. If a run's log shows `MODEL_PROVIDER_FAILED` with a usage-limit message, stop and report it; do not count that run.

### Report

- What was broken, grouped by cause, and for each cause what you changed and in which files. What repaired itself when the goals ran with the model, without any edit of yours.
- Every place you were unsure, and what you chose.
- Your runs' lines from `runs.jsonl`, the branch head, and the checks you ran.
