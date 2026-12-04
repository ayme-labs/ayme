# Playwright suite: breakage

The fourth case: the Playwright suite (`tests/*.spec.ts`, `pnpm test:e2e`) drives the panel through the Inspector's own Page Objects in `packages/inspector/testing`, which the redesign's author updated while building stage two. Measured on `study/stage-2/pw-broken` at `ef035a9dd`: `study/stage-2/broken` (`76520cb76`) plus stage one's Playwright repair (`tests/toolsLens.spec.ts` from `study/stage-1/pw`, `de4962a58`), the Page Objects taken by path from stage two's frozen commit `ba723cb1f`, and the `pw` arm of `pnpm study:run`. The fixture's dependencies were built from that branch before the run. Nothing repaired; `settledStart` needed no change.

## The Page Objects healed during implementation

What the author changed under `packages/inspector/testing/` for stage two, against stage one's `1be133375`: 5 files, 154 lines added and 98 removed.

| File                     | Added | Removed |
| ------------------------ | ----- | ------- |
| `index.ts`               | 2     | 1       |
| `pom/ModelDetailView.ts` | 20    | 0       |
| `pom/ModelLens.ts`       | 3     | 86      |
| `pom/Navigator.ts`       | 32    | 11      |
| `pom/PageLens.ts` (new)  | 97    | 0       |

The lens names are now `"Page" | "Model" | "Tools"`; the Page lens's Page Object (`navigator.page`) has the object tree (`object`) and the switch between Page Objects and Page Structure (`showTree`), and `ModelLens` lost its "On this page" tree.

## Typecheck

`pnpm typecheck` fails with 10 errors, in two causes:

- `"Structure"` is no longer a `LensName`, 7 errors (TS2345), each a `navigator.showLens("Structure")`: `detailRuns.spec.ts` lines 12 and 28, `inspector.spec.ts` lines 103 and 132, `structure.spec.ts` lines 9 and 22, and `dogfood.spec.ts` line 119 (the set-aside dogfood spec, which does not run).
- `ModelLens` has no `object`, 3 errors (TS2339): `modelLens.spec.ts` lines 47, 52 and 64.

Playwright strips types without checking them, so every spec file ran.

## The run

`pnpm study:run pw --workers 1 --retries 0`: 41 passed, 10 failed, 4 skipped (the dogfood tests, set aside as in the other arms), 499 s. Of stage one's 57 tests, the decided changes removed 2 and moved 1, so 55 ran.

- The Structure lens is gone, 6 tests: each times out after 30 s in `Navigator.showLens("Structure")`, clicking the Lens group's `button "Structure"`. The same lines the typecheck reports. `detailRuns` › a structure node's Browser tool runs on that node, and Runs shows the run as yours; a checked checkbox reads as checked in its node's What the model sees, as in the page state snapshot gives; `inspector` › the Structure view follows typing and text changes on the page; › connected to an agent › the Inspector's looks at the page leave the agent's view of it alone; `structure` › hovering a structure node highlights it on the page, and selecting it keeps it highlighted; a text field's node offers fill, and a button's does not.
- The "On this page" tree is gone from the Model lens, 2 tests: `TypeError: inspector.navigator.model.object is not a function`, the typecheck's other cause. `modelLens` › hovering a Page Object highlights it dashed on the page, and selecting it highlights it solid; clicking a member selects it: the page highlights it solid and the panel shows it.
- Search lists refs only in the Page Structure view, 1 test: `inspector` › the app's DOM gains no attribute while an element is highlighted times out clicking the search result `button "Add item"`; the panel opens on Page Objects, whose search has no refs. It type-checks.
- The panel opens on the Page lens, not the Model lens, 1 test: `modelLens` › the model list shows every Page Object Model snapshot describes, including those not on the page reads `modelNames()` as `[]` without opening the Model lens. It type-checks.

The first two causes, 8 tests, are the specs still calling the Page Object API from before stage two; the typecheck names every one of their lines. The last two, 2 tests, are behaviour the healed Page Objects cannot absorb for the spec, and only the run shows them. Arm 2 fails 8 of these 10 tests, all but the two "On this page" ones, which its own Page Objects still pass.
