# Inspector fixture

The Inspector's end-to-end tests and the fixture app they run against. It is
private and never published.

The app is a set of plain pages that start the ayme runtime with a real Page
Object and mount the built Inspector. Its Page Objects are compiled by the ayme
Vite plugin, the way an app's are. The tests live here rather than in
`packages/inspector` because the plugin depends on the Inspector.

```
app/         the fixture pages, their startup code and the Vite config
ayme/pom/    the fixture app's Page Objects
tests/            Playwright specs and fixtures
tests/e2e/        the e2e port's fixtures and Page Objects; its tests are tests/*.e2e.ts
tests/e2e/tools/  the Page Object study's third arm: its tool entry and its check
tests/goals/      the goal-driven twins of the *.e2e.ts tests
```

The pages:

- `/`: a list app with its Page Object, and no host styles, so the browser's
  defaults show whether the Inspector's CSS leaks out of its shadow root.
- `/react.html`: the same list app in the host's own React under StrictMode,
  with aggressive global CSS that must not reach the Inspector.
- `/models.html`: a to-do list whose items are child Page Objects.
- `/unpublished.html`: the list app with WebMCP publication off.
- `/late.html`: the list app with the Inspector mounted in demo mode after the
  runtime started with its Page Object.
- `/session.html`: the list app whose runtime session mounts the Inspector
  through its `inspector` option; the tests stop and restart it. With `?demo`,
  the option turns demo mode on.
- `/dogfood.html`: the list app with the Inspector mounted for dogfooding: an
  open shadow root and the Inspector's own Page Object registered, so an agent
  drives the panel through Page Object Tools over WebMCP. The Page lens's Page
  Structure tree and the search results are kept out of the page state, since they
  render that state. `pnpm dev` serves it.

## Running

Run from this directory inside the repository's Devbox shell. `pnpm test:e2e`
tests the built packages, so build first; Turbo's `test:e2e` task does. It runs
Playwright on Chromium against the fixture pages, served on a free port
(`AYME_E2E_PORT_INSPECTOR` overrides it). A test that calls Page Object Tools
as an agent (`connected`) installs the recording WebMCP driver from
`@ayme-dev/webmcp/testing` before the page loads and calls the tools the page
publishes, as an agent in the browser does. The Browser Tools run on the
page's own runtime, as the app runs them. The tests drive the panel
through the Inspector's page objects from `@ayme-dev/inspector/testing`. A
fixture page that fails to start or a runtime that never lists its tools fails
before any test assertion, with its own message. Only the tests that call tools
as an agent, and the test of the Connections popover's WebMCP state, install
that driver.

`pnpm e2e` runs the [e2e](https://e2e.com) port locally, using the same fixture
pages on a port e2e picks. Its tests drive the in-page Inspector through the
Page Objects in [`tests/e2e/pom/`](tests/e2e/pom/) and call published tools
through the e2e adapter of the recording WebMCP driver. CI runs the Playwright
suite through `pnpm test:e2e`.

`pnpm test:goals` runs the goal-driven tests (`tests/goals/**/*.goal.ts`,
with `e2e.goals.config.ts`), e2e's telemetry off: their `*.e2e.ts` twins'
tests, with each Page Object action a goal that Claude Code carries out on
this machine's own login. What may differ from the twin is
[`scripts/check-goal-mirror.mjs`](scripts/check-goal-mirror.mjs)'s to say,
and why moving the pointer is no goal is
[`movePointerTo`](tests/e2e/fixtures.ts)'s. They never run in CI, for the
reason beside the `CI` guard in `e2e.goals.config.ts`. Every test starts
after what the panel shows on its own once the page opens, as
[`settledStart`](tests/e2e/fixtures.ts) says: e2e measures a goal's outcome
from the screen the goal starts on. Each goal's recording is committed, in
`.e2e/goals-cache/`: a run replays it without the model and records what it
lacks, so it needs the login only when a step reaches the model, as a step
that changes no control does on every run, since e2e saves nothing for it.
The committed recordings are of the Inspector as it is, so a run of the
suite as committed replays every goal without the model, on each goal arm's
own port (47311 for `test:goals`, 47312 for `test:goals:tools`). On another
port, set with `AYME_E2E_APP_PORT`, the step whose end screen shows the port
records again; two runs of one goal arm at once collide on its port.
`pnpm lint` also runs the mirror check (alone: `pnpm check:goal-mirror`), and
`pnpm test` runs its own tests.

The same goal files are the Page Object study's third arm, with the e2e
suite's Page Objects as tools: `pnpm test:goals:tools`, with its model-free
runs and what keeps the arms apart in
[`@ayme-dev/e2e-tools`](../../packages/e2e-tools/README.md).

The study's baselines, each arm's numbers before the Inspector's redesign,
and the one command per arm that measures them are in
[`study/baseline/`](study/baseline/README.md).
`pnpm study:run <arm1|arm2|arm3|pw> [options and files]` runs one arm's own
script, the Playwright suite as `pw`, and appends the run's totals to the log
[`scripts/study-run.mjs`](scripts/study-run.mjs) names, so every run of a
step is counted. The other `study/` folders:

- `stage-1/`, `stage-2/`: what each stage of the redesign broke, per arm
  (`breakage/`), and every run of the repairs (`runs.jsonl`).
- `join/`: the runs that joined the four repairs on the redesign.
- `new-tests/`: the runs that added the Page lens tests (`tests/pageLens.*`).

Known costs of keeping the goal files to their twins' shape:

- A long test costs more in the agent arms: each tool's page (toolsLens)
  runs a goal per live tool in one agent session.
