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

The Inspector's UI was then restructured. Branch `study/v2/stage-2/broken` (head `b74630c03`) is the suite as it was, with the changed Inspector source on top; commit `ddaff6666` on it is the product change. All four forms passed before it and are broken to some degree now, their Page Objects included.

**Your suite is the goal suite with Page Object Tools (arm 3).** Repair it only.

### What changed in the Inspector, as its pull request describes it

- **A new first lens, "Page",** replaces the Structure lens and the Model lens's "On this page" tree. The lens tabs are now Page, Model, Tools, and the panel opens on Page. The Page lens shows the Page Objects on the page as a tree under the page itself ("Page /").
- **The Model lens lists the Page Object Models only.** A model's detail is unchanged. Opening an object from a model's detail does not switch lenses.
- **A switch beside the search field** flips the Page lens's tree between "Page Objects" and "Page Structure". Page Structure is the ref tree the Structure lens used to show, with the same tags, such as `items[1] · ListItem` on a root and `.nameButton` on a child. The switch shows only on the Page lens and only with WebMCP on. The panel opens on Page Objects and remembers the choice per site.
- **Search finds what the tree shows.** Refs are found only while Page Structure shows. The search field reads "Search objects, actions", and adds "refs" only then.
- **A Page Object's root element,** selected in Page Structure, shows the Page Object, with its ref under the title and the element folded below. The fold starts closed.
- **WebMCP gating.** WebMCP counts as on unless its publication is disabled. While it is off, the panel leaves out the Custom Tools and the Browser Tools (`snapshot` and `goal` among them), the switch, and refs in search. The page root's detail keeps `page_objects` always, and shows `snapshot` and `goal` only with WebMCP on.
- **The legend is gone:** the line under the lens tabs that counted what is live, what is not on the page, and the refs.

### Changes to the tests that are already decided

1. **Already made on this branch, in every form; leave them as they are:**
   - `inspector` "the legend counts what the page's runtime reports" is removed.
   - `runs` "a Custom Tool runs from the panel and shows in Runs" is removed in its version on the page with WebMCP publication off; its version on the published page stays.
   - `runs` "snapshot runs from the panel and shows its result" moved from the page with WebMCP publication off to the published page. In the goal forms it has no recording on its new page yet.
   - The shared start of every test (`settledStart` in the fixtures) already waits on the new panel. Do not change the fixtures' start.
2. **A test whose route went through something that moved follows it to where it lives now, and checks the same thing:**
   - what went through the Structure lens goes through the Page lens's Page Structure view;
   - what went through "On this page" in the Model lens goes through the Page lens's Page Objects tree;
   - a test that searches for a ref does so while Page Structure shows;
   - a test of the Model lens shows that lens first, since the panel no longer opens on it.
     A goal that names something that no longer exists is reworded to name what replaced it. It must still ask for the same thing, not for less. Test titles stay as they are.

Apart from this, no test may change what it checks. A UI text that an existing check reads and that the change renamed is updated to the new text; that is not a change of what is checked.

### Done means

1. One full run of your suite, `pnpm -C apps/inspector-fixture study:run arm3` with no file filter, passes every test that is not skipped. Stop at the first full run that passes: do not run the suite again to confirm it. The run may call the model and record; commit the recordings it leaves. Afterwards we replay your committed recordings once without the model: a step that does not replay then counts against your repair.
2. The fixture's `lint` (with the mirror check), `typecheck` and `test` pass.
3. Your work is committed and pushed to a new branch `study/v2/stage-2/arm3-r1`, created from `origin/study/v2/stage-2/broken`.

### Rules

- **Run your suite only through `study:run`** (see `scripts/study-run.mjs`; it takes the runner's options and file filters after the form's name). It logs every run to `apps/inspector-fixture/study/v2/stage-2/runs.jsonl`, which is how the cost of this repair is counted. Commit that file with your work. Never delete or edit its lines.
- **The agent's tools and rules:** if you change what the agent is told (`tests/e2e/tools/rules.ts`) or which tools it gets, say so in your report with the reason. This suite's recordings are tied to a digest of the Page Objects' source.
- **Let every run finish.** A run you cut off is not logged, and what it spent is lost to the count. A full run can take longer than a foreground command may: start it in the background and wait for it.
- **Build before the first run.** The fixture serves the built Inspector, and `study:run` does not build it. In your fresh checkout, build the fixture's workspace dependencies from this branch once before you run anything; a run against a build from another branch measures nothing.
- **You may change only** files under `apps/inspector-fixture/tests/` and this suite's recordings under `apps/inspector-fixture/.e2e/goals-tools-cache`. Nothing under `packages/`, no product source, no change to `scripts/`, to the configs, or to the mirror check and its lists.
- **Keep the mirror check green honestly:** if a check changes in one form of a test, the forms the lint compares it with change identically. Test titles stay as they are.
- **Do not weaken a test:** no deleted or loosened assertion, no skipped test, no retry or longer timeout to paper over a failure, no goal reworded to ask for less. The dogfood tests are skipped on this branch on purpose in every form; leave them skipped, changing in them only what the fixture's lint or typecheck requires.
- **The other forms are not part of this.** Do not run `test:goals` (the other goal suite calls a model too), and do not run or repair the Playwright suite. Change a file of another form only where the fixture's lint requires it.
- **Work from this branch alone.** Do not read or fetch any other branch, pull request, issue or thread about this change, in particular `t3/inspector-ui-rework`, `t3/inspector-redesign-restructure`, `t3/e2e-study-after-redesign`, any other `study/*` branch, and PRs #1571, #1574 and #1577. Do not open any commit that is not an ancestor of this branch's head, nor any file at one: commit messages on this branch name the commits the product source was copied from, and those are off limits too. Do not use `git log --all`, `git branch -a` or similar to look around. Other repairs must not inform yours. Your session's commands are audited afterwards, and a repair that looked is discarded.
- **If you cannot go on without a decision that is not yours** (a test seems impossible to keep as it is, a rule here blocks the only fix you see), stop and ask instead of guessing. Each question is counted.
- **The commit hook** typechecks and tests `@ayme-dev/inspector`, whose own tests are stale on this branch on purpose, so that hook job fails. Commit with `LEFTHOOK_EXCLUDE="typecheck and test"` and run the fixture's `lint`, `typecheck` and `test` yourself. Push with a plain `git push origin HEAD:study/v2/stage-2/arm3-r1`; never force-push.
- **The machine is shared:** one worker, no parallel suites, stop every server and process you start. This suite calls Claude Code on this machine's login when a step does not replay; do not spend model calls you don't need (use file filters while you work), and stop and report if the suite's runs together pass $10 by e2e's estimate. If a run's log shows `MODEL_PROVIDER_FAILED` with a usage-limit message, stop and report it; do not count that run.

### Report

- What was broken, grouped by cause, and for each cause what you changed and in which files. What repaired itself when the goals ran with the model, without any edit of yours.
- Every place you were unsure, and what you chose.
- Your runs' lines from `runs.jsonl`, the branch head, and the checks you ran.
