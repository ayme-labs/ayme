# Page Object study: baselines

The "before" of the Page Object study (the [fixture's README](../../README.md)): each arm's suite on the Inspector before the redesign. Each cell is the range over the arm's runs; each run's totals and exceptions are in `<arm>.json`.

The suite: 44 test runs that every arm has, and 10 more of arm 2's own, 54 in arm 2.

## Recording the goal arms

A goal arm measures only from recordings committed under `.e2e/goals-cache` (arm 1) and `.e2e/goals-tools-cache` (arm 3); without them its command stops with "holds no committed recordings". Each arm's own script records the goals a run does not replay, with Claude Code on the machine's own login; e2e records no step that changes no control and no route, so such a step reaches the model again on every run, measured runs included:

```sh
pnpm test:goals          # arm 1, into .e2e/goals-cache
pnpm test:goals:tools    # arm 3, into .e2e/goals-tools-cache
git add .e2e/goals-cache .e2e/goals-tools-cache && git commit
```

Arm 2 has no recordings.

## Measuring an arm

```sh
pnpm study:baseline arm1
pnpm study:baseline arm2
pnpm study:baseline arm3
pnpm study:baseline render   # this page again, from the arms' files
```

Run it from `apps/inspector-fixture` in the repository's Devbox shell, on your own machine, from a committed tree, one arm at a time with nothing else running. A goal arm replays its committed recordings read-only; a step that does not replay goes to Claude Code on the machine's own login, so it must be signed in. It builds the packages the fixture serves, warms one fixture server, runs the arm's own script three times on it, and saves the arm's file only when all three runs completed on one commit with the same recordings. Each run's full e2e report stays on the machine that ran it, at `.e2e/study/<arm>/<time>/run-<n>/report.json`, and is not published. [The script](../../scripts/study-baseline.mjs) holds each guard's reason.

## The tests every arm has

| Arm                                 | Tests passed | Summed test time | Goal steps | Replayed, no model call | Reached the model (failed) | Neither | Not replayed (distinct goals) | Tokens          | e2e's cost estimate |
| ----------------------------------- | ------------ | ---------------- | ---------- | ----------------------- | -------------------------- | ------- | ----------------------------- | --------------- | ------------------- |
| Arm 1: plain goals                  | 44 of 44     | 167 s            | 140        | 140                     | 0 (0)                      | 0       | 0 (0)                         | 0               | $0.00               |
| Arm 2: Page Objects                 | 44 of 44     | 143 s–144 s      | none       | none                    | none                       | none    | none                          | none            | none                |
| Arm 3: goals with Page Object Tools | 44 of 44     | 173 s–175 s      | 140        | 139                     | 1 (0)                      | 0       | 1 (1)                         | 107,742–107,811 | $0.05               |

- Reached the model: a goal step e2e's step metrics count a model call for, whatever its outcome; in brackets those whose step failed. Neither: a goal step that did not replay and called no model, such as one that failed before a call.
- Tokens are the provider's input plus output, prompt-cache reads and writes included; cache reads are 92% of them. They are unknown for a run in which a step that reached the model has no provider count (e2e marks such a record `adapter-upper-bound`). e2e's cost estimate is its own; $0.00 where no step called a model.
- Not replayed: the goal steps of these runs that did not replay with no model call, and in brackets the distinct goals among them, a goal's text with its parameters counted once however many tests ran it. A goal whose parameters are only known at run time counts once per use, so the bracket is an upper bound for Arm 3: goals with Page Object Tools.
- Every arm ran with one worker and no retries, so this is a serial comparison. The default test timeout is 30 s in arm 2 and 900 s in the goal arms ([e2e.config.ts](../../e2e.config.ts), [e2e.goals.config.ts](../../e2e.goals.config.ts)).

- Arm 3: goals with Page Object Tools: steps with no recording (no-entry) used 107,784, 107,742, 107,811 tokens in its 3 runs, 100% of its tokens. An attribution within these runs, not an estimate of a run without those steps: they shared an agent session with the arm's other steps.

## Arm 2's other tests

The tests with no action to turn into a goal (`LEFT_OUT` in [the mirror check](../../scripts/check-goal-mirror.mjs)).

| Arm                 | Tests passed | Summed test time |
| ------------------- | ------------ | ---------------- |
| Arm 2: Page Objects | 10 of 10     | 30 s–31 s        |

## Whole runs

Command time is the arm's script from start to exit, every test of the arm included. The load average is the machine's 1-minute load as each run started.

| Arm                                 | Command time | Load average | Commit      | Recordings                                                |
| ----------------------------------- | ------------ | ------------ | ----------- | --------------------------------------------------------- |
| Arm 1: plain goals                  | 169 s        | 2.5–5.2      | `7c45f3303` | `.e2e/goals-cache`, 140 entries, digest `f40b0581e`       |
| Arm 2: Page Objects                 | 174 s–176 s  | 2.4–3.4      | `7c45f3303` | none                                                      |
| Arm 3: goals with Page Object Tools | 180 s–181 s  | 2.5–3.2      | `7c45f3303` | `.e2e/goals-tools-cache`, 139 entries, digest `37081ca22` |

## Goal steps that did not replay

By test and line: e2e's cache outcome and reason (`no-entry`: the recordings hold none for the step; e2e records nothing for a step that changed no control and no route, `no-change` in [When a recording is written](https://e2e.com/docs/cache#when-a-recording-is-written)), the step's outcome, and the runs it was in with their usage.

Arm 1: plain goals:

- none

Arm 3: goals with Page Object Tools:

- runs › press_key presses the key the page receives [chromium], line 250, "set the key to {key}": missed, no-entry, step passed. run 1 (107,784 tokens), run 2 (107,742 tokens), run 3 (107,811 tokens).

## Tests that did not pass

None.
