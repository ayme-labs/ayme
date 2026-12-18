// Draws the product-surfaces skill's review page from the skill's own examples: the change ledger
// in references/changes.md and the page.json in references/page.md, so neither drifts from the script.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const skill = new URL("../skills/product-surfaces/", import.meta.url);
const block = (file, lang) =>
  readFileSync(new URL(file, skill), "utf8").match(
    new RegExp("```" + lang + "\\n([^]*?)\\n```")
  )[1];
const ledger = block("references/changes.md", "markdown");
const example = JSON.parse(block("references/page.md", "json"));

const dir = mkdtempSync(path.join(tmpdir(), "product-surfaces-page-"));
after(() => rmSync(dir, { recursive: true, force: true }));
writeFileSync(path.join(dir, "review.md"), ledger);
// A WebP header is all the script reads before it puts an image inside the page.
const webp = Buffer.from("RIFF\0\0\0\0WEBPVP8 ", "latin1");
for (const pair of example.groups.flatMap((g) =>
  g.changes.flatMap((c) => c.captures ?? [])
))
  for (const shot of [pair.before, pair.after])
    writeFileSync(path.join(dir, shot.file), webp);

const draw = (data) => {
  writeFileSync(path.join(dir, "page.json"), JSON.stringify(data));
  const out = path.join(dir, "review.html");
  rmSync(out, { force: true });
  const run = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("assets/page.mjs", skill)),
      path.join(dir, "review.md"),
      path.join(dir, "page.json"),
      out,
    ],
    { encoding: "utf8" }
  );
  return { ...run, html: run.status === 0 ? readFileSync(out, "utf8") : "" };
};

test("draws the page from the skill's examples", () => {
  const { status, stderr, html } = draw(example);
  assert.equal(status, 0, stderr);
  assert.match(html, /The checkout asks for a delivery date/);
  assert.match(html, /<b>Differs when<\/b>/);
  assert.match(html, /src="data:image\/webp;base64,/);
  assert.match(
    html,
    /href="https:\/\/git\.example\.com\/shop\/blob\/4c1e2a9\/web\/checkout\/Checkout\.vue#L12-L40"/
  );
  assert.match(html, /Analytics: <code>track/);
  assert.doesNotMatch(html, /<script/);
});

test("lists a change of the ledger that no group shows, and writes nothing", () => {
  const data = structuredClone(example);
  data.groups[0].changes.pop();
  const { status, stderr } = draw(data);
  assert.equal(status, 1);
  assert.match(stderr, /C2 "Place order \(action\)" is in no group/);
});

test("keeps every card under its own heading when a story has over 100 changes", () => {
  const n = 101;
  const ids = Array.from({ length: n }, (_, i) => `C${i + 1}`);
  const big = `## Changed lines

| File | Lines | Outcome |
| ---- | ----- | ------- |
| a.ts | 1-2   | makes C1-C${n} |

## Changes
${ids
  .map(
    (id) => `
### ${id} Item ${id} (content, Storefront)

| Condition | Before | After | Certainty |
| --------- | ------ | ----- | --------- |
| always    | old    | new   | inferred  |
`
  )
  .join("")}`;
  writeFileSync(path.join(dir, "review.md"), big);
  const change = (id) => ({
    id,
    title: `Item ${id}`,
    surfaces: ["Storefront"],
    notice: "It changes.",
  });
  const { status, stderr, html } = draw({
    title: "Many changes",
    surfaces: [example.surfaces[0]],
    groups: [
      { name: "First", who: "All.", changes: ids.slice(0, -1).map(change) },
      { name: "Second", who: "All.", changes: ids.slice(-1).map(change) },
    ],
  });
  writeFileSync(path.join(dir, "review.md"), ledger);
  assert.equal(status, 0, stderr);
  const at = (re) => +html.match(re)[1];
  const last = new RegExp(`id="C${n - 1}"[^>]*--g:(\\d+)`);
  assert.ok(at(last) < at(/h-g-1" style="--o:(\d+)"/));
  assert.ok(at(/id="C1"[^>]*--g:(\d+)/) > at(/h-g-0" style="--o:(\d+)"/));
});

test("takes a recording as a capture, and writes nothing when it cannot draw it", () => {
  // An MP4 header with no video in it: no ffmpeg can take a frame from it, installed or not.
  writeFileSync(
    path.join(dir, "broken.mp4"),
    Buffer.from("\0\0\0\x20ftypisom", "latin1")
  );
  const data = structuredClone(example);
  data.groups[0].changes[0].captures[0].after.file = "broken.mp4";
  const { status, stderr } = draw(data);
  assert.equal(status, 1);
  assert.match(
    stderr,
    /broken\.mp4 is a recording, and ffmpeg could not take a frame/
  );
});
