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

const SOURCE = String.raw`packages/recorder/src/[\w./-]+\.ts`;

/** The covered files: each Recorder source file the skill's coverage section
 * names, so the list is written once, beside what the model takes from it. */
function covered(root) {
  const skill = fs.readFileSync(path.join(root, SKILL), "utf8");
  const [, after = ""] = skill.split(
    /^## When a change touches the verified code$/m
  );
  const [section] = after.split(/^## /m);
  const paths = (pattern) => [
    ...new Set([...section.matchAll(pattern)].map(([, file]) => file)),
  ];
  const files = paths(new RegExp("`(" + SOURCE + ")`", "g"));
  // A path written another way, such as a link's target, would leave the
  // stamp unnoticed; so would a section this cannot find.
  const unread = paths(new RegExp("(" + SOURCE + ")", "g")).filter(
    (file) => !files.includes(file)
  );
  if (files.length === 0 || unread.length > 0)
    throw new Error(
      `${SKILL}: write each covered file as its full path in backticks` +
        (unread.length > 0 ? `, also ${unread.join(", ")}.` : ".")
    );
  return files;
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
