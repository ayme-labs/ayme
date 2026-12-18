import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { checkReleaseNotes } from "./check-release-notes.mjs";

const script = fileURLToPath(
  new URL("./check-release-notes.mjs", import.meta.url)
);

const described = (block) =>
  `Releases what dev holds.\n\nBEGIN_COMMIT_OVERRIDE\n${block}\nEND_COMMIT_OVERRIDE\n\n## After the merge\n`;

const problemsOf = (block) => checkReleaseNotes(described(block)).problems;

test("passes titles as listed, with a breaking change marked by its !", () => {
  const { problems, read } = checkReleaseNotes(
    described(
      "fix(recorder): record a press with no click after it (#1555)\nfeat!: the ayme command runs Page Objects in Node (#1506)\ndevex: a tool change (#1600)"
    )
  );
  assert.deepEqual(problems, []);
  assert.equal(read.length, 3);
});

test("passes the first entry's full message, its note wrapped and listed", () => {
  assert.deepEqual(
    problemsOf(
      [
        "feat!: the ayme command runs Page Objects in Node (#1506)",
        "",
        "The command runs them beside the agent's browser automation.",
        "",
        "BREAKING-CHANGE:  ayme no longer starts a browser of its own, and",
        "the Agent Connection is gone.",
        "#### Upgrade",
        "- remove agentConnection",
        "",
        "fix(recorder): record a press with no click after it (#1555)",
        "devex: a tool change (#1600)",
      ].join("\n")
    ),
    []
  );
});

test("names both entries when a note below a later entry lands on the first", () => {
  assert.deepEqual(
    problemsOf(
      "fix(recorder): one (#1)\nfeat(inspector): two (#2)\nfeat!: three (#3)\n\nBREAKING CHANGE: the note."
    ),
    [
      '"fix(recorder): one (#1)" is read as breaking, with the note "the note." written below another entry.',
      '"feat!: three (#3)" loses its note "the note.": a block carries one BREAKING CHANGE note, on its first entry.',
    ]
  );
});

test("names a malformed title, after a blank line or below a note as well", () => {
  assert.deepEqual(
    problemsOf("fix: a (#1)\n\nfeat!(cli): b (#2)\nfix: c (#3)"),
    [
      '"feat!(cli): b (#2)" is not read as an entry: write it as a title, type(scope)!: subject.',
    ]
  );
  assert.deepEqual(
    problemsOf("feat!: a (#1)\n\nBREAKING CHANGE: n\n- fix: b (#2)"),
    [
      '"- fix: b (#2)" is not read as an entry: write it as a title, type(scope)!: subject.',
    ]
  );
});

test("names a line that is neither a title nor part of the note", () => {
  assert.deepEqual(problemsOf("fix: a (#1)\n\nWhy it changed.\nfix: c (#3)"), [
    '"Why it changed." is neither a title nor part of a BREAKING CHANGE note.',
  ]);
});

test("names a note line Release Please reads as an entry of its own", () => {
  assert.deepEqual(
    problemsOf(
      "feat!: a (#1)\n\nBREAKING CHANGE: the steps are at\nhttps://example.com/upgrade"
    ),
    ['"https: //example.com/upgrade" is read as an entry nobody wrote.']
  );
});

test("fails a description without the block", () => {
  assert.deepEqual(checkReleaseNotes("Releases what dev holds.").problems, [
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
  assert.match(sound.stdout, /reads 2 entries, as written, 1 breaking/);
});
