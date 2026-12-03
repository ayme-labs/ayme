---
status: accepted
---

# `main` holds only what is released, and work is integrated on `dev`

The consumer skills, the docs site, the playground and the links in the published READMEs are all read from `main`, while npm changes only at a release. So `main` holds only what is released: a change is integrated on `dev`, and reaches `main` when it is released. A change can then wait on `dev`, with other work built on it, without its skills and docs reaching users who still run the released packages.

`dev` reaches `main` as one squashed pull request, and a fix for the released version goes to `main` directly. After each, `main` is merged back into `dev`. Release Please still runs on `main`.

## Considered options

- **Keep integrating on `main` and serve the skills and docs from a release tag or branch.** Rejected: the READMEs already on npm name `main`, so only `main` itself can keep them right.
- **Run Release Please on `dev` and move `main` to each released commit.** Rejected: fixing the released version while a change waits on `dev` would need a release branch for each fix, and that has been the common case.
- **Cherry-pick the changes to release onto `main`.** Rejected: every release would copy every change, and what has shipped could only be tracked by pull request number.
- **Keep `dev` a straight line on top of `main`, by fast-forwarding `main` and rebasing `dev`.** Rejected: it needs direct pushes to `main` and force pushes to `dev`, and every change to either goes through a pull request.
- **Merge `dev` into `main` with a merge commit.** Rejected: Release Please reads `main`'s history as a line and skips commits older than the last release, which are the ones that waited.

## Consequences

- A squashed release is one commit, so the release pull request's description lists the changes for the changelog and the version bump.
- `dev` gets a merge commit for every merge into `main`, and its history no longer shows by itself what has shipped.
- A fix that depends on a change waiting on `dev` cannot ship before it.
- Between a merge into `main` and the release that follows it, `main` is ahead of npm.
- A published README names `main` for its skills and docs, so `main` cannot go back to holding unreleased work without breaking the versions already on npm.
- The skills CLI installs from the default branch, `dev`, unless the command names `main`. The READMEs published before this decision do not.
