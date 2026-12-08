/**
 * Moves the pin of the Playwright Lite fork to a new commit: the mechanical
 * part of .agents/skills/update-playwright-lite/SKILL.md, which says how to
 * make the tag first and what to review after.
 *
 *   node scripts/repin-playwright-lite.mjs <the new tag's commit SHA>
 *
 * Uses only `node:` modules.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const write = (file, text) => fs.writeFileSync(path.join(root, file), text);
/** Runs a command at the repository root and returns what it printed. */
const run = (command, ...args) =>
  execFileSync(command, args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });

const next = process.argv[2] ?? "";
if (!/^[a-f0-9]{40}$/.test(next))
  throw new Error("Give the full commit SHA of the new ayme-<date> tag.");
const old = /playwright-lite#([a-f0-9]{40})/.exec(
  read("packages/ayme/package.json")
)?.[1];
if (!old) throw new Error("packages/ayme/package.json pins no SHA.");

// Every file that names the pin, except the lockfile, which pnpm writes.
const naming = run("git", "grep", "-l", old, "--", ":!pnpm-lock.yaml");
for (const file of naming.split("\n").filter(Boolean))
  write(file, read(file).replaceAll(old, next));
run("pnpm", "install");
// pnpm writes the lockfile unformatted.
run("pnpm", "exec", "prettier", "--write", "pnpm-lock.yaml");

const printed = run("pnpm", "--filter", "@ayme-dev/ayme", "sync:injected");
const [, bytes, sha256] =
  /InjectedScript: (\d+) bytes, sha256 ([a-f0-9]{64})/.exec(printed) ?? [];
if (!bytes)
  throw new Error(`sync:injected printed no size and hash:\n${printed}`);
const pinned = "packages/ayme/build/pinnedAriaSnapshot.ts";
write(
  pinned,
  read(pinned)
    .replace(/const expectedBytes = \d+;/, `const expectedBytes = ${bytes};`)
    .replace(
      /const expectedSha256 =\s*"[a-f0-9]{64}";/,
      `const expectedSha256 =\n  "${sha256}";`
    )
);
console.log(
  `Pinned ${next}. Review the new artifact before you commit: git diff packages/ayme/build/generated`
);
