# Arm 2: Page Objects, breakage

`pnpm study:run arm2 --workers 1 --retries 0`: 46 passed, 4 failed, 4 skipped (the dogfood tests), 194 s.

The suite's own Page Objects (`tests/e2e/pom/Inspector.ts`) read the panel by the labels and marks stage one changed.

## The Tools lens's groups and marks

- `toolsLens` › the Tools lens lists every live tool of the page: `ToolsLens.listed()` reads nothing (`expected [] to equal ["ListPage.addItem", …]`): the groups it reads by label were regrouped and renamed.
- `toolsLens` › with the inspector option on › the page's own Peek lists under Peek tools, and its tool page reads it: `listed()["Peek tools"]` is `undefined`, same cause.
- `toolsLens` › connected to an agent › each tool's page shows the description, schema and destructive mark an agent gets: `ToolsLens.markedDestructive("ListPage.clear")` is `false` (`tests/toolsLens.e2e.ts:99`): the list no longer shows the destructive mark it reads.

## The Model lens's "Members"

- `modelLens` › clicking a member selects it: the page highlights it solid and the panel shows it: times out after 30 s clicking `getByRole("region", name: "Members") >> getByLabel("newItemInput")` (`tests/e2e/tab.ts:79`); the selected object's section is now `region "Children"`.
