/**
 * Stamps every package of the release group with the version of a `next`
 * build of `dev`, and prints that version:
 *
 *   node scripts/next-version.mjs <run-number>
 *
 * Run it from the repository root, before the packages are built: they read
 * their own version at build time.
 */
import fs from "node:fs";

const [run] = process.argv.slice(2);

// The group shares one version, the last release.
const released = JSON.parse(
  fs.readFileSync(".release-please-manifest.json", "utf8")
);
const [major, minor, patch] = released["packages/ayme"].split(".").map(Number);
// The patch after the last release: it sorts above that release and below the
// next one, which Release Please may make a patch or a minor.
const version = `${major}.${minor}.${patch + 1}-next.${run}`;

for (const dir of Object.keys(released)) {
  const file = `${dir}/package.json`;
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.writeFileSync(
    file,
    `${JSON.stringify({ ...manifest, version }, null, 2)}\n`
  );
}
console.log(version);
