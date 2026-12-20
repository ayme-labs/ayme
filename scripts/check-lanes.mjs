/**
 * Fails on a test file whose name puts it in no test Lane.
 *
 *   node scripts/check-lanes.mjs    check every tracked test file
 *
 * The Lanes and the endings that name them are in
 * packages/test-config/lanes.js; docs/testing.md#test-lanes says what each
 * Lane runs. This check reads names only: whether a test's content fits its
 * Lane is for a reviewer.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  isTestFile,
  laneOf,
  lanes,
  outsideTheLanes,
} from "../packages/test-config/lanes.js";

/**
 * Areas whose test files do not have their Lane's name yet, by the issue
 * that renames them. An area leaves this list in the pull request that
 * sorts it, and #1880 deletes the list.
 */
const NOT_SORTED = {
  "packages/inspector/": 1876,
  "packages/session/": 1877,
  "packages/cli/": 1877,
  "packages/recorder/": 1878,
  "packages/recorder-window/": 1878,
  "apps/recorder-fixture/": 1878,
  "packages/ayme/": 1879,
  "packages/core/": 1879,
  "packages/browser/": 1879,
  "packages/design-system/": 1880,
  "apps/playground/": 1880,
};

const WORKSPACE = /^((?:packages|apps)\/[^/]+\/)(.+)$/;

/**
 * The test files among `files`, paths from the repository root, that no
 * Lane names, each with the ending it was read by.
 */
export function filesInNoLane(files, notSorted = NOT_SORTED) {
  const skipped = [...outsideTheLanes, ...Object.keys(notSorted)];
  return files.flatMap((file) => {
    const [, workspace, inWorkspace] = WORKSPACE.exec(file) ?? [];
    if (!workspace || !isTestFile(file) || skipped.includes(workspace))
      return [];
    if (laneOf(inWorkspace)) return [];
    const name = path.basename(file);
    return [{ file, ending: name.slice(name.indexOf(".")) }];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const tracked = execFileSync("git", ["ls-files", "packages", "apps"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const found = filesInNoLane(tracked.split("\n").filter(Boolean));
  if (found.length > 0) {
    for (const { file, ending } of found)
      console.error(`${file}: no test Lane has files ending in "${ending}"`);
    console.error(
      "\nA test file is named <one word><its Lane's ending>, under the folder its Lane's runner reads:"
    );
    for (const [name, { root: folder, endings }] of Object.entries(lanes))
      console.error(`  ${name}: ${folder}/**/*${endings.join(", *")}`);
    console.error("What each Lane runs: docs/testing.md#test-lanes");
    process.exit(1);
  }
}
