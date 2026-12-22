// SPIKE (one window), do not merge: films the app and the ayme window side
// by side while a person records and an agent's Run lands in the same
// list. It takes pictures of both pages of a running `review.mjs start
// plain` and leaves the frames for ffmpeg to join.
//
//   REVIEW_DIR=<dir> node spike/film.mjs <frames dir>
//
// Run it from apps/recorder-fixture. It prints the frame rate to give ffmpeg.
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { chromium } from "@playwright/test";

const frames = process.argv[2];
const stateDir = process.env.REVIEW_DIR ?? join(tmpdir(), "ayme-one-window");
const state = JSON.parse(await readFile(join(stateDir, "plain.json"), "utf8"));
const cliManifest = createRequire(import.meta.url).resolve(
  "@ayme-dev/cli/package.json"
);
const ayme = join(
  dirname(cliManifest),
  JSON.parse(await readFile(cliManifest, "utf8")).bin.ayme
);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The agent's command in the Session, as a coding agent would run it. */
const agent = (tool, params) =>
  new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [ayme, "call", tool, "--params", JSON.stringify(params)],
      {
        cwd: state.project,
        env: { ...process.env, AYME_SESSION: state.session },
        stdio: "ignore",
      }
    );
    child.on("exit", resolve);
  });

const appBrowser = await chromium.connectOverCDP(state.appCdp);
const winBrowser = await chromium.connectOverCDP(state.windowCdp);
const app = appBrowser
  .contexts()
  .flatMap((context) => context.pages())
  .find((page) => page.url().includes("inbox.html"));
const win = winBrowser.contexts()[0].pages()[0];
await globalThis.fetch(`${state.control}/?w=560&h=760`);
await app.setViewportSize({ width: 760, height: 760 });
await mkdir(frames, { recursive: true });

let filming = true;
let count = 0;
const started = Date.now();
const film = (async () => {
  while (filming) {
    const name = String(count).padStart(5, "0");
    await Promise.all([
      app.screenshot({ path: join(frames, `app-${name}.jpg`), quality: 85 }),
      win.screenshot({ path: join(frames, `win-${name}.jpg`), quality: 85 }),
    ]);
    count += 1;
  }
})();

const inWindow = (name) =>
  win.getByRole("button", { name, exact: true }).first();
const row = (index) =>
  app
    .getByRole("list", { name: "Messages", exact: true })
    .getByRole("listitem")
    .nth(index);

await pause(1500);
// The agent works: its Runs arrive as lines.
await agent("InboxPage.addMessage", { subject: "Lunch on Friday" });
await pause(1500);
// The person records.
await inWindow("Record").click();
await inWindow("Stop").waitFor({ timeout: 30_000 });
await pause(1500);
await row(0)
  .getByRole("button", { name: /Star|Unstar/ })
  .click();
await pause(2200);
await row(1).getByRole("button", { name: "Archive" }).click();
await pause(1500);
await app.getByRole("button", { name: "Confirm archive" }).click();
await pause(2500);
// The agent's Run lands in the same list, with the steps it made.
await agent("InboxPage.addMessage", { subject: "From your agent" });
await pause(3500);
await row(2)
  .getByRole("button", { name: /Star|Unstar/ })
  .click();
await pause(2500);
await inWindow("Finish").click();
await inWindow("Record").waitFor({ timeout: 30_000 });
await pause(2000);
await agent("InboxPage.addMessage", { subject: "After the recording" });
await pause(2500);

filming = false;
await film;
const seconds = (Date.now() - started) / 1000;
console.log(
  `frames=${count} seconds=${seconds.toFixed(1)} rate=${(count / seconds).toFixed(2)}`
);
await appBrowser.close();
await winBrowser.close();
