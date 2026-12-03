---
name: branching
description: >
  How a change moves between `dev` and `main` in this repository. Use when
  opening or merging a pull request, releasing `dev`, shipping a fix to the
  released version, or bringing `main` back into `dev`.
---

# Branching

`dev` holds integrated work and `main` holds what is released: npm, the docs
site, the playground and the consumer skills all follow `main`, so a change
reaches users when it reaches `main`.
[ADR-0067](../../../docs/adr/0067-main-holds-only-what-is-released-and-work-is-integrated-on-dev.md)
records why.

Every change moves by pull request, and Ábel merges each one into `main`: that merge is what users get.

## A change

Open the pull request against `dev` and squash-merge it: its title becomes the one commit on `dev`, and later its line in the changelog.

## Release `dev`

1. Bring `main` back into `dev` [as below](#bring-main-back-into-dev) when `git merge-base --is-ancestor origin/main origin/dev` fails: the release pull request then shows only what `main` lacks.
2. List the changes that wait, from the commit of `dev` the last release took:

   ```sh
   last=$(gh pr list --base main --head dev --state merged --limit 1 --json headRefOid --jq '.[0].headRefOid // empty')
   git log --first-parent --no-merges --reverse --format=%s "${last:-origin/main}..origin/dev"
   ```

3. Open a pull request from `dev` into `main` whose description holds every line of that list, unchanged, in this block:

   ```text
   BEGIN_COMMIT_OVERRIDE
   fix(recorder): record a press the page acts on with no click after it (#1555)
   feat!: the ayme command runs a project's Page Objects in Node beside the browser automation (#1506)
   END_COMMIT_OVERRIDE
   ```

   The pull request is squashed into one commit, so Release Please reads its changelog entries and the version bump from the block. [release-notes.yml](../../../.github/workflows/release-notes.yml) fails the pull request without it.

4. Squash-merge it, then release as [docs/releasing.md](../../../docs/releasing.md#release) describes.
5. Bring `main` back into `dev`.

## A fix for the released version

When `dev` holds a change that must wait, branch from `origin/main`, open the pull request against `main` and squash-merge it. Release it, then bring `main` back into `dev`.

A fix that needs a change still waiting on `dev` goes to `dev` and ships with the next release of `dev`.

## Bring `main` back into `dev`

After every merge into `main`, the release pull request included, open a pull request from `main` into `dev` and merge it with **Create a merge commit** (`gh pr merge --merge`): a squash or a rebase gives `main`'s commits new ids on `dev`, so the next release pull request would show them again.

On a conflict, merge `origin/main` into a branch cut from `origin/dev`, resolve it there, and merge that branch into `dev` the same way.
