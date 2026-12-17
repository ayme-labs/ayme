# ayme conventions

- To run ayme in a state, inside Devbox: `pnpm install --frozen-lockfile`, then
  build the `ayme` command with
  `pnpm exec turbo run build --filter='@ayme-dev/cli...' --concurrency=50%`,
  then run it in a fixture app, such as `pnpm -C apps/inspector-fixture ayme`.
  Rebuild after switching states: the command runs the packages' built output.

## Product surfaces

- Keep `ayme/product-surfaces/surfaces.ts` to plain literal values: type-only
  imports and the exported `consumers` and `surfaces` constants. Write no
  computed values, spreads, function calls or other statements. Another tool
  reads this file as text without running it.
- Post and edit the product surface review with `gh pr comment`: `--attach`
  attaches images and recordings, and `--edit-last` edits only your last
  comment on the pull request. A patch through `gh api` edits any comment but
  cannot attach.
