# Study v2: results

## What was measured

How much it takes to repair a test suite after an app's UI changes, in four forms of one suite of the Inspector fixture, after each of two stages of the Inspector redesign, with three independent repairs per form and stage: 24 repairs.

- The four forms: arm 2, e2e tests through Page Objects (`tests/*.e2e.ts`, `tests/e2e/pom/`); arm 1, the same tests with every panel action an agent goal (`tests/goals/*.goal.ts`); arm 3, those goal tests with arm 2's Page Objects as the agent's tools; and the Playwright suite (`tests/*.spec.ts`) through the Inspector's own Page Objects (`packages/inspector/testing`).
- One test list in every form: 54 tests in stage one and 52 in stage two, which removed two, with the 4 dogfood tests set aside in every form. The Playwright-only specs are not run.
- Every form starts from broken Page Objects and heals them itself, each repair its own copy on its own branch: `tests/e2e/pom/` in arms 1 to 3 (arm 3's agent also gets them as tools), `packages/inspector/testing/` in Playwright.
- Claude Sonnet 5.5 is both e2e's goal agent and the repairer.
- A repairer worked until one full run of its own suite passed, and stopped there. `confirm.jsonl` is the one run made afterwards by the coordinator for each repair, the goal forms replaying with `AYME_E2E_CACHE=read-only` and `--strict-cache`. All 24 passed, and every goal step replayed with no model call.
- The repair agent's token cost is priced per million tokens at input $2, output $10, 1-hour cache write $4 and cache read $0.10 (Claude Sonnet 5.5, first-party API, as published on 2026-12-07). The repairs ran on a subscription, so these are API-rate equivalents. e2e's model spend is e2e's own estimate.

## The files

- `briefs/`: the brief each repairer worked from, one file per repair, named `s<stage>-<form>-r<repeat>.md`.
- `confirm.jsonl`: the 24 confirming runs, one line each in `pnpm study:run`'s shape, with `session` naming the repair (`s1-arm3-r2`).
- `results.json`: one row per repair, with these fields:
  - `stage`, `form`, `rep`: the cell and the repeat.
  - `branch`, `head`: the repair's branch and its head.
  - `wallMin`: the repair's minutes, `runMin` plus `workMin`.
  - `runMin`: minutes spent in suite runs.
  - `workMin`: minutes of the repair agent's own work, between runs.
  - `runs`: the suite runs the repairer made, full or of some files.
  - `modelCost`, `modelCalls`: e2e's model spend estimate and model calls over those runs.
  - `agentCost`: the repair agent's tokens at the prices above.
  - `totalCost`: `modelCost` plus `agentCost`.
  - `tokens`: the repair agent's input, output, cache-read and cache-write tokens.
  - `messages`: the repair agent's messages in its session.
  - `lines`: lines added plus removed against the stage's broken branch, by kind: `pageObjects` (`tests/e2e/pom/`, or `packages/inspector/testing/` for Playwright), `ownTests` (the form's own test files), `twins` (the other side of the goal mirror, which the mirror check makes a change follow), `toolTable` (`tests/e2e/tools/`).
  - `linesTotal`: the sum of `lines`; recordings and the run log are not counted.
  - `recordings`: recording files changed under `.e2e/`.
  - `usedRefreshSwitch`: whether the repairer set `AYME_E2E_REFRESH_AFTER_PO_CHANGE`.

Two rows need a word:

- Stage one, arm 1, repeat 1 holds one run that is in no `runs.jsonl`: the repairer cut off its first full run after 10 minutes, before the logger wrote its line. Its 600 s, about $0.74 and 24 model calls come from that repairer's own report and are included in the row.
- Stage one, arm 3, repeat 1 is the only repair that used the refresh switch.

## Medians and ranges

Each cell is the median of the three repeats, with the lowest and highest in brackets.

