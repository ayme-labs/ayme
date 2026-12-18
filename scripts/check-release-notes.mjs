/**
 * Checks that Release Please reads a release pull request's commit-override
 * block as its author wrote it: every title an entry, each breaking exactly
 * when it says so, and the one `BREAKING CHANGE:` note on the first entry.
 *
 *   node scripts/check-release-notes.mjs < description.md
 *
 * It reads the block with Release Please's own parser, since the parser
 * splits a block into entries by rules of its own: a malformed title drops
 * the entries above it, and a note below a later entry lands on the first.
 * The parser is release-please 17.12.0, pinned in package.json to the
 * version release-please-action@v5 runs in release.yml (from that action's
 * lockfile): move the two together, or this check reads the block with
 * other rules than the release does. Prints each problem and fails, or
 * prints the entries as read.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import commitlintConfig from "../commitlint.config.ts";

const require = createRequire(import.meta.url);
const {
  parseConventionalCommits,
} = require("release-please/build/src/commit.js");

const types = commitlintConfig.rules["type-enum"][2].join("|");
// A title of a type commitlint allows, as Release Please reads it.
const TITLE = new RegExp(
  `^(?<type>${types})(?:\\((?<scope>[^()\\n]*)\\))?(?<bang>!)? *: *(?<subject>\\S.*)$`
);
// A line meant as a title that Release Please drops, such as
// `feat!(cli): …`, `feat! : …` or `- fix: …`.
const BROKEN_TITLE = new RegExp(
  `^[\\s*-]*(?:${types})(?:\\([^)]*\\))?!?(?:\\([^)]*\\))?\\s*:`,
  "i"
);
const NOTE = /^BREAKING[ -]CHANGE:\s*(?<note>.+)$/;

/** The block's text, cut out as Release Please cuts it. */
function blockOf(body) {
  return (body.split("BEGIN_COMMIT_OVERRIDE")[1] ?? "")
    .split("END_COMMIT_OVERRIDE")[0]
    .trim();
}

/**
 * The entries as written, and the lines that are none. Past a blank line or
 * a note, a line belongs to its entry's message, but the changelog keeps
 * only a message's note, so the message counts only on an entry with one.
 */
function writtenEntries(block) {
  const entries = [];
  const strays = [];
  for (const line of block.split("\n")) {
    const entry = entries.at(-1);
    const note = NOTE.exec(line.trim());
    if (note && entry) {
      entry.note ??= note.groups.note.trim();
      entry.inMessage = true;
      continue;
    }
    const title = TITLE.exec(line);
    if (title) {
      const { type, scope = null, bang, subject } = title.groups;
      entries.push({ title: line, type, scope, subject, bang: !!bang });
    } else if (!line.trim()) {
      if (entry) entry.inMessage = true;
    } else if (BROKEN_TITLE.test(line)) {
      strays.push(
        `"${line}" is not read as an entry: write it as a title, type(scope)!: subject.`
      );
    } else if (entry?.inMessage) {
      (entry.message ??= []).push(line);
    } else {
      strays.push(
        `"${line}" is neither a title nor part of a BREAKING CHANGE note.`
      );
    }
  }
  for (const entry of entries)
    if (entry.note === undefined)
      for (const line of entry.message ?? [])
        strays.push(
          `"${line}" is neither a title nor part of a BREAKING CHANGE note.`
        );
  return { entries, strays };
}

/** How Release Please reads the description of a squashed pull request. */
function readEntries(body) {
  return parseConventionalCommits([
    { sha: "release", message: "", files: [], pullRequest: { body } },
  ]);
}

/**
 * What Release Please would make of the block differently from its author,
 * and the entries it reads.
 */
export function checkReleaseNotes(description) {
  const body = description.replace(/\r\n/g, "\n");
  const block = blockOf(body);
  if (!block)
    return {
      problems: ["The description has no BEGIN_COMMIT_OVERRIDE block."],
      read: [],
    };
  const { entries, strays } = writtenEntries(block);
  const read = readEntries(body);
  const unmatched = [...read];
  const problems = [...strays];
  for (const entry of entries) {
    const index = unmatched.findIndex(
      (commit) =>
        commit.type === entry.type &&
        (commit.scope ?? null) === entry.scope &&
        commit.bareMessage === entry.subject
    );
    if (index === -1) {
      problems.push(`"${entry.title}" is not read as an entry.`);
      continue;
    }
    const [commit] = unmatched.splice(index, 1);
    const notes = commit.notes
      .filter((note) => note.title === "BREAKING CHANGE")
      .map((note) => note.text.trim());
    const meant = entry.bang || entry.note !== undefined;
    if (meant && !commit.breaking)
      problems.push(`"${entry.title}" is not read as breaking.`);
    if (!meant && commit.breaking)
      problems.push(
        `"${entry.title}" is read as breaking, with the note "${notes.join(" ")}" written below another entry.`
      );
    if (
      entry.note !== undefined &&
      !notes.some((text) => text.startsWith(entry.note))
    )
      problems.push(
        `"${entry.title}" loses its note "${entry.note}": a block carries one BREAKING CHANGE note, on its first entry.`
      );
  }
  for (const commit of unmatched)
    problems.push(`"${commit.message}" is read as an entry nobody wrote.`);
  return { problems, read };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const { problems, read } = checkReleaseNotes(
    Buffer.concat(chunks).toString("utf8")
  );
  if (problems.length > 0) {
    console.error(
      `Release Please would read this release's block differently from how it is written (.agents/skills/branching/SKILL.md#release-dev):\n${problems.map((problem) => `- ${problem}`).join("\n")}`
    );
    process.exit(1);
  }
  const breaking = read.filter((commit) => commit.breaking).length;
  console.log(
    `Release Please reads ${read.length} entries, as written, ${breaking} breaking:\n${read
      .map(
        (commit) =>
          `${commit.breaking ? "breaking " : ""}${commit.type}${commit.scope ? `(${commit.scope})` : ""}: ${commit.bareMessage}`
      )
      .join("\n")}`
  );
}
