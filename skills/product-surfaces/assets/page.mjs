// Draws a product surface review as one HTML file:
//   node <this skill>/assets/page.mjs <review.md> <page.json> [<out.html>]
//
// review.md holds the change ledger, alone or inside the review's `Change ledger` block. page.json
// holds what the ledger does not: see PageData below. The file it writes runs no script and loads
// nothing, since some hosts show a page only that way: its controls are CSS, its images are inside.
// Paths in page.json are relative to page.json. It writes nothing and lists every problem when the
// two disagree. Needs Node 18 or newer, and nothing to install.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { inflateSync } from "node:zlib";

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
 * @property {string} file An image file: PNG, JPEG, GIF or WebP.
 * @property {string} alt What it shows, as the report's alt text says it.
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

// ---- the ledger, read from its tables. Headings of any level, or bold, mark its parts.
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
  [...text.matchAll(/C(\d+)(?:\s*-\s*C?(\d+))?/g)].flatMap(([, a, b]) =>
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
    const [, id, heading] = part.match(/^\S+\s*(C\d+)\s+(.*?)(?:\*\*|$)/m);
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
      same: part.match(/^(?:\*\*)?No change:?(?:\*\*)?:?\s+(.*)$/m)?.[1],
    };
  });
// The least certain of a change's rows decides its tag; rows whose After is "same" changed nothing.
const LEVELS = [
  ["inferred", /inferred/i],
  ["stated", /^stated/i],
  ["shown", /^shown running/i],
  ["tested", /^tested/i],
];
const LEVEL_NAME = {
  tested: "Tested",
  shown: "Shown running",
  stated: "Stated in the code",
  inferred: "Inferred",
};
for (const c of ledgerChanges) {
  const changed = c.rows.filter((row) => row.after !== "same");
  c.level =
    LEVELS.find(([, re]) =>
      changed.some((row) => re.test(row.certainty))
    )?.[0] ?? "stated";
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
  .filter((l) => /^\s*-\s/.test(l));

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
  ["image/webp", "52494646"],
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
  const type = IMAGE.find(
    ([, magic]) => bytes.subarray(0, magic.length / 2).toString("hex") === magic
  )?.[0];
  if (!type)
    return problems.push(
      `${where}.file: ${shot.file} is not a PNG, JPEG, GIF or WebP image.`
    );
  return { file, bytes, type, alt: shot.alt };
};

