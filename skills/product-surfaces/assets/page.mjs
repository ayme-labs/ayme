// Draws a product surface review as one HTML file:
//   node <this skill>/assets/page.mjs <review.md> <page.json> [<out.html>]
//
// review.md holds the change ledger, alone or inside the review's `Change ledger` block. page.json
// holds what the ledger does not: see PageData below. The file it writes runs no script and loads
// nothing, since some hosts show a page only that way: its controls are CSS, its images are inside.
// Paths in page.json are relative to page.json. It writes nothing and lists every problem when the
// two disagree. Needs Node 18 or newer, and ffmpeg when a capture is a recording.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * @typedef {object} PageData
 * @property {string} title The reviewed change's title.
 * @property {string} [about] One line under the title: what was reviewed, at which state, and how it ran.
 * @property {{ after: string, before?: string }} [lines] Address of a file's lines in the after and
 *   the before state, with `{path}`, `{from}` and `{to}` in it. Without it, ranges show as text.
 * @property {Surface[]} surfaces Every surface with a change.
 * @property {Bug[]} [bugs] The possible bugs, one for each of the ledger's.
 * @property {Group[]} groups The change groups, in the report's order.
 *
 * @typedef {object} Surface
 * @property {string} name As the list names it.
 * @property {string} consumers The consumers who meet it, by name, such as `App developer, Coding agent`.
 * @property {string} what What it is, as the list says.
 *
 * @typedef {object} Bug
 * @property {string} change The ID of the change it sits in, such as `C2`.
 * @property {string} text What happens, as the report says it.
 * @property {string} [status] Such as `Fixed after this review`; without it, the bug is open.
 *
 * @typedef {object} Group
 * @property {string} name The change group's heading.
 * @property {string} who Who will notice, and who meets it but will not.
 * @property {string} [when] Its **When**: the triggers by which the consumer meets it.
 * @property {string} [differs] Its **Differs when**.
 * @property {Change[]} changes Every ledger change in this group, in the report's order.
 *
 * @typedef {object} Change
 * @property {string} id The ledger's ID, such as `C1`.
 * @property {string} title What changes, in the consumer's words.
 * @property {string[]} surfaces The surfaces where a consumer meets it, by name, the one that shows it first.
 * @property {string} notice What the consumer will notice, from the report.
 * @property {string | string[]} [diff] The report's view as a diff: lines that start with ` `, `-` or `+`.
 * @property {Capture[]} [captures] Before and after captures, from the report.
 * @property {string} [notShown] Why it was not shown running.
 *
 * @typedef {object} Capture
 * @property {Shot} [before]
 * @property {Shot} [after]
 *
 * @typedef {object} Shot
 * @property {string} file An image, PNG, JPEG, GIF or WebP, or a recording, MP4 or WebM.
 * @property {string} alt What it shows, as the report's alt text says it.
 * @property {string} [link] Where the reader finds it at full size, such as a recording attached to the review.
 */

const MAX_BYTES = 3 * 1024 * 1024; // Hosts that show HTML files fail on larger ones; GitHub from about 4 MB.

const [
  reviewFile,
  dataFile,
  outFile = path.join(path.dirname(dataFile ?? "."), "review.html"),
] = process.argv.slice(2);
if (!reviewFile || !dataFile) {
  console.error("Usage: node page.mjs <review.md> <page.json> [<out.html>]");
  process.exit(2);
}
const problems = [];
const stop = () => {
  console.error(
    `No page written:\n${problems.map((p) => `- ${p}`).join("\n")}`
  );
  process.exit(1);
};

// ---- the ledger, read from its tables. Headings of level 2 to 6, or bold, mark its parts.
const review = readFileSync(reviewFile, "utf8");
const ledger = (
  review.split(/<summary>\s*Change ledger\s*<\/summary>/)[1] ?? review
).split("</details>")[0];
const cells = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replaceAll("\\|", "|"));
// Each table of the text, as its header's cells and its rows' cells.
const tables = (text) =>
  text
    .split(/\n(?!\s*\|)/)
    .map((block) => block.split("\n").filter((l) => l.trim().startsWith("|")))
    .filter((rows) => rows.length > 1)
    .map(([head, , ...rows]) => ({ head: cells(head), rows: rows.map(cells) }));