| Stage | Form                                | Total minutes    | Agent-work minutes | e2e model spend     | Agent-token cost    | Total cost          | Changed lines |
| ----- | ----------------------------------- | ---------------- | ------------------ | ------------------- | ------------------- | ------------------- | ------------- |
| 1     | Arm 2: e2e with Page Objects        | 6.1 (6.0–6.7)    | 3.4 (3.3–3.7)      | $0.00 ($0.00–$0.00) | $1.63 ($1.26–$1.80) | $1.63 ($1.26–$1.80) | 45 (44–51)    |
| 1     | Arm 1: plain goals                  | 23.2 (22.5–25.0) | 3.6 (3.5–3.9)      | $1.52 ($1.52–$1.54) | $1.47 ($1.42–$1.51) | $2.99 ($2.94–$3.05) | 44 (32–45)    |
| 1     | Arm 3: goals with Page Object Tools | 22.4 (8.1–23.9)  | 4.3 (4.2–6.2)      | $1.64 ($0.00–$1.64) | $1.83 ($1.43–$2.44) | $3.47 ($1.43–$4.07) | 53 (30–54)    |
| 1     | Playwright                          | 6.1 (5.9–6.3)    | 3.2 (2.6–3.5)      | $0.00 ($0.00–$0.00) | $1.56 ($1.53–$1.76) | $1.56 ($1.53–$1.76) | 63 (51–73)    |
| 2     | Arm 2: e2e with Page Objects        | 5.7 (5.4–6.0)    | 4.1 (4.1–4.4)      | $0.00 ($0.00–$0.00) | $1.63 ($1.52–$1.89) | $1.63 ($1.52–$1.89) | 227 (223–240) |
| 2     | Arm 1: plain goals                  | 25.2 (22.9–26.2) | 5.1 (4.6–6.0)      | $2.12 ($2.12–$2.12) | $1.89 ($1.86–$2.35) | $4.01 ($3.98–$4.47) | 215 (170–216) |
| 2     | Arm 3: goals with Page Object Tools | 20.1 (16.4–21.0) | 8.2 (5.6–9.9)      | $1.40 ($1.39–$1.49) | $2.30 ($1.98–$2.72) | $3.79 ($3.37–$4.12) | 274 (203–323) |
| 2     | Playwright                          | 7.6 (6.4–7.9)    | 3.6 (3.6–3.9)      | $0.00 ($0.00–$0.00) | $1.26 ($1.16–$1.47) | $1.26 ($1.16–$1.47) | 232 (223–232) |

## The 24 repairs

- `study/v2/stage-1/arm2-r1`: `eb835af0d`
- `study/v2/stage-1/arm2-r2`: `49d8da370`
- `study/v2/stage-1/arm2-r3`: `019110a78`
- `study/v2/stage-1/arm1-r1`: `104c173ed`
- `study/v2/stage-1/arm1-r2`: `ed09960b2`
- `study/v2/stage-1/arm1-r3`: `7480e1165`
- `study/v2/stage-1/arm3-r1`: `52e3380e4`
- `study/v2/stage-1/arm3-r2`: `faf5aa54f`
- `study/v2/stage-1/arm3-r3`: `440ecf6ec`
- `study/v2/stage-1/pw-r1`: `79d8ea72d`
- `study/v2/stage-1/pw-r2`: `211205cd8`
- `study/v2/stage-1/pw-r3`: `c9c39c5d1`
- `study/v2/stage-2/arm2-r1`: `63ece1cea`
- `study/v2/stage-2/arm2-r2`: `d57d792c3`
- `study/v2/stage-2/arm2-r3`: `19593a5d1`
- `study/v2/stage-2/arm1-r1`: `21853b55e`
- `study/v2/stage-2/arm1-r2`: `5c01f1f6d`
- `study/v2/stage-2/arm1-r3`: `354359964`
- `study/v2/stage-2/arm3-r1`: `3bb7479f8`
- `study/v2/stage-2/arm3-r2`: `088715f9f`
- `study/v2/stage-2/arm3-r3`: `0a919fd1d`
- `study/v2/stage-2/pw-r1`: `611b05e27`
- `study/v2/stage-2/pw-r2`: `e38627850`
- `study/v2/stage-2/pw-r3`: `e37cd1bf3`

## Where the rest is

- `study/v2/baseline`: the suite before the redesign, with the one test list; every form passes it.
- `study/v2/stage-1/broken`, `study/v2/stage-2/broken`: each stage's starting point, from which all of that stage's repairs branched.
- `study/v2/stage-1/results`, `study/v2/stage-2/results`: what each stage broke in each form, nothing repaired, in `apps/inspector-fixture/study/v2/stage-<n>/breakage/README.md`.
