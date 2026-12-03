# Page Object study: baselines

The "before" of the Page Object study (the [fixture's README](../../README.md)): each arm's suite on the Inspector before the redesign. Each cell is the range over the arm's three runs; each run's totals and exceptions are in `<arm>.json`.

No arm is measured yet: measure each arm with the commands below.

## Measuring an arm

```sh
pnpm study:baseline arm1 --cache-from <a checkout>/apps/inspector-fixture/.e2e/goals-cache
pnpm study:baseline arm2
pnpm study:baseline arm3 --cache-from <a checkout>/apps/inspector-fixture/.e2e/goals-tools-cache
pnpm study:baseline render   # this page again, from the arms' files
```

Run it on your own machine from a committed tree, one arm at a time with nothing else running; a goal arm's hand-offs use this machine's Claude login. It builds the packages the fixture serves, warms one fixture server, runs the arm's own script three times on it, and saves the arm's file only when all three runs completed on one commit with the same recordings. The recordings are not in git (`.e2e/` is ignored): `--cache-from` copies them in and saves their digest and where they were made. Each run's full e2e report stays on the machine that ran it, at `.e2e/study/<arm>/<time>/run-<n>/report.json`, and is not published. [The script](../../scripts/study-baseline.mjs) holds each guard's reason.

## The tests every arm has

| Arm | Tests passed | Summed test time | Goal steps | Replayed, no model call | Model answered | Unaccounted | Tokens | e2e's cost estimate |
| --- | ------------ | ---------------- | ---------- | ----------------------- | -------------- | ----------- | ------ | ------------------- |

- Tokens are input plus output, prompt-cache reads and writes included. e2e's cost estimate is its own, from the same usage.
- Unaccounted: a goal step that neither replayed nor passed with the model, so its usage cannot be told.
- Every arm ran with one worker and no retries, so this is a serial comparison. The default test timeout is 30 s in arm 2 and 900 s in the goal arms ([e2e.config.ts](../../e2e.config.ts), [e2e.goals.config.ts](../../e2e.goals.config.ts)).

## Arm 2's other tests

The tests with no action to turn into a goal (`LEFT_OUT` in [the mirror check](../../scripts/check-goal-mirror.mjs)).

Not measured yet.

## Whole runs

Command wall time is the arm's script from start to exit, every test of the arm included.

| Arm | Command wall time | Commit | Recordings | Copied from |
| --- | ----------------- | ------ | ---------- | ----------- |

## Goal steps not replayed

By test and line, with e2e's reason, the runs each was in and its usage there.

## Tests that did not pass

None.