const bugsAt = ledger.search(/^(?:#{2,6}\s+|\*\*)Possible bugs/m);
const changesText = bugsAt < 0 ? ledger : ledger.slice(0, bugsAt);
const linesTable = tables(changesText).find(({ head }) =>
  /^file$/i.test(head[0])
);
if (!linesTable) {
  problems.push(
    `${reviewFile} holds no change ledger: no table of changed lines, with File, Lines and Outcome.`
  );
  stop();
}
const ids = (text) =>
  [...text.matchAll(/C(\d+)(?:\s*[-–]\s*C?(\d+))?/g)].flatMap(([, a, b]) =>
    Array.from(
      { length: Math.max(0, (b ?? a) - a) + 1 },
      (_, n) => `C${+a + n}`
    )
  );
const lines = linesTable.rows.map(([file, ranges = "", outcome = ""]) => ({
  file: file.replace(/^`|`$/g, ""),
  ranges,
  outcome,
  kind: outcome.split(" ")[0],
}));
const DASH = /^[–-]$/;
const ledgerChanges = changesText
  .split(/^(?=(?:#{2,6}\s+|\*\*)C\d+\b)/m)
  .slice(1)
  .map((part) => {
    const [, id, heading = ""] =
      part.match(/^\S+\s*(C\d+)\W*?\s+(.*?)(?:\*\*|$)/m) ?? [];
    if (!id)
      problems.push(`A change's heading has no ID: "${part.split("\n")[0]}".`);
    const rows = tables(part)
      .filter(({ head }) => /condition/i.test(head[0]))
      .flatMap(({ rows }) => rows)
      .map(([condition = "", before = "", after = "", certainty = ""]) => ({
        condition,
        before,
        after,
        certainty,
      }));
    return {
      id,
      heading: heading.replace(/\.$/, ""),
      rows,
      same: part
        .match(
          /^(?:\*\*)?No change:?(?:\*\*)?:?\s+([^]*?)(?:\n\s*\n|(?![^]))/m
        )?.[1]
        ?.replace(/\s*\n\s*/g, " "),
    };
  });
// A row is as certain as the strongest way its Certainty names, a change as its least certain row;
// rows whose After is "same" changed nothing.
const LEVELS = [
  ["tested", /(^|;\s*)tested\b/i],
  ["shown", /(^|;\s*)shown running/i],
  ["stated", /(^|;\s*)stated/i],
  ["inferred", /inferred/i],
];
const LEVEL_NAME = {
  tested: "Tested",
  shown: "Shown running",
  stated: "Stated in the code",
  inferred: "Inferred",
};
for (const c of ledgerChanges) {
  const changed = c.rows.filter((row) => row.after !== "same");
  const rank = (row) => {
    const n = LEVELS.findIndex(([, re]) => re.test(row.certainty));
    return n < 0 ? 2 : n;
  };
  c.level = LEVELS[Math.max(0, ...changed.map(rank))][0];
  c.kind = changed.every((row) => DASH.test(row.before))
    ? "new"
    : changed.every((row) => DASH.test(row.after))
      ? "removed"
      : "changed";
  c.files = lines.filter((l) => ids(l.outcome).includes(c.id));
}
const ledgerBugs = (
  bugsAt < 0 ? "" : ledger.slice(bugsAt).split("\n").slice(1).join("\n")
)
  .split("\n")
  .filter((l) => /^\s*-\s/.test(l))
  .map((l) => l.match(/^\s*-\s*(C\d+)/)?.[1]);

// ---- page.json, checked against the ledger
const base = path.dirname(dataFile);
/** @type {PageData} */
const data = JSON.parse(readFileSync(dataFile, "utf8"));
const need = (value, what) =>
  typeof value === "string" && value.trim()
    ? true
    : (problems.push(`${what} is missing.`), false);
need(data.title, "title");
data.surfaces ??= [];
data.groups ??= [];
data.bugs ??= [];
const surfaceNames = new Set(data.surfaces.map((s) => s.name));
data.surfaces.forEach((s, n) =>
  ["name", "consumers", "what"].forEach((k) =>
    need(s[k], `surfaces[${n}].${k}`)
  )
);
const byId = new Map(ledgerChanges.map((c) => [c.id, c]));
const placed = new Map();
const IMAGE = [
  ["image/png", "89504e47"],
  ["image/jpeg", "ffd8ff"],
  ["image/gif", "47494638"],
  ["image/webp", "52494646", 8, "57454250"],
  ["video/mp4", "", 4, "66747970"], // An `ftyp` box; AVIF and HEIC images have one too, told apart below.
  ["video/webm", "1a45dfa3"],
];
const image = (shot, where) => {
  if (!need(shot?.file, `${where}.file`)) return;
  need(shot.alt, `${where}.alt`);
  const file = path.resolve(base, shot.file);
  if (!existsSync(file))
    return problems.push(
      `${where}.file: ${shot.file} does not exist; give a file, since the page loads nothing from elsewhere.`
    );
  const bytes = readFileSync(file);
  const at = (offset, magic) =>
    bytes.subarray(offset, offset + magic.length / 2).toString("hex") === magic;
  const type = IMAGE.find(
    ([, magic, offset, more]) => at(0, magic) && (!more || at(offset, more))
  )?.[0];
  const brand = bytes.subarray(8, 12).toString("latin1");
  if (
    !type ||
    (type === "video/mp4" && /^(avi[fs]|hei[cx]|[mn]if1|msf1)$/.test(brand))
  )
    return problems.push(
      `${where}.file: ${shot.file} is not a PNG, JPEG, GIF or WebP image, or an MP4 or WebM recording.`
    );
  return {
    file,
    bytes,
    type,
    alt: shot.alt,
    link: shot.link,
    where,
    recording: type.startsWith("video/"),
  };
};

// ---- captures, made small
const WIDTH = 1400; // Wide enough to read a screen's labels when zoomed, small enough for the page's budget.
// A PNG or JPEG becomes a WebP at most WIDTH wide, with cwebp or ffmpeg when either is installed.
const scratch = mkdtempSync(path.join(tmpdir(), "review-page-"));
process.on("exit", () => rmSync(scratch, { recursive: true, force: true }));
let fullSize = 0;
const temp = (ext) =>
  path.join(scratch, `${Math.random().toString(36).slice(2)}${ext}`);
function small(shot) {
  if (shot.type.startsWith("video/")) return animate(shot);
  if (!["image/png", "image/jpeg"].includes(shot.type)) return shot;
  const out = temp(".webp");
  // A JPEG's width sits deeper in its file; its own size is kept.
  const width = shot.type === "image/png" ? shot.bytes.readUInt32BE(16) : 0;
  const tools = [
    [
      "cwebp",
      [
        "-quiet",
        "-q",
        "82",
        ...(width > WIDTH ? ["-resize", `${WIDTH}`, "0"] : []),
        shot.file,
        "-o",
        out,
      ],
    ],
    [
      "ffmpeg",
      [
        "-loglevel",
        "error",
        "-y",
        "-i",
        shot.file,
        "-vf",
        `scale='min(${WIDTH},iw)':-2`,
        "-quality",
        "82",
        out,
      ],
    ],
  ];
  for (const [tool, args] of tools) {
    try {
      execFileSync(tool, args, { stdio: "ignore" });
      return { ...shot, bytes: readFileSync(out), type: "image/webp" };
    } catch {}
  }
  fullSize++;
  return shot;
}

// A recording becomes an animated WebP, since a host may show the page in a frame that plays no
// video, as GitHub's artifact preview does with `media-src 'none'`.
const ANIMATION_BYTES = 1024 * 1024; // Two such animations fill most of the page's budget, so one never takes it all.
const FPS = 10; // Smooth enough to follow a pointer, a tenth of a second per frame.
const stills = [];
function animate(shot) {
  const frames = temp("");
  const out = temp(".webp");
  try {
    mkdirSync(frames);
    execFileSync(
      "ffmpeg",
      [
        "-loglevel",
        "error",
        "-i",
        shot.file,
        "-vf",
        `fps=${FPS},scale='min(${WIDTH},iw)':-2`,
        path.join(frames, "%05d.png"),
      ],
      { stdio: "ignore" }
    );
    const pngs = readdirSync(frames)
      .sort()
      .map((f) => path.join(frames, f));
    execFileSync(
      "img2webp",
      [
        "-loop",
        "0",
        "-lossy",
        "-q",
        "70",
        "-m",
        "4",
        "-d",
        `${1000 / FPS}`,
        ...pngs,
        "-o",
        out,
      ],
      { stdio: "ignore" }
    );
    const bytes = readFileSync(out);
    if (bytes.length <= ANIMATION_BYTES)
      return { ...shot, bytes, type: "image/webp", moving: true };
    return still(
      shot,
      `its animation would be ${(bytes.length / 1048576).toFixed(1)} MB, over ${ANIMATION_BYTES / 1048576} MB`
    );
  } catch {
    return still(shot, "ffmpeg and img2webp did not turn it into an animation");
  }
}
function still(shot, why) {
  const png = temp(".png");
  try {
    execFileSync(
      "ffmpeg",
      [
        "-loglevel",
        "error",
        "-sseof",
        "-1",
        "-i",
        shot.file,
        "-vf",
        `scale='min(${WIDTH},iw)':-2`,
        "-update", // Overwrites the file with each frame of the last second, leaving the last one.
        "1",
        png,
      ],
      { stdio: "ignore" }
    );
  } catch {
    problems.push(
      `${shot.where}.file: ${shot.file} is a recording, and ffmpeg could not take a frame from it; install ffmpeg, or give an image.`
    );
    return shot;
  }
  stills.push(`${path.relative(base, shot.file)}: ${why}`);
  return small({
    ...shot,
    file: png,
    bytes: readFileSync(png),
    type: "image/png",
    stillFrame: true,
  });
}
const groups = data.groups.map((g, n) => {
  const where = `groups[${n}]`;
  ["name", "who"].forEach((k) => need(g[k], `${where}.${k}`));
  const changes = (g.changes ?? [])
    .map((c, m) => {
      const at = `${where}.changes[${m}] (${c.id})`;
      const found = byId.get(c.id);
      if (!found)
        return (
          problems.push(`${at}: the ledger has no change ${c.id}.`),
          undefined
        );
      if (placed.has(c.id))
        problems.push(
          `${c.id} is in both "${placed.get(c.id)}" and "${g.name}"; each change sits in one group.`
        );
      placed.set(c.id, g.name);
      ["title", "notice"].forEach((k) => need(c[k], `${at}.${k}`));
      if (!c.surfaces?.length) problems.push(`${at}.surfaces is missing.`);
      for (const s of c.surfaces ?? [])
        if (!surfaceNames.has(s))
          problems.push(
            `${at}.surfaces names "${s}", which is not in surfaces.`
          );
      (c.captures ?? []).forEach((pair, k) => {
        if (!pair?.before && !pair?.after)
          problems.push(`${at}.captures[${k}] has no before and no after.`);
      });
      const captures = (c.captures ?? []).map((pair, k) => ({
        before:
          pair.before && image(pair.before, `${at}.captures[${k}].before`),
        after: pair.after && image(pair.after, `${at}.captures[${k}].after`),
      }));
      if (
        !captures.length &&
        !c.notShown &&
        found.rows.some((row) => /(^|;\s*)shown running/i.test(row.certainty))
      )
        problems.push(
          `${at}: the ledger says it was shown running; give its captures, or notShown.`
        );
      const { title, surfaces = [], notice, notShown } = c;
      return {
        ...found,
        title,
        surfaces,
        notice,
        notShown,
        captures,
        group: n,
        diff: c.diff && [c.diff].flat().join("\n"),
      };
    })
    .filter(Boolean);
  return { ...g, id: n, changes };
});
for (const c of ledgerChanges)
  if (c.id && !placed.has(c.id))
    problems.push(`${c.id} "${c.heading}" is in no group.`);
for (const s of data.surfaces)
  if (!groups.some((g) => g.changes.some((c) => c.surfaces.includes(s.name))))
    problems.push(`Surface "${s.name}" has no change.`);
data.bugs.forEach((b, n) => {
  need(b.text, `bugs[${n}].text`);
  if (!byId.has(b.change))
    problems.push(`bugs[${n}].change: the ledger has no change ${b.change}.`);
});
const bugIds = (list) => list.slice().sort().join(", ");
if (bugIds(data.bugs.map((b) => b.change)) !== bugIds(ledgerBugs))
  problems.push(
    `The ledger's possible bugs are in ${bugIds(ledgerBugs) || "no change"}, and bugs are in ${bugIds(data.bugs.map((b) => b.change)) || "none"}.`
  );
if (problems.length) stop();
const uri = (shot) =>
  `data:${shot.type};base64,${shot.bytes.toString("base64")}`;
for (const c of groups.flatMap((g) => g.changes))
  c.captures = c.captures.map(({ before, after }) => ({
    before: before && small(before),
    after: after && small(after),
  }));
// When the animations together would make the page too large, the largest become their last frame.
const shots = groups
  .flatMap((g) =>
    g.changes.flatMap((c) => c.captures.flatMap((p) => [p.before, p.after]))
  )
  .filter(Boolean);
const budget = MAX_BYTES * 0.7; // Base64 makes images a third larger, and the rest of the page needs room.
let total = shots.reduce((n, s) => n + s.bytes.length, 0);
for (const shot of shots
  .filter((s) => s.moving)
  .sort((a, b) => b.bytes.length - a.bytes.length)) {
  if (total <= budget) break;
  const frame = still(
    shot,
    "the page would be too large with all its animations"
  );
  total += frame.bytes.length - shot.bytes.length;
  Object.assign(shot, frame, { moving: false });
}
if (problems.length) stop();
for (const c of groups.flatMap((g) => g.changes))
  c.captures = c.captures.map(({ before, after }) => {
    const draw = (shot) => shot && { ...shot, src: uri(shot) };
    return { before: draw(before), after: draw(after) };
  });

// ---- text
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
// A link to another page opens a new tab, and says on hover how: GitHub's artifact frame, sandboxed
// without `allow-popups`, drops a plain click on it, and opens it on ⌘-click or Ctrl-click.
const outside = (url, label) =>
  `<a class="out" href="${esc(url)}" target="_blank" rel="noopener">${label}</a>`;
const md = (t) =>
  esc(t)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|\s)_([^_]+)_(?=\W|$)/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label, url) =>
      outside(url.replaceAll("&#38;", "&"), label)
    )
    .replace(/\[([^\]]+)\]\(#[^)\s]*\)/g, "$1");
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const lineLink = (state, file, range) => {
  const template = data.lines?.[state];
  if (!template) return esc(range);
  const [from, to = from] = range.split(/[-–]/);
  return outside(
    template
      .replaceAll("{path}", encodeURI(file))
      .replaceAll("{from}", from)
      .replaceAll("{to}", to),
    range
  );
};
// "12-40, 55-58; before 3, 7-9": a part's numbers after "before" are in the before state.
const ranges = ({ file, ranges }) =>
  ranges
    .split(";")
    .map((part) => {
      let before = false;
      return part
        .split(",")
        .map((item) => {
          const starts = !before && /before/.test(item);
          if (starts) before = true;
          const range = item.match(/\d+([-–]\d+)?/)?.[0];
          return range
            ? (starts ? "removed " : "") +
                lineLink(before ? "before" : "after", file, range)
            : esc(item.trim());
        })
        .join(", ");
    })
    .join("; ");
const fileList = (rows, note) =>
  `<ul class="files">${rows.map((l) => `<li><code>${esc(l.file)}</code> <span>${ranges(l)}</span>${note ? `<div>${md(note(l))}</div>` : ""}</li>`).join("")}</ul>`;

// ---- the parts of a card
const pane = (side, body) =>
  `<div class="${side}"><small>${side === "before" ? "Before" : "Now"}</small>${body}</div>`;
const half = (diff, mark) =>
  `<pre>${diff
    .split("\n")
    .filter((l) => !"+-".includes(l[0]) || l[0] === mark)
    .map((l) =>
      l[0] === mark
        ? `<mark>${esc(l.slice(1)) || " "}</mark>`
        : `<span>${esc(l[0] === " " ? l.slice(1) : l) || " "}</span>`
    )
    .join("")}</pre>`;
const diffView = (diff) =>
  `<div class="before-after">${pane("before", half(diff, "-"))}${pane("now", half(diff, "+"))}</div>`;
let zooms = 0;
const captures = (list) =>
  list
    .map(({ before, after }) => {
      const id = `zoom${++zooms}`;
      const shot = (side, s) =>
        s
          ? pane(
              side,
              `<label for="${id}"><img src="${s.src}" alt="${esc(s.alt)}"></label><p class="caption">${s.stillFrame ? "<em>Last frame of the recording.</em> " : ""}${md(s.alt)}${s.link ? ` · ${outside(s.link, s.recording ? "Play the recording" : "Open it full size")}` : ""}</p>`
            )
          : "";
      return `<div class="shots"><input type="checkbox" id="${id}" class="hidden" aria-label="Show these captures larger"><div class="before-after">${shot("before", before)}${shot("now", after)}</div></div>`;
    })
    .join("");
const conditions = (c, open) =>
  `<details${open ? " open" : ""}><summary>${plural(c.rows.length, "condition")}</summary><div class="scroll"><table><thead><tr><th>When</th><th>Before</th><th>Now</th><th>How we know</th></tr></thead><tbody>${c.rows.map((row) => `<tr><td>${md(row.condition)}</td><td>${md(row.before)}</td><td>${md(row.after)}</td><td>${md(row.certainty)}</td></tr>`).join("")}</tbody></table></div></details>`;
const surfaces = data.surfaces.map((s, n) => ({ ...s, id: n }));
const surfaceId = Object.fromEntries(surfaces.map((s) => [s.name, s.id]));
const chip = (name) => `<span class="chip">${md(name)}</span>`;
const fileCount = (rows) => new Set(rows.map((f) => f.file)).size;
const card = (
  c,
  order
) => `<article id="${c.id}" class="change card tag-${c.kind} k-${c.kind} l-${c.level} g-${c.group} ${c.surfaces.map((s) => `s-${surfaceId[s]}`).join(" ")}" style="${order}">
<header><span class="tag">${c.kind}</span><strong>${md(c.title)}</strong>${c.surfaces.map(chip).join("")}<span class="level l-${c.level}" title="How surely the least certain part of this change is known">${LEVEL_NAME[c.level]}</span></header>
<p>${md(c.notice)}</p>
${c.diff ? diffView(c.diff) : ""}${captures(c.captures)}
${c.notShown ? `<p class="muted">${md(c.notShown)}</p>` : ""}
${c.same ? `<p class="same"><small>Stays the same</small> ${md(c.same)}</p>` : ""}
<footer>${conditions(c, !c.captures.length && !c.diff)}<details><summary>${plural(fileCount(c.files), "file")}</summary>${[
  "makes",
  "proves",
]
  .map((k) => [k, c.files.filter((f) => f.kind === k)])
  .filter(([, f]) => f.length)
  .map(
    ([k, f]) =>
      `<small>${k === "makes" ? "Made by" : "Proved by"}</small>${fileList(f)}`
  )
  .join("")}</details></footer>
</article>`;

// ---- one list of cards, put in the order of the chosen view by CSS, so no capture is carried twice
const changes = groups.flatMap((g) => g.changes);
const bySurface = surfaces.map((s) => ({
  ...s,
  cards: changes.filter((c) => c.surfaces.includes(s.name)),
  own: changes.filter((c) => c.surfaces[0] === s.name),
}));
// Each view numbers its headings and cards in one running sequence, so a card always sits between its heading and the next.
const place = new Map(changes.map((c) => [c.id, {}]));
const headAt = new Map();
const number = (view, sections, cardsOf) => {
  let at = 0;
  for (const x of sections) {
    headAt.set(`${view}-${x.id}`, ++at);
    for (const c of cardsOf(x)) place.get(c.id)[view] = ++at;
  }
};
number("g", groups, (g) => g.changes);
number("s", bySurface, (s) => s.own);
// A card shows under its first surface only; another surface it is on points to where it is.
const elsewhere = (s) => s.cards.filter((c) => c.surfaces[0] !== s.name);
const shownUnder = (s) =>
  [...new Set(elsewhere(s).map((c) => c.surfaces[0]))].map(md).join(" and ");
const surfaceNote = (s) => {
  const more = elsewhere(s).length;
  if (!more) return "";
  const shown = s.own.length
    ? `${more} more show under ${shownUnder(s)}`
    : `Its ${plural(more, "change")} show under ${shownUnder(s)}`;
  return `<p class="same">${shown}. Pick ${md(s.name)} on the left to see all ${s.cards.length} together.</p>`;
};
const heads = [
  ...groups.map(
    (g) =>
      `<header class="group in-group h-g-${g.id}" style="--o:${headAt.get(`g-${g.id}`)}"><div class="group-title"><h2>${md(g.name)}</h2><span class="count">${plural(g.changes.length, "change")}</span></div><p>${md(g.who)}</p>${g.when ? `<p><b>When</b>: ${md(g.when)}</p>` : ""}${g.differs ? `<p><b>Differs when</b>: ${md(g.differs)}</p>` : ""}<p class="chips">${[...new Set(g.changes.flatMap((c) => c.surfaces))].map(chip).join("")}</p></header>`
  ),
  ...bySurface.map(
    (s) =>
      `<header class="group in-surface h-s-${s.id}" style="--o:${headAt.get(`s-${s.id}`)}"><div class="group-title"><h2>${md(s.name)}</h2>${chip(s.consumers)}<span class="count own">${plural(s.own.length, "change")}</span><span class="count all">${plural(s.cards.length, "change")}</span></div><p>${md(s.what)}</p>${surfaceNote(s)}</header>`
  ),
];
const kinds = ["new", "changed", "removed"].filter((k) =>
  changes.some((c) => c.kind === k)
);
const levels = ["tested", "shown", "stated", "inferred"].filter((l) =>
  changes.some((c) => c.level === l)
);

// ---- the rules a script would otherwise apply
const free = (cls) => `:not(:has(.${cls}:checked))`;
const shows = (k, l) =>
  `.page:is(${free("fk")},:has(#k-${k}:checked)):is(${free("fl")},:has(#l-${l}:checked))`;
const rules = [
  ...kinds.flatMap((k) =>
    levels.map((l) => `${shows(k, l)} .card.k-${k}.l-${l}{display:block}`)
  ),
  ...groups.flatMap((g) =>
    g.changes.map(
      (c) => `${shows(c.kind, c.level)} .h-g-${g.id}{display:block}`
    )
  ),
  ...bySurface.flatMap((s) =>
    s.cards.map((c) => `${shows(c.kind, c.level)} .h-s-${s.id}{display:block}`)
  ),
  // "No change matches" goes once a card shows under the kind, evidence and story or surface picked.
  ...changes.map(
    (c) =>
      `${shows(c.kind, c.level)}:is(:has(#v-group:checked):is(:has(#pg-all:checked),:has(#pg-${c.group}:checked)),:has(#v-surface:checked):is(:has(#ps-all:checked),${c.surfaces.map((s) => `:has(#ps-${surfaceId[s]}:checked)`).join(",")})) .none{display:none}`
  ),
  ...groups.map(
    (g) =>
      `.page:has(#v-group:checked):has(#pg-${g.id}:checked) :is(.card:not(.g-${g.id}):not(:target),.group.in-group:not(.h-g-${g.id})){display:none!important}`
  ),
  ...bySurface.map(
    (s) =>
      `.page:has(#v-surface:checked):has(#ps-${s.id}:checked) :is(.card:not(.s-${s.id}):not(:target),.group.in-surface:not(.h-s-${s.id})){display:none!important}`
  ),
  ...bySurface.map(
    (s) =>
      `.page:has(#ps-${s.id}:checked) .h-s-${s.id}{order:0} .page:has(#ps-${s.id}:checked) .h-s-${s.id} :is(.same,.count.own){display:none} .page:has(#ps-${s.id}:checked) .h-s-${s.id} .count.all{display:inline}`
  ),
];
const radio = (name, id, label, count, checked) =>
  `<li><input type="radio" class="hidden" name="${name}" id="${id}"${checked ? " checked" : ""}><label for="${id}"><span>${label}</span>${count ? `<span>${count}</span>` : ""}</label></li>`;
const nav = `<nav class="review-nav"><fieldset class="switch"><legend class="hidden">Group the changes</legend><input type="radio" class="hidden" name="view" id="v-group" checked><label for="v-group">By story</label><input type="radio" class="hidden" name="view" id="v-surface"><label for="v-surface">By surface</label></fieldset>
<ul class="nav-list in-group">${radio("pg", "pg-all", "Everything", "", true)}${groups.map((g) => radio("pg", `pg-${g.id}`, md(g.name), g.changes.length)).join("")}</ul>
<ul class="nav-list in-surface">${radio("ps", "ps-all", "Everything", "", true)}${bySurface.map((s) => `<li class="nav-who"><small>${md(s.consumers)}</small></li>${radio("ps", `ps-${s.id}`, md(s.name), s.cards.length)}`).join("")}</ul></nav>`;
const filter = (cls, id, name, n) =>
  `<input type="checkbox" class="hidden ${cls}" id="${id}"><label for="${id}">${name}<span class="n">${n}</span></label>`;
const filterSet = (label, cls, items) =>
  `<div class="filter-set ${cls}" role="group" aria-label="${label}"><small>${label}</small>${items.join("")}</div>`;
const filters = `<div class="filters">${filterSet(
  "Change",
  "kinds",
  kinds.map((k) =>
    filter(
      "fk",
      `k-${k}`,
      `<span class="tag tag-${k}">${k}</span>`,
      changes.filter((c) => c.kind === k).length
    )
  )
)}${filterSet(
  "Evidence",
  "levels",
  levels.map((l) =>
    filter(
      "fl",
      `l-${l}`,
      `<span class="level l-${l}">${LEVEL_NAME[l]}</span>`,
      changes.filter((c) => c.level === l).length
    )
  )
)}</div>`;
// A filter that would show no card beside those picked in the other set is greyed out.
const dim = (own, ownCls, other, otherCls, has) =>
  own.map(
    (x) =>
      `.page:has(.${otherCls}:checked)${other
        .filter((y) => has(x, y))
        .map((y) => `:not(:has(#${otherCls[1]}-${y}:checked))`)
        .join(
          ""
        )} #${ownCls[1]}-${x}:not(:checked) + label{opacity:.35;pointer-events:none}`
  );
const holds = (k, l) => changes.some((c) => c.kind === k && c.level === l);
rules.push(
  ...dim(levels, "fl", kinds, "fk", (l, k) => holds(k, l)),
  ...dim(kinds, "fk", levels, "fl", holds)
);
const behind = lines.filter((l) => l.outcome.startsWith("behind the curtain"));
const tail = `<div class="behind">${behind.length ? `<details><summary>Behind the curtain: ${plural(fileCount(behind), "file")} that change no surface</summary>${fileList(behind, (l) => l.outcome.replace(/^behind the curtain:?\s*/, ""))}</details>` : ""}
<details><summary>Every changed line: ${plural(fileCount(lines), "file")}</summary>${fileList(lines, (l) => l.outcome)}</details></div>`;
const summary = changes.length
  ? `${plural(changes.length, "change")} on ${plural(surfaces.length, "surface")}, in ${plural(groups.length, "story", "stories")}.`
  : "No change on any surface.";

const body = changes.length
  ? `<div class="frame"><div class="workspace">${nav}
<section class="review-content">${filters}<div class="cards">${heads.join("\n")}${changes.map((c) => card(c, `--g:${place.get(c.id).g};--s:${place.get(c.id).s}`)).join("\n")}</div>
<p class="none muted">No change matches.</p>
${tail}
</section></div></div>`
  : tail;
const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Product surface review</title><style>${readFileSync(new URL("page.css", import.meta.url), "utf8")}${[...new Set(rules)].join("\n")}</style></head>
<body><div class="page">
<h1>${md(data.title)}</h1>
<p class="summary">${summary}${data.about ? ` ${md(data.about)}` : ""}</p>
${data.bugs.length ? `<section class="bugs"><h2>${plural(data.bugs.length, "possible bug")}</h2><ul>${data.bugs.map((b) => `<li>${b.status ? `<span class="tag">${md(b.status)}</span> ` : ""}${md(b.text)} <a href="#${b.change}">See the change</a></li>`).join("")}</ul></section>` : ""}
${body}</div></body></html>
`;
const size = Buffer.byteLength(html);
if (size > MAX_BYTES) {
  problems.push(
    `The page would be ${(size / 1048576).toFixed(1)} MB, over ${MAX_BYTES / 1048576} MB, mostly its images: give smaller ones, such as WebP at the width a reader needs.`
  );
  stop();
}
writeFileSync(outFile, html);
console.log(
  `Wrote ${outFile}: ${plural(changes.length, "change")}, ${zooms ? plural(zooms, "capture pair") : "no captures"}${fullSize ? `; ${fullSize} PNG or JPEG captures stay full size: neither cwebp nor ffmpeg converted them` : ""}, ${(size / 1024).toFixed(0)} KB.${stills.length ? `\nThese recordings show as their last frame:\n${stills.map((s) => `- ${s}`).join("\n")}` : ""}`
);
