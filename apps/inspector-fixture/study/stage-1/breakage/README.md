# Stage 1: breakage

What stage one of the Inspector redesign broke in each arm, measured on `study/stage-1/broken` at `af056b8d5` with nothing repaired. Each arm's own script, one worker, no retries, through `pnpm study:run`; every run's totals are in [`../runs.jsonl`](../runs.jsonl), and each arm's failing tests and their causes are in its own file. The 4 dogfood tests (2 in the goal arms) are set aside on that branch and count as skipped.

| Arm                                            | Run                                   | Passed | Failed | Skipped | Goal steps    | Replayed | Reached the model | Tokens    | e2e's cost estimate | Wall time |
| ---------------------------------------------- | ------------------------------------- | ------ | ------ | ------- | ------------- | -------- | ----------------- | --------- | ------------------- | --------- |
| [Arm 2](arm2.md): Page Objects                 | the suite                             | 46     | 4      | 4       | none          | none     | none              | none      | none                | 194 s     |
| [Arm 1](arm1.md): plain goals                  | replay only                           | 17     | 25     | 2       | 70 of 133 run | 45       | 0                 | 0         | $0.00               | 491 s     |
| [Arm 3](arm3.md): goals with Page Object Tools | replay only                           | 17     | 25     | 2       | 70 of 133 run | 45       | 0                 | 0         | $0.00               | 518 s     |
| Arm 1                                          | model allowed                         | 39     | 3      | 2       | 133           | 86       | 47                | 2,410,883 | $1.56               | 1,023 s   |
| Arm 3                                          | model allowed                         | 39     | 3      | 2       | 133           | 93       | 40                | 2,008,953 | $1.62               | 870 s     |
| Arm 1                                          | replay of what the model run recorded | 39     | 3      | 2       | 133           | 131      | 2                 | 105,706   | $0.09               | 172 s     |
| Arm 3                                          | replay of what the model run recorded | 39     | 3      | 2       | 133           | 131      | 2                 | 128,122   | $0.15               | 174 s     |

- Replay only: the committed recordings, read-only, with `--strict-cache`, so a step whose recording no longer replays fails its test instead of reaching the model, and the steps after it never run.
- Model allowed: the arm's normal script, recording into a scratch copy of its recordings that is not committed; the committed recordings were restored after it. The last two rows replay that scratch copy read-only with `--strict-cache`: e2e still hands a step with no recording at all to the model.
- The goal arms had 140 goal steps in the baselines; 7 of them are the set-aside dogfood tests'.
- Neither goal arm healed itself: with the model, each passes the same 39 tests, and the 3 that still fail fail in the test's own checks, not in a goal.
