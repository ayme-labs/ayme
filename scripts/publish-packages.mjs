/**
 * Publishes a release's packed tarballs, `@ayme-dev/ayme` first and the rest
 * by name.
 *
 *   node scripts/publish-packages.mjs <directory> <version> [dist-tag]
 *
 * Without a dist-tag, npm moves `latest`.
 * It fails before publishing anything when a tarball is not at `<version>`.
 * A version the registry already has is skipped, so the rerun of a release
 * that failed partway finishes it; any other registry answer fails the run.
 * With a dist-tag, it publishes nothing when the tag already names a later
 * build of `@ayme-dev/ayme`, so a late rerun cannot move the tag back. It also
 * publishes nothing when the tag names, for every package, the same earlier
 * build of the commit `GITHUB_SHA`, so a nightly run of an unchanged `dev`
 * adds no version.
 * Uses only `node:` modules so it runs without `pnpm install`.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const MAIN_PACKAGE = "@ayme-dev/ayme";

const [directory, version, tag] = process.argv.slice(2);
const registry =
  process.env.npm_config_registry ?? "https://registry.npmjs.org";

function readPacked(tarball) {
  const manifest = execFileSync(
    "tar",
    ["-xzOf", tarball, "package/package.json"],
    { encoding: "utf8" }
  );
  return { ...JSON.parse(manifest), tarball };
}

// The other packages depend on the main package, so it goes first.
function inPublishOrder(packages) {
  return packages.toSorted(
    (a, b) =>
      (b.name === MAIN_PACKAGE) - (a.name === MAIN_PACKAGE) ||
      a.name.localeCompare(b.name)
  );
}

async function isPublished({ name, version }) {
  const response = await fetch(
    `${registry}/${name.replace("/", "%2f")}/${version}`
  );
  if (response.status === 404) return false;
  if (response.ok) return true;
  throw new Error(
    `${registry} answered ${response.status} for ${name}@${version}`
  );
}

// The build number a tagged version ends in, `<n>` in `0.5.1-next.<n>`. The
// workflow's run number, so it grows across releases.
const buildOf = (tagged) => Number(tagged.split(".").at(-1));

async function taggedVersion(name) {
  const response = await fetch(
    `${registry}/-/package/${name.replace("/", "%2f")}/dist-tags`
  );
  if (response.status === 404) return undefined;
  if (!response.ok) {
    throw new Error(
      `${registry} answered ${response.status} for the dist-tags of ${name}`
    );
  }
  return (await response.json())[tag];
}

// The commit a version was built from, as its provenance on npm records it;
// undefined when it has none, as a version published by hand.
async function commitOf(name, version) {
  const response = await fetch(
    `${registry}/-/npm/v1/attestations/${name.replace("/", "%2f")}@${version}`
  );
  if (response.status === 404) return undefined;
  if (!response.ok) {
    throw new Error(
      `${registry} answered ${response.status} for the provenance of ${name}@${version}`
    );
  }
  const { attestations } = await response.json();
  const slsa = attestations.find(
    ({ predicateType }) => predicateType === "https://slsa.dev/provenance/v1"
  );
  if (!slsa) return undefined;
  const statement = JSON.parse(
    Buffer.from(slsa.bundle.dsseEnvelope.payload, "base64").toString("utf8")
  );
  return statement.predicate.buildDefinition.resolvedDependencies[0]?.digest
    .gitCommit;
}

const packages = fs
  .readdirSync(directory)
  .filter((file) => file.endsWith(".tgz"))
  .map((file) => readPacked(path.join(directory, file)));

const strays = packages.filter((packed) => packed.version !== version);
if (strays.length > 0) {
  const listing = strays
    .map(({ name, version }) => `  ${name}@${version}`)
    .join("\n");
  console.error(`Expected every tarball at ${version}:\n${listing}`);
  process.exit(1);
}

// The main package is published first, so its tag names the latest build that
// published anything.
const current = tag && (await taggedVersion(MAIN_PACKAGE));
if (current && buildOf(current) > buildOf(version)) {
  console.log(
    `Publishing nothing: ${tag} already names ${MAIN_PACKAGE}@${current}, a later build than ${version}`
  );
  process.exit(0);
}
// An equal build is one that failed partway, which the loop below finishes. A
// tag that names other builds of other packages is mended by a new build.
const commit = process.env.GITHUB_SHA;
if (
  current &&
  commit &&
  buildOf(current) < buildOf(version) &&
  (await commitOf(MAIN_PACKAGE, current)) === commit &&
  (await Promise.all(packages.map(({ name }) => taggedVersion(name)))).every(
    (tagged) => tagged === current
  )
) {
  console.log(
    `Publishing nothing: ${tag} already names ${MAIN_PACKAGE}@${current}, built from ${commit}`
  );
  process.exit(0);
}

for (const packed of inPublishOrder(packages)) {
  const id = `${packed.name}@${packed.version}`;
  if (await isPublished(packed)) {
    console.log(`Skipping ${id}: the registry already has it`);
    continue;
  }
  console.log(`Publishing ${id}`);
  execFileSync(
    "npm",
    [
      "publish",
      packed.tarball,
      "--access",
      "public",
      "--ignore-scripts",
      ...(tag ? ["--tag", tag] : []),
    ],
    { stdio: "inherit" }
  );
}
