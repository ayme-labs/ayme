/**
 * Checks that Release Please reads a release pull request's commit-override
 * block as its author wrote it: every entry, each breaking exactly when it
 * says so, and each `BREAKING CHANGE:` note on the entry that carries it.
 *
 *   node scripts/check-release-notes.mjs < description.md
 *
 * It reads the block with Release Please's own parser, at the version
 * release-please-action@v5 runs (17.12.0, from that action's lockfile), since
 * the parser splits a block into entries by rules of its own: a note below a
 * later entry lands on the first one. Prints each problem and fails, or
 * prints the entries as read.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const {
  parseConventionalCommits,
} = require("release-please/build/src/commit.js");

// A Conventional Commit title, as the branching skill's command lists them.
const HEADER =
  /^(?<type>[\w-]+)(?:\((?<scope>[^()\n]*)\))?(?<bang>!)?: (?<subject>.+)$/;
const NOTE = /^BREAKING[ -]CHANGE: (?<note>.+)$/;

/** The block's text, cut out as Release Please cuts it. */
function blockOf(body) {
  return (body.split("BEGIN_COMMIT_OVERRIDE")[1] ?? "")
    .split("END_COMMIT_OVERRIDE")[0]
    .trim();
}

/**
 * The entries as written: each title, and the note in the lines below it.
 * A line under a title is its message only past a blank line; any other line
 * that is no title, such as `feat!(cli): …` or `- fix: …`, Release Please
 * drops without a word, breaking marker and all.
 */
function writtenEntries(block) {
  const entries = [];
  const strays = [];
  for (const line of block.split("\n")) {
    const header = HEADER.exec(line);
    if (header) {
      const { type, scope = null, bang, subject } = header.groups;
      entries.push({ header: line, type, scope, subject, bang: !!bang });
      continue;
    }
    const entry = entries.at(-1);
    if (!line.trim()) {
      if (entry) entry.hasMessage = true;
      continue;
    }
    const note = NOTE.exec(line.trim());
    if (note && entry) entry.note ??= note.groups.note;
    else if (!entry?.hasMessage) strays.push(line);
  }
  return { entries, strays };
}

/** How Release Please reads the description of a squashed pull request. */
function readEntries(body) {
  return parseConventionalCommits([
    {
      sha: "release",
      message: "",
      files: [],
      pullRequest: {
        headBranchName: "dev",
        baseBranchName: "main",
        number: 0,
        title: "",
        body,
        labels: [],
        files: [],
      },
    },
  ]);
}

/** What Release Please would make of the block differently from its author. */
export function releaseNotesProblems(description) {
  const body = description.replace(/\r\n/g, "\n");
  const block = blockOf(body);
  if (!block) return ["The description has no BEGIN_COMMIT_OVERRIDE block."];
  const { entries, strays } = writtenEntries(block);
  const read = readEntries(body);
  const problems = strays.map(
    (line) =>
      `"${line}" is not read as an entry: write it as a title, type(scope)!: subject.`
  );
  for (const entry of entries) {
    const index = read.findIndex(
      (commit) =>
        commit.type === entry.type &&
        (commit.scope ?? null) === entry.scope &&
        commit.bareMessage === entry.subject
    );
    if (index === -1) {
      problems.push(`"${entry.header}" is not read as an entry.`);
      continue;
    }
    const [commit] = read.splice(index, 1);
    const notes = commit.notes
      .filter((note) => note.title === "BREAKING CHANGE")
      .map((note) => note.text);
    const meant = entry.bang || entry.note !== undefined;
    if (meant && !commit.breaking)
      problems.push(`"${entry.header}" is not read as breaking.`);
    if (!meant && commit.breaking)
      problems.push(
        `"${entry.header}" is read as breaking, with the note "${notes.join(" ")}" written below another entry.`
      );
    if (entry.note !== undefined && !notes.includes(entry.note))
      problems.push(
        `"${entry.header}" loses its note "${entry.note}": only the first entry of the block may carry a BREAKING CHANGE note.`
      );
  }
  for (const commit of read)
    problems.push(`"${commit.message}" is read as an entry nobody wrote.`);
  return problems;
}

/** The entries as Release Please reads them, one line each. */
export function readSummary(description) {
  return readEntries(description.replace(/\r\n/g, "\n")).map(
    (commit) =>
      `${commit.breaking ? "breaking " : ""}${commit.type}${commit.scope ? `(${commit.scope})` : ""}: ${commit.bareMessage}`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const description = Buffer.concat(chunks).toString("utf8");
  const problems = releaseNotesProblems(description);
  if (problems.length > 0) {
    console.error(
      `Release Please would read this release's block differently from how it is written (.agents/skills/branching/SKILL.md#release-dev):\n${problems.map((problem) => `- ${problem}`).join("\n")}`
    );
    process.exit(1);
  }
  const summary = readSummary(description);
  console.log(
    `Release Please reads ${summary.length} entries, ${summary.filter((line) => line.startsWith("breaking ")).length} breaking:\n${summary.join("\n")}`
  );
}
