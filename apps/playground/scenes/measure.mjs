// SPIKE: the scripted run. Behind each scene's layer it calls one click tool
// and two typing tools through a real Session, once per variant, and records
// the listing, the message, the time and what the page says really changed.
//
//   pnpm -C apps/playground exec vite build
//   node apps/playground/scenes/measure.mjs <results.json> [screenshot folder]
/* global process, console, performance, fetch, scrollY -- run by Node, and in part in the page */
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "@playwright/test";

const [results = "results.json", shots] = process.argv.slice(2);
const here = import.meta.dirname;
const cli = path.resolve(here, "../../../packages/cli/dist/cli.mjs");
const port = 4197;
const scenes = ["modal", "library", "overlay", "footer", "menu"];
const variants = [
  { variant: "today", folder: "plain", reach: "" },
  { variant: "D, no guard", folder: "plain", reach: "marks" },
  { variant: "D, guard", folder: "guarded", reach: "marks" },
  { variant: "C, no guard", folder: "plain", reach: "none" },
];
const actions = [
  { action: "click", tool: "ListItem.archive" },
  { action: "typing", tool: "NewItemForm.add", args: { text: "Buy milk" } },
  {
    action: "typing, no root",
    tool: "QuickAdd.add",
    params: { text: "Buy milk" },
  },
];

const logFile = path.join(mkdtempSync(path.join(tmpdir(), "scenes-")), "log");
writeFileSync(logFile, "");
const events = () =>
  readFileSync(logFile, "utf8").split("\n").filter(Boolean).map(JSON.parse);

const server = spawn(
  "pnpm",
  ["exec", "vite", "preview", "--port", String(port), "--strictPort"],
  {
    cwd: path.dirname(here),
    env: { ...process.env, SCENE_LOG: logFile },
    detached: true,
    stdio: "ignore",
  }
);
const rows = [];
try {
  await reachable(`http://127.0.0.1:${port}/`);
  for (const { variant, folder, reach } of variants) {
    const ayme = (...args) => run(folder, reach, args);
    const opened = await ayme("open", `http://127.0.0.1:${port}/`);
    const address = /http:\/\/127\.0\.0\.1:\d+(?=\D*$)/.exec(opened.text)?.[0];
    if (!address) throw new Error(`No address in: ${opened.text}`);
    const browser = await chromium.connectOverCDP(address);
    try {
      const page = browser.contexts()[0].pages()[0];
      for (const scene of scenes)
        for (const { action, tool, args, params } of actions) {
          await page.goto(`http://127.0.0.1:${port}/?scene=${scene}&host=off`);
          await page.getByTestId("row").nth(29).waitFor({ state: "attached" });
          await sleep(400);
          if (shots && variant === "today" && action === "click")
            await page.screenshot({ path: path.join(shots, `${scene}.png`) });
          const tree = await ayme("page-objects");
          const listing = await ayme("tools");
          const id = idOf(tree.text, tool);
          const before = events().length;
          const scrolled = await page.evaluate(() => scrollY);
          const called = await ayme(
            "call",
            tool,
            "--params",
            JSON.stringify(params ?? { id, ...(args && { args }) })
          );
          await sleep(300);
          rows.push({
            variant,
            scene,
            action,
            tool,
            listed: listing.text
              .split("\n")
              .find((line) => line.includes(tool))
              ?.trim(),
            listingMs: tree.ms,
            ok: called.ok,
            ms: called.ms,
            message: called.text,
            changed: events()
              .slice(before)
              .map(({ what, detail }) => `${what}: ${detail}`),
            left: await page.getByTestId("new-item").inputValue(),
            scrolledBy: (await page.evaluate(() => scrollY)) - scrolled,
          });
          console.log(JSON.stringify(rows.at(-1)));
        }
    } finally {
      await browser.close().catch(() => {});
      await ayme("close");
    }
  }
} finally {
  process.kill(-server.pid);
  writeFileSync(results, JSON.stringify(rows, null, 2));
}

/** Item 5's row for the row tool, else the form. */
function idOf(tree, tool) {
  if (tool === "ListItem.archive")
    // By place: behind a layer that hides the page, the tree has no names.
    return [...tree.matchAll(/ListItem (po\d+)/g)][4]?.[1];
  return /NewItemForm (po\d+)/.exec(tree)?.[1];
}

function run(folder, reach, args) {
  const started = performance.now();
  return new Promise((resolve) =>
    execFile(
      process.execPath,
      [cli, ...args],
      {
        cwd: path.join(here, folder),
        env: { ...process.env, AYME_REACH: reach },
      },
      (error, stdout, stderr) =>
        resolve({
          ok: !error,
          ms: Math.round(performance.now() - started),
          text: `${stdout}${stderr}`.trim(),
        })
    )
  );
}

async function reachable(url) {
  for (let tries = 0; tries < 50; tries++) {
    if (await fetch(url).catch(() => undefined)) return;
    await sleep(200);
  }
  throw new Error(`${url} did not answer.`);
}
