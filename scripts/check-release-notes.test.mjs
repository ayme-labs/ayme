import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { releaseNotesProblems } from "./check-release-notes.mjs";

const script = fileURLToPath(
  new URL("./check-release-notes.mjs", import.meta.url)
);

const described = (block) =>
  `Releases what dev holds.\n\nBEGIN_COMMIT_OVERRIDE\n${block}\nEND_COMMIT_OVERRIDE\n\n## After the merge\n`;

test("passes titles as listed, with a breaking change marked by its !", () => {
  assert.deepEqual(
    releaseNotesProblems(
      described(
        "fix(recorder): record a press with no click after it (#1555)\nfeat!: the ayme command runs Page Objects in Node (#1506)\ndevex: a tool change (#1600)"
      )
    ),
    []
  );
});

test("passes a breaking change's note when its full message is the first entry", () => {
  assert.deepEqual(
    releaseNotesProblems(
      described(
        "feat!: the ayme command runs Page Objects in Node (#1506)\n\nBREAKING CHANGE: ayme no longer starts a browser.\n\nfix(recorder): record a press with no click after it (#1555)"
      )
    ),
    []
  );
});

test("names both entries when a note below a later entry lands on the first", () => {
  assert.deepEqual(
    releaseNotesProblems(
      described(
        "fix(recorder): one (#1)\nfeat(inspector): two (#2)\nfeat!: three (#3)\n\nBREAKING CHANGE: the note."
      )
    ),
    [
      '"fix(recorder): one (#1)" is read as breaking, with the note "the note." written below another entry.',
      '"feat!: three (#3)" loses its note "the note.": only the first entry of the block may carry a BREAKING CHANGE note.',
    ]
  );
});

test("names a line Release Please drops, with the breaking marker it carries", () => {
  assert.deepEqual(
    releaseNotesProblems(
      described("fix: a (#1)\nfeat!(cli): b (#2)\n- fix: c (#3)")
    ),
    [
      '"feat!(cli): b (#2)" is not read as an entry: write it as a title, type(scope)!: subject.',
      '"- fix: c (#3)" is not read as an entry: write it as a title, type(scope)!: subject.',
    ]
  );
});

test("fails a description without the block", () => {
  assert.deepEqual(releaseNotesProblems("Releases what dev holds."), [
    "The description has no BEGIN_COMMIT_OVERRIDE block.",
  ]);
});

test("exits non-zero with the problems, and zero with the entries as read", () => {
  const faulty = spawnSync("node", [script], {
    input: described("fix: a (#1)\nfeat!(cli): b (#2)"),
    encoding: "utf8",
  });
  assert.equal(faulty.status, 1);
  assert.match(faulty.stderr, /"feat!\(cli\): b \(#2\)" is not read/);

  const sound = spawnSync("node", [script], {
    input: described("fix: a (#1)\nfeat!: b (#2)"),
    encoding: "utf8",
  });
  assert.equal(sound.status, 0, sound.stderr);
  assert.match(sound.stdout, /reads 2 entries, 1 breaking/);
});
