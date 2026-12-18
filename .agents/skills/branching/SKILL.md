---
name: branching
description: >
  How a change moves between `dev` and `main` in this repository. Use when
  opening or merging a pull request, releasing `dev`, shipping a fix to the
  released version, or bringing `main` back into `dev`.
---

# Branching

`dev` holds integrated work and `main` holds what is released: npm, the docs
site and the consumer skills all follow `main`, so a change reaches users
when it reaches `main`.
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

3. Open a pull request from `dev` into `main` whose description holds every line of that list in this block, each title unchanged:

   ```text
   BEGIN_COMMIT_OVERRIDE
   fix(recorder): record a press the page acts on with no click after it (#1555)
   feat!: the ayme command runs a project's Page Objects in Node beside the browser automation (#1506)
   END_COMMIT_OVERRIDE
   ```

   The pull request is squashed into one commit, so Release Please reads its changelog entries and the version bump from the block. [release-notes.yml](../../../.github/workflows/release-notes.yml) fails the pull request without it.

   A `!` in a title is enough for a breaking change: the changelog shows the title as its note. For a note that says more, give that entry a full message ending in a `BREAKING CHANGE:` footer. [check-release-notes.mjs](../../../scripts/check-release-notes.mjs), run by release-notes.yml, fails the pull request when Release Please would read an entry otherwise than it is written.

   `dev` stays open while the release pull request is: freezing it would hold up every other thread for the length of the review. Each pull request merged into `dev` meanwhile joins the release and restarts its checks, so add its title to the end of the block.

4. Squash-merge it with an empty body, `gh pr merge <number> --squash --subject '<title> (#<number>)' --body ''`: GitHub proposes every commit message of the release as the body, and Release Please reads the block instead. Then release as [docs/releasing.md](../../../docs/releasing.md#release) describes.
5. Bring `main` back into `dev`.

## A fix for the released version

When `dev` holds a change that must wait, branch from `origin/main`, open the pull request against `main` and squash-merge it. Release it, then bring `main` back into `dev`.

A fix that needs a change still waiting on `dev` goes to `dev` and ships with the next release of `dev`.

## Bring `main` back into `dev`

After a merge into `main`, open a pull request from `main` into `dev` and merge it with **Create a merge commit** (`gh pr merge --merge`): a squash or a rebase gives `main`'s commits new ids on `dev`, so the next release pull request would show them again. When Release Please's pull request follows, bring `main` back once, after it.

On a conflict, merge `origin/main` into a branch cut from `origin/dev`, resolve it there, and merge that branch into `dev` the same way. After a release of `dev`, the version files conflict when `dev` added or changed a package: `.release-please-manifest.json` and that package's `package.json` take `main`'s versions. A conflict in a file `dev` changed after the release keeps `dev`'s side, unless a fix made on `main` changed the same lines: keep both changes then, since `dev`'s side alone drops the fix, and the next release would revert it on `main`. Then `git diff origin/main HEAD` shows only what `dev` gained after the release.
