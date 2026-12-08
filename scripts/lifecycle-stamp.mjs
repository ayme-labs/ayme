/**
 * Writes the stamp of the Recorder's lifecycle model: a hash of each file the
 * model covers, as its author last read it against the model. Why and when:
 * .agents/skills/verify-recorder-lifecycle/SKILL.md.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKILL = ".agents/skills/verify-recorder-lifecycle/SKILL.md";
export const STAMP = "packages/recorder/lifecycle-model/synced.sha256";

/** The covered files: each Recorder source file the skill's coverage section
 * names, so the list is written once, beside what the model takes from it. */
export function covered(root) {
  const skill = fs.readFileSync(path.join(root, SKILL), "utf8");
  const [, after = ""] = skill.split(
    /^## When a change touches the verified code$/m
  );
  const [section] = after.split(/^## /m);
  const files = section.matchAll(/`(packages\/recorder\/src\/[^`\s]+\.ts)`/g);
  return [...new Set([...files].map(([, file]) => file))];
}

/** The stamp for the covered files as they are: one `hash  file` a line. */
export function stampOf(root) {
  return covered(root)
    .map((file) => {
      const full = path.join(root, file);
      if (!fs.existsSync(full))
        throw new Error(
          `${SKILL} names ${file}, which does not exist: correct its coverage section.`
        );
      const hash = createHash("sha256").update(fs.readFileSync(full));
      return `${hash.digest("hex")}  ${file}\n`;
    })
    .join("");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  fs.writeFileSync(path.join(root, STAMP), stampOf(root));
}
