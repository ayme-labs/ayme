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
