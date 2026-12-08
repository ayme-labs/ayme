/**
 * Moves the pin of the Playwright Lite fork to a new commit: the mechanical
 * part of .agents/skills/update-playwright-lite/SKILL.md, which says how to
 * make the tag first and what to review in between.
 *
 *   node scripts/repin-playwright-lite.mjs <sha>      move the pin and fetch its InjectedScript
 *   node scripts/repin-playwright-lite.mjs --accept   record the reviewed InjectedScript's size and hash
 *
 * Uses only `node:` modules.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const write = (file, text) => fs.writeFileSync(path.join(root, file), text);
const git = (...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" });
const pnpm = (...args) =>
  execFileSync("pnpm", args, { cwd: root, stdio: "inherit" });

const ARTIFACT = "packages/ayme/build/generated/injectedScriptSource.ts";
const PINNED = "packages/ayme/build/pinnedAriaSnapshot.ts";
// The pin as a dependency, a tarball, a link to a file or to the tree. A
// commit named any other way, as in a release note, is not the pin.
const PIN =
  /(ayme-labs\/playwright-lite(?:#|\/(?:blob|tree|tar\.gz)\/))[a-f0-9]{40}/g;

/** The script the artifact holds as one string, a line of code per line. */
const decoded = (artifact) =>
  JSON.parse(/^export const source = (".*");?\s*$/s.exec(artifact)[1]);

function move(next) {
  // The lockfile is pnpm's to write.
  const naming = git(
    "grep",
    "-l",
    "ayme-labs/playwright-lite",
    "--",
    ":!pnpm-lock.yaml"
  );
  for (const file of naming.split("\n").filter(Boolean))
    write(
      file,
      read(file).replace(PIN, (_, before) => before + next)
    );
  pnpm("install");
  // pnpm writes the lockfile unformatted.
  pnpm("exec", "prettier", "--write", "pnpm-lock.yaml");
  pnpm("--filter", "@ayme-dev/ayme", "sync:injected");

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "injected-script-"));
  const before = path.join(folder, "before.js");
  const after = path.join(folder, "after.js");
  fs.writeFileSync(before, decoded(git("show", `HEAD:${ARTIFACT}`)));
  fs.writeFileSync(after, decoded(read(ARTIFACT)));
  console.log(
    `Pinned ${next}. Review the new InjectedScript, then accept it:\n` +
      `  git diff --no-index ${before} ${after}\n` +
      `  pnpm -w run playwright-lite:repin --accept`
  );
}

function accept() {
  const artifact = fs.readFileSync(path.join(root, ARTIFACT));
  const values = {
    expectedBytes: [/(const expectedBytes = )\d+;/g, artifact.byteLength],
    expectedSha256: [
      /(const expectedSha256 =\s*)"[a-f0-9]{64}";/g,
      `"${createHash("sha256").update(artifact).digest("hex")}"`,
    ],
  };
  let text = read(PINNED);
  for (const [name, [declaration, value]] of Object.entries(values)) {
    // A declaration written another way would be left as it was, silently.
    if (text.match(declaration)?.length !== 1)
      throw new Error(`${PINNED} does not declare ${name} once, as expected.`);
    text = text.replace(declaration, (_, before) => `${before}${value};`);
  }
  write(PINNED, text);
  console.log(`Recorded the InjectedScript in ${PINNED}.`);
}

const argument = process.argv[2] ?? "";
if (argument === "--accept") accept();
else if (/^[a-f0-9]{40}$/.test(argument)) move(argument);
else
  throw new Error(
    "Give the full commit SHA of the new ayme-<date> tag, or --accept."
  );