// ---- captures: where a before and an after differ, and the images made small
const WIDTH = 1400; // Wide enough to read a screen's labels when zoomed, small enough for the page's budget.
const CELL = 8; // Pixels compared as one cell; a cell differs when any of its pixels does.
// Decodes an 8-bit, non-interlaced RGB or RGBA PNG, as browsers' screenshots are. Others give no marks.
function pixels(bytes) {
  if (bytes.subarray(0, 4).toString("hex") !== "89504e47") return;
  let at = 8;
  let header;
  const idat = [];
  while (at < bytes.length) {
    const length = bytes.readUInt32BE(at);
    const kind = bytes.toString("latin1", at + 4, at + 8);
    const chunk = bytes.subarray(at + 8, at + 8 + length);
    if (kind === "IHDR") header = chunk;
    if (kind === "IDAT") idat.push(chunk);
    at += 12 + length;
  }
  const [width, height] = [header.readUInt32BE(0), header.readUInt32BE(4)];
  const channels = { 2: 3, 6: 4 }[header[9]];
  if (header[8] !== 8 || !channels || header[12] !== 0) return;
  const raw = inflateSync(Buffer.concat(idat));
  const row = width * channels;
  const data = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)];
    const line = raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1));
    for (let x = 0; x < row; x++) {
      const a = x >= channels ? data[y * row + x - channels] : 0;
      const b = y ? data[(y - 1) * row + x] : 0;
      const c = x >= channels && y ? data[(y - 1) * row + x - channels] : 0;
      const p = a + b - c;
      const paeth =
        Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
          ? a
          : Math.abs(p - b) <= Math.abs(p - c)
            ? b
            : c;
      const add = [0, a, b, (a + b) >> 1, paeth][filter];
      data[y * row + x] = (line[x] + add) & 255;
    }
  }
  return { width, height, channels, data };
}
// The boxes, in percent of the image, around the regions where two same-sized screenshots differ.
function differences(before, after) {
  const [one, two] = [pixels(before.bytes), pixels(after.bytes)];
  if (!one || !two || one.width !== two.width || one.height !== two.height)
    return [];
  const cols = Math.ceil(one.width / CELL);
  const rows = Math.ceil(one.height / CELL);
  const changed = new Uint8Array(cols * rows);
  for (let y = 0; y < one.height; y++)
    for (let x = 0; x < one.width; x++) {
      const [i, j] = [
        (y * one.width + x) * one.channels,
        (y * one.width + x) * two.channels,
      ];
      const delta =
        Math.abs(one.data[i] - two.data[j]) +
        Math.abs(one.data[i + 1] - two.data[j + 1]) +
        Math.abs(one.data[i + 2] - two.data[j + 2]);
      if (delta > 24)
        changed[Math.floor(y / CELL) * cols + Math.floor(x / CELL)] = 1;
    }
  // Cells within two of each other belong to one region, so a changed line of text is one box.
  const seen = new Uint8Array(cols * rows);
  const boxes = [];
  let area = 0;
  for (let start = 0; start < changed.length; start++) {
    if (!changed[start] || seen[start]) continue;
    const box = { x0: cols, y0: rows, x1: 0, y1: 0, cells: 0 };
    const todo = [start];
    seen[start] = 1;
    while (todo.length) {
      const cell = todo.pop();
      const [cx, cy] = [cell % cols, Math.floor(cell / cols)];
      Object.assign(box, {
        x0: Math.min(box.x0, cx),
        y0: Math.min(box.y0, cy),
        x1: Math.max(box.x1, cx),
        y1: Math.max(box.y1, cy),
        cells: box.cells + 1,
      });
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const [nx, ny] = [cx + dx, cy + dy];
          const next = ny * cols + nx;
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          if (changed[next] && !seen[next]) ((seen[next] = 1), todo.push(next));
        }
    }
    area += (box.x1 - box.x0 + 1) * (box.y1 - box.y0 + 1);
    boxes.push(box);
  }
  // When most of the screen changed, boxes point at nothing in particular.
  if (area > cols * rows * 0.4) return [];
  const pad = 0.5;
  return boxes.map((b) => ({
    left: Math.max(0, ((b.x0 - pad) / cols) * 100),
    top: Math.max(0, ((b.y0 - pad) / rows) * 100),
    width: ((b.x1 - b.x0 + 1 + 2 * pad) / cols) * 100,
    height: ((b.y1 - b.y0 + 1 + 2 * pad) / rows) * 100,
  }));
}
// A PNG or JPEG becomes a WebP at most WIDTH wide, with cwebp or ffmpeg when either is installed.
const scratch = mkdtempSync(path.join(tmpdir(), "review-page-"));
process.on("exit", () => rmSync(scratch, { recursive: true, force: true }));
let converter;
let fullSize = 0;
function small(shot) {
  if (!["image/png", "image/jpeg"].includes(shot.type)) return shot;
  const out = path.join(scratch, `${Math.random().toString(36).slice(2)}.webp`);
  const width = pixels(shot.bytes)?.width ?? WIDTH;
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
  for (const [tool, args] of tools.filter(
    ([name]) => !converter || name === converter
  )) {
    try {
      execFileSync(tool, args, { stdio: "ignore" });
      converter = tool;
      return { ...shot, bytes: readFileSync(out), type: "image/webp" };
    } catch {}
  }
  fullSize++;
  return shot;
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
      const captures = (c.captures ?? []).map((pair, k) => ({
        before:
          pair.before && image(pair.before, `${at}.captures[${k}].before`),
        after: pair.after && image(pair.after, `${at}.captures[${k}].after`),
      }));
      return {
        ...found,
        ...c,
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
if (data.bugs.length !== ledgerBugs.length)
  problems.push(
    `The ledger lists ${ledgerBugs.length} possible bugs and bugs holds ${data.bugs.length}.`
  );
if (problems.length) stop();
let marked = 0;
const uri = (shot) =>
  `data:${shot.type};base64,${shot.bytes.toString("base64")}`;
for (const c of groups.flatMap((g) => g.changes))
  c.captures = c.captures.map(({ before, after }) => {
    const marks = before && after ? differences(before, after) : [];
    if (marks.length) marked++;
    const draw = (shot) =>
      shot && { src: uri(small(shot)), alt: shot.alt, marks };
    return { before: draw(before), after: draw(after) };
  });

// ---- text
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const out = (url, label) =>
  `<a href="${url}" target="_blank" rel="noopener">${label}</a>`;
const md = (t) =>
  esc(t)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|\s)_([^_]+)_(?=\W|$)/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label, url) =>
      out(url, label)
    );
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const lineLink = (state, file, range) => {
  const template = data.lines?.[state];
  if (!template) return esc(range);
  const [from, to = from] = range.split("-");
  return out(
    template
      .replaceAll("{path}", file)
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
          const range = item.match(/\d+(-\d+)?/)?.[0];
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
              `<label for="${id}" class="shot"><img src="${s.src}" alt="${esc(s.alt)}">${s.marks.map((m) => `<span class="mark" style="left:${m.left.toFixed(2)}%;top:${m.top.toFixed(2)}%;width:${m.width.toFixed(2)}%;height:${m.height.toFixed(2)}%"></span>`).join("")}</label><p class="caption">${md(s.alt)}</p>`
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
const place = new Map(changes.map((c) => [c.id, {}]));
groups.forEach((g, n) =>
  g.changes.forEach((c, m) => (place.get(c.id).g = (n + 1) * 100 + m + 1))
);
bySurface.forEach((s, n) =>
  s.own.forEach((c, m) => (place.get(c.id).s = (n + 1) * 100 + m + 1))
);
// A surface that shows none of its changes first, such as one that hosts another, points to where they are.
const shownUnder = (s) =>
  [...new Set(s.cards.map((c) => c.surfaces[0]))].map(md).join(" and ");
const heads = [
  ...groups.map(
    (g, n) =>
      `<header class="group in-group h-g-${g.id}" style="--o:${(n + 1) * 100}"><div class="group-title"><h2>${md(g.name)}</h2><span class="count">${plural(g.changes.length, "change")}</span></div><p>${md(g.who)}</p>${g.when ? `<p><b>When</b>: ${md(g.when)}</p>` : ""}${g.differs ? `<p><b>Differs when</b>: ${md(g.differs)}</p>` : ""}<p class="chips">${[...new Set(g.changes.flatMap((c) => c.surfaces))].map(chip).join("")}</p></header>`
  ),
  ...bySurface.map(
    (s, n) =>
      `<header class="group in-surface h-s-${s.id}" style="--o:${(n + 1) * 100}"><div class="group-title"><h2>${md(s.name)}</h2>${chip(s.consumers)}<span class="count">${plural(s.cards.length, "change")}</span></div><p>${md(s.what)}</p>${s.own.length ? "" : `<p class="same">Its ${plural(s.cards.length, "change")} show under ${shownUnder(s)}. Pick ${md(s.name)} on the left to see only those.</p>`}</header>`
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
  ...changes.map((c) => `${shows(c.kind, c.level)} .none{display:none}`),
  ...groups.map(
    (g) =>
      `.page:has(#v-group:checked):has(#pg-${g.id}:checked) :is(.card:not(.g-${g.id}),.group.in-group:not(.h-g-${g.id})){display:none!important}`
  ),
  ...bySurface.map(
    (s) =>
      `.page:has(#v-surface:checked):has(#ps-${s.id}:checked) :is(.card:not(.s-${s.id}),.group.in-surface:not(.h-s-${s.id})){display:none!important}`
  ),
  ...bySurface
    .filter((s) => !s.own.length)
    .map(
      (s) =>
        `.page:has(#ps-${s.id}:checked) .h-s-${s.id}{order:0} .page:has(#ps-${s.id}:checked) .h-s-${s.id} .same{display:none}`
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
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Product surface review</title><style>${readFileSync(new URL("page.css", import.meta.url), "utf8")}${rules.join("\n")}</style></head>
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
  `Wrote ${outFile}: ${plural(changes.length, "change")}, ${zooms ? `${plural(zooms, "capture pair")}, ${marked} with the differences marked` : "no captures"}${fullSize ? `; ${fullSize} PNG or JPEG captures stay full size, since no cwebp or ffmpeg was found` : ""}, ${(size / 1024).toFixed(0)} KB.`
);
