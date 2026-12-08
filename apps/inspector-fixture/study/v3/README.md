# Study v3: arm 3 on the calls-pass patch

## What this round is

Arm 3 alone, goals with Page Object Tools, re-measured on the patch where a replayed step made only of recorded Page Object calls passes when its calls ran: nothing on the screen decides it, as where a test calls the Page Object itself (`packages/e2e-tools/README.md` on the branch `study/v3/baseline`). Three repairs per stage, from the same broken branches as the second round plus that patch. Arm 1, arm 2 and Playwright keep the second round's numbers ([`../v2/results/README.md`](../v2/results/README.md)).

## Starting points

- `study/v3/baseline`: `09a712aa4` as measured; its later commits change only `packages/e2e-tools/README.md`.
- `study/v3/stage-1/broken`: `70022ccc3`
- `study/v3/stage-2/broken`: `842634243`

## The six repairs

- `study/v3/stage-1/arm3-r1`: `c6e51a32f`
- `study/v3/stage-1/arm3-r2`: `fca5de46f`
- `study/v3/stage-1/arm3-r3`: `9ad7a93da`
- `study/v3/stage-2/arm3-r1`: `827a517c6`
- `study/v3/stage-2/arm3-r2`: `97591604b`
- `study/v3/stage-2/arm3-r3`: `0d8123029`

## Medians

Median of the three repeats, with the range in brackets.

| Stage | Failing before | Time, min        | Of that, agent work | Re-recording    | Agent tokens | Total               | Changed lines |
| ----- | -------------- | ---------------- | ------------------- | --------------- | ------------ | ------------------- | ------------- |
| One   | 4 of 50        | 7.4 (7.0–8.7)    | 3.6                 | none, 0 steps   | $1.77        | $1.77 ($1.51–$2.18) | 48            |
| Two   | 10 of 48       | 14.3 (12.9–16.5) | 7.4                 | $0.84, 20 steps | $2.33        | $3.17 ($3.07–$3.22) | 230           |

- Failing before: the tests the broken branch fails, of those not set aside. In stage two the moved `snapshot` test, which has no recording on its new page, is not counted: it needs the model to record it, not a repair ([`breakage.json`](breakage.json)).
- Re-recording: e2e's model spend and the goal steps that reached the model while the repairer ran its suite.
- In stage one, repeat 2, the session's transcript goes on 25 minutes after the repairer's report, because two watchers it had armed expired and woke it for two one-line replies. Its time is counted to its report: 8.7 minutes.

## How the numbers were produced

As the second round's [README](../v2/results/README.md) describes, with the same prices for the repair agent's tokens. `results/` holds the brief each repairer worked from, the confirming run of each repair (`confirm.jsonl`, all six passed with every goal step replayed and no model call) and one row per repair (`results.json`), with the second round's fields less `usedRefreshSwitch`, which this patch removed, and with `healedFallbacks`, the recordings of the repair that hold a healed fallback: none.

In stage two, repeat 1, `lines.twins` also counts 22 lines of `tests/e2e/appView.ts`, a shared e2e helper the repairer changed, which is neither a twin nor a Page Object.

## Breakage

[`breakage.json`](breakage.json) gives each form's breakage per test for both stages. Its arm 3 entries without the end-screen check were measured on the patch's first commit and re-run on the final patch, at the broken branches' heads above: the same counts and the same failing tests, so they name those heads.
