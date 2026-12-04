# Playwright suite: breakage

The fourth case: the Playwright suite (`tests/*.spec.ts`, `pnpm test:e2e`) drives the panel through the Inspector's own Page Objects in `packages/inspector/testing`, which the redesign's author updated while building stage one. Measured on `study/stage-1/pw-broken` at `47e98c301`: `study/stage-1/broken` (`af056b8d5`) plus those Page Objects, taken by path from stage one's frozen commit `1be133375`, and the `pw` arm of `pnpm study:run`. Nothing repaired.

## The Page Objects healed during implementation

What the author changed under `packages/inspector/testing/` for stage one: 6 files, 57 lines added and 47 removed.

| File                      | Added | Removed |
| ------------------------- | ----- | ------- |
| `page-model/pageModel.ts` | 9     | 8       |
| `pom/ModelDetailView.ts`  | 25    | 11      |
| `pom/ModelLens.ts`        | 1     | 1       |
| `pom/NodeView.ts`         | 2     | 2       |
| `pom/ToolPage.ts`         | 6     | 3       |
| `pom/ToolsLens.ts`        | 14    | 22      |

## The run

`pnpm study:run pw --workers 1 --retries 0`: 51 passed, 2 failed, 4 skipped (the dogfood tests, set aside as in the other arms), 301 s. Before stage one the same 57 tests passed 57 of 57 (the last run during the port, on the suite as `study/stage-1/broken`'s base has it).

Both failures are in `toolsLens.spec.ts` and have one cause: the spec still uses `ToolsLens`'s API from before the redesign, which the author changed with the panel.

- `toolsLens` › connected to an agent › each tool's page shows the description, schema and destructive mark an agent gets: `TypeError: inspector.navigator.tools.markedDestructive is not a function` (`tests/toolsLens.spec.ts:79`). The author removed `markedDestructive`, as stage one's Tools lens list no longer shows a destructive mark.
- `toolsLens` › with the inspector option on › the page's own Peek lists under Peek tools, and its tool page reads it: `listed()["Peek tools"]` is `undefined` (`tests/toolsLens.spec.ts:186`). The author's `listed()` keys the groups by stage one's labels, `"Peek Tools"` and so on.

## Typecheck

`pnpm typecheck` fails with the same two, and nothing else:

- `tests/toolsLens.spec.ts(79,46)`: TS2339, `markedDestructive` does not exist on type `ToolsLens`.
- `tests/toolsLens.spec.ts(186,64)`: TS2551, `'Peek tools'` does not exist on type `Partial<Record<ToolGroupLabel, string[]>>`; did you mean `'Peek Tools'`?

Lint (with the goal mirror check) and the fixture's `test` pass.

## A spoiled run

The first `pw` run, at 09:28 UTC on 4 December, is line 8 of [`../runs.jsonl`](../runs.jsonl) (1 passed, 52 failed, 4 skipped). It served a build of the Inspector made from stage two's source: the fixture serves `packages/inspector/dist`, which `pnpm study:run` does not rebuild, and it had last been built for stage two. Every test that opens the panel failed in the shared start waiting for the legend, which stage two removed. Line 9 is the run above, after rebuilding the Inspector from this branch.
