# Releasing

Maintainer instructions for releasing ayme. [`release-please-config.json`](../release-please-config.json) sets how the packages are versioned. The [Release Please docs](https://github.com/googleapis/release-please#readme) explain its options.

## Release

Release Please opens or updates the release pull request when `main` has changes to release. The [branching skill](../.agents/skills/branching/SKILL.md) says how a change reaches `main`, and what follows the release on `dev`. Merge it soon after the change it releases reaches `main`: the docs site, the playground and the consumer skills follow `main` at once, so until npm has the new version they describe one users cannot install.

1. Review the version and the changelogs in the release pull request. Every package's changelog lists every entry of the release, whichever package it touched, because the release reaches `main` as one commit that touches them all; keep it so until a reader is misled by a package's changelog.
2. Approve the CI run GitHub holds on the release pull request, with **Approve and run** on its checks or on the run in the Actions tab. If no run appears, close the pull request and reopen it to create one.
3. Merge it.

Merging runs [`.github/workflows/release.yml`](../.github/workflows/release.yml) again. Release Please creates a tag and a GitHub release for every component in the linked group. The workflow then builds that commit and runs the packed-consumer check (`pnpm --filter @ayme-dev/ayme test:package`), which keeps the public tarballs. It uploads exactly those tarballs as the `packages` artifact, and the publish job hands them to [`scripts/publish-packages.mjs`](../scripts/publish-packages.mjs), which publishes them through npm trusted publishing, with no npm token. A failing check stops the run before anything is published. After the publish job passes, npm can take several minutes to show every package's new version, so a check made right then may report them missing.

## `next` builds of `dev`

Every night [`.github/workflows/release.yml`](../.github/workflows/release.yml) builds `dev` too, not on every merge, so npm lists about one `next` version a day rather than one per merge. It runs in that workflow so the trusted publishers need no second entry; its `schedule` sets the hour. It skips Release Please and stamps every package of the linked group with the version [`scripts/next-version.mjs`](../scripts/next-version.mjs) computes, such as `0.5.1-next.<n>` after 0.5.0, with `<n>` the run number. It then builds, packs and checks the packages as a release does, and the publish job publishes them under the dist-tag `next`, so `latest` stays on the last release. When `next` already holds a build of the same commit, it publishes nothing, so a night with no merge adds no version. GitHub emails a failed nightly run only to whoever last edited its `schedule`.

To publish `dev` before the night's run, such as a fix someone is waiting to try:

```sh
gh workflow run release.yml --ref dev -f publish=true
```

After a release, `next` keeps the last build of `dev`, older than `latest`, until `main` is brought back into `dev`: the next nightly run then publishes a build of the patch after the new release.

A failed `next` build blocks nothing, and the next night's run publishes a newer build. A rerun publishes only while `next` names no later build: npm moves `next` to whatever a publish names, so a late rerun would point `next` back at an older build, or at different builds for different packages, which the `ayme` command refuses to run together.

## Dry run

Run the workflow on any branch to get the `packages` artifact, which holds the tarballs a release would publish:

```sh
gh workflow run release.yml --ref <branch>
```

Such a run skips Release Please and publishes nothing, unless it asks to publish `dev` [as above](#next-builds-of-dev). Add `-f next=true` to stamp the packages with a `next` version first, as the nightly run does. GitHub only dispatches a workflow that exists on the default branch, but the run may target any branch.

To produce and check the same tarballs locally:

```sh
pnpm exec turbo run build --filter='./packages/*'
AYME_PACKED_DIR=/tmp/ayme-release pnpm --filter @ayme-dev/ayme test:package
```

The tarballs stay in `AYME_PACKED_DIR`, which must name an empty or absent directory.

## First publish

This section is a one-time bootstrap for each public package. Trusted publishing cannot create a package, so its first version goes to npm by hand.

Before the first release, turn on **Allow GitHub Actions to create and approve pull requests** in the repository's Actions settings; without it the workflow token cannot open the release pull request.

1. Merge the first release pull request. The publish job of the run that follows fails, because npm does not know the packages yet.
2. Download the tarballs that run verified, and publish each by hand in the order the publish job would use, `@ayme-dev/ayme` first and the rest by name:

   ```sh
   gh run download <run-id> --name packages --dir /tmp/ayme-first-release
   npm publish /tmp/ayme-first-release/<tarball> --access public
   ```

3. In each package's settings on npmjs.com, add a trusted publisher: GitHub owner `ayme-labs`, repository `ayme`, workflow `release.yml`, with **Allow npm publish** turned on under its allowed actions. npm's default allows only `npm stage publish`, and with that the next release's publish job fails.
4. Rerun the failed job, as below. It skips the published versions and passes. That proves the workflow but not the trusted publishers, since nothing was published through them.
5. Within two days of step 3, cut a real release through the workflow: the next version, from any `fix` or `feat` commit. npm [expires a new trusted publisher](https://docs.npmjs.com/trusted-publishers#trusted-publisher-configuration-expiry) that has no successful publish after two days; an expired one has to be deleted and created again.

Provenance requires each manifest's `repository` to name this repository; the packed-consumer check asserts it.

## Rerun after a failure

Fix the cause and use **Re-run failed jobs** on the same workflow run. Re-running all jobs does not work: Release Please then finds no new release, so the publish job is skipped. The publish script skips each version the registry already has and publishes the rest, so a publish that failed partway finishes from where it stopped.

If the fix changes repository code, merge it and release the next version instead; a rerun builds the tagged commit.

## Adding a package

Add a release component under `packages` and in the linked group's `components` in [`release-please-config.json`](../release-please-config.json), and seed it at the group's current version in [`.release-please-manifest.json`](../.release-please-manifest.json). [`scripts/release-config.test.mjs`](../scripts/release-config.test.mjs) checks which packages join the group.

A public package needs the [first publish](#first-publish) steps; until they are done, every `next` build fails at it. A bundled private package joins so a fix or feature in its code can ship in the public packages that bundle it. It keeps `"private": true` and gets its own GitHub release notes.

## A package that is built but held back

A package planned for its own npm release can be built, packed and checked while it is held back. [`HELD_BACK` in the release configuration test](../scripts/release-config.test.mjs) keeps it private and outside the linked group, so Release Please creates no tag or GitHub release for it. The packed-consumer check still packs it, installs it in a clean project and checks it, and keeps its tarball out of `AYME_PACKED_DIR`, so the release never publishes it. No package is held back now. The steps below released `@ayme-dev/cli`, the Recorder's command line, for the first time from this repository.

To release a held-back package, change each of these in one pull request:

1. `packages/cli/package.json`: delete `"private": true`. Set `version` to the version its first release starts from; the maintainer chooses it (join the linked group at its current version, keep its own version track, or force a first version with `release-as`).
2. `release-please-config.json`: add `"packages/cli": { "component": "cli" }` under `packages`, and `"cli"` to the linked group's `components` in alphabetical order. If the package keeps its own version track, leave it out of the group, and change `scripts/publish-packages.mjs` and the `version` output of `release.yml`, which assume one version for every tarball.
3. `.release-please-manifest.json`: add `"packages/cli"` at the `version` from step 1.
4. `scripts/release-config.test.mjs`: remove `"packages/cli"` from `HELD_BACK`.
5. `packages/cli/README.md`: the docs check starts to apply to it, since it is the package's page on npm.
6. `ARCHITECTURE.md` and `ARCHITECTURE.html`: where they call the CLI private, say it is published, in the same pull request.

`packages/ayme/src/packedConsumer.package.test.ts` needs no change: it lists `cli` in `PACKED_PACKAGES` and treats a private package in that list as held back, so the CLI's tarball then goes into `AYME_PACKED_DIR` with the rest.

`@ayme-dev/cli` is already on npm, so the [first publish](#first-publish) bootstrap does not apply, but its package settings on npmjs.com still need a trusted publisher for `release.yml`, added before the change reaches `dev`, whose next nightly run, or a manual publish, publishes it under `next`. The publish script skips a version the registry already has, so a first version that npm holds is skipped without an error.
