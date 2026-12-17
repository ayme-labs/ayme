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
- Show the review's page as the pull request's artifact named
  `Product surface review`, published with
  `gh pr-artifact publish <pr> 'review.html#Product surface review' --commit <sha>`
  from the `github/gh-pr-artifact` extension, with the commit the review
  reviewed, since without it the page goes on the pull request's newest commit.
  Publishing it again under the same name makes a new version. Readers find it under the pull
  request's Artifacts tab once they turn on GitHub's preview of pull request
  artifacts.
- End the page's `about` with "Links open with ⌘-click or Ctrl-click: GitHub's
  preview blocks a plain click.", because a plain click on a link to another
  page does nothing in GitHub's artifact preview.
