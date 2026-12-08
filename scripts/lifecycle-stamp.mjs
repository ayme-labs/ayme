/**
 * Writes the stamp of the Recorder's lifecycle model: a hash of each file the
 * model covers, as it was when the model was last confirmed to describe it.
 *
 *   node scripts/lifecycle-stamp.mjs   write the stamp for the files as they are
 *
 * `pnpm lifecycle:stamp` runs it, and `lifecycle-stamp.test.mjs` fails while
 * a covered file differs from the stamp. When to write it is in
 * .agents/skills/verify-recorder-lifecycle/SKILL.md.
 *
 * Uses only `node:` modules.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const STAMP = "packages/recorder/lifecycle-model/synced.sha256";

/** The covered files: the stamp is also their list, one `hash  file` a line. */
export function stamped(root) {
  return fs
    .readFileSync(path.join(root, STAMP), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [hash, file] = line.split("  ");
      return { hash, file };
    });
}

export function hashOf(root, file) {
  return createHash("sha256")
    .update(fs.readFileSync(path.join(root, file)))
    .digest("hex");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const lines = stamped(root).map(
    ({ file }) => `${hashOf(root, file)}  ${file}\n`
  );
  fs.writeFileSync(path.join(root, STAMP), lines.join(""));
}
