// SPIKE (one window), do not merge: the Inspector's window of a Session
// that records too. Opens the inbox fixture in a Session, then that
// Session's Inspector window.
//
//   node spike/one-window.mjs                 opens both in visible browsers: you record
//   node spike/one-window.mjs --shots=<dir>   a scripted flow, with a screenshot of each state
//   node spike/one-window.mjs --concept=lens  starts on concept A, "Record lens"
//
// Run it from apps/recorder-fixture, after `pnpm turbo build --filter=@ayme-dev/cli...`.
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const project = fileURLToPath(new URL("..", import.meta.url));
const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, value = "true"] = arg.replace(/^--/, "").split("=");
    return [key, value];
  })
);
const shots = args.get("shots");
const manual = shots === undefined;
const concept = args.get("concept") ?? "timeline";

const cliManifest = createRequire(import.meta.url).resolve(
  "@ayme-dev/cli/package.json"
);
const ayme = join(
  dirname(cliManifest),
  JSON.parse(await readFile(cliManifest, "utf8")).bin.ayme
);
const session = `one-window-${process.pid}`;
const env = { ...process.env, AYME_SESSION: session };

/** Runs `ayme <args>` in the fixture project and resolves with its output. */
const run = (...commandArgs) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [ayme, ...commandArgs], {
      cwd: project,
      env,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("exit", (code) =>
      code === 0 ? resolve(stdout) : reject(new Error(stderr || stdout))
    );
  });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const TYPES = { ".html": "text/html", ".js": "text/javascript" };
const server = createServer(async (request, response) => {
  const path = new URL(request.url, "http://x").pathname;
  try {
    const body = await readFile(join(project, "app", path));
    response.writeHead(200, {
      "content-type": TYPES[extname(path)] ?? "text/plain",
    });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

let windowBrowser;
const cleanUp = async () => {
  await windowBrowser?.close().catch(() => {});
  await run("close").catch(() => {});
  server.close();
};
process.on("SIGINT", () => void cleanUp().then(() => process.exit(130)));

try {
  // 1. The Session: it builds the project's Page Objects and opens the page.
  const opened = JSON.parse(
    await run(
      "open",
      `${origin}/inbox.html`,
      ...(manual ? ["--headed"] : []),
      "--json"
    )
  );
  const address = /https?:\/\/[\w.]+:\d+/.exec(JSON.stringify(opened))[0];
  // 2. Its Inspector window, in a browser of its own: the Recorder records
  // every page of the Session's browser, the window's too if it were there.
  const inspect = await run("inspect", "--json");
  const windowUrl = /https?:\/\/[\w.]+:\d+\/inspector/.exec(inspect)[0];
  console.log(`Session "${session}" on ${address}`);
  console.log(`Inspector window: ${windowUrl}?concept=${concept}`);

  windowBrowser = await chromium.launch({ headless: !manual });
  const context = await windowBrowser.newContext({
    viewport: manual ? null : { width: 1180, height: 820 },
  });
  // The window mounts in a closed shadow root, which this script's locators
  // cannot reach: open it, as the Inspector's own dogfooding does.
  if (!manual) {
    await context.addInitScript(() => {
      const attachShadow = window.Element.prototype.attachShadow;
      window.Element.prototype.attachShadow = function (init) {
        return attachShadow.call(
          this,
          this.localName === "ayme-inspector" ? { ...init, mode: "open" } : init
        );
      };
    });
  }
  const panel = await context.newPage();
  await panel.goto(`${windowUrl}?concept=${concept}`);

  if (manual) {
    console.log(
      "Press Record in the window, use the inbox, then Finish. Ctrl+C here ends the Session."
    );
    await new Promise(() => {});
  } else {
    await mkdir(shots, { recursive: true });
    try {
      await scripted(panel, address);
    } catch (error) {
      // What the window showed when the flow stopped: the fastest way to see why.
      await panel.screenshot({ path: join(shots, "00-stopped-here.png") });
      console.log(await panel.locator("body").ariaSnapshot());
      throw error;
    }
  }
} finally {
  await cleanUp();
}

/** The flow of the screenshots: a person at the window and at the page,
 * and an agent that calls a Page Object Tool. */
async function scripted(panel, address) {
  const shot = async (name) => {
    await pause(350);
    await panel.screenshot({ path: join(shots, `${name}.png`) });
    console.log(`shot ${name}`);
  };
  const failures = [];
  const failed = (text) => {
    failures.push(text);
    console.log(text);
  };
  panel.on("pageerror", (error) => failed(`pageerror ${error}`));
  panel.on("console", (message) => {
    if (message.type() === "error") failed(`console ${message.text()}`);
  });
  const button = (name) => panel.getByRole("button", { name, exact: true });
  const activity = panel.getByRole("region", { name: "Activity" });

  // A person at the page: raw input over this script's own connection.
  const browser = await chromium.connectOverCDP(address);
  const page = browser
    .contexts()
    .flatMap((open) => open.pages())
    .find((open) => open.url().startsWith(origin));
  const devtools = await page.context().newCDPSession(page);
  const click = async (target) => {
    const box = await target.boundingBox();
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const mouse = { ...at, button: "left", clickCount: 1 };
    await devtools.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      ...at,
    });
    await devtools.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      ...mouse,
    });
    await devtools.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      ...mouse,
    });
    // As a person does between two things: the page settles and is read.
    await pause(1500);
  };
  const messages = page
    .getByRole("list", { name: "Messages", exact: true })
    .getByRole("listitem");
  /** The agent's part: one call of a Page Object Tool in the same Session. */
  const addMessage = (subject) =>
    run(
      "call",
      "InboxPage.addMessage",
      "--params",
      JSON.stringify({ subject })
    );

  await activity.waitFor();
  // An agent's Run before anything is recorded.
  await addMessage("Lunch on Friday");
  await pause(600);
  await shot("01-nothing-recorded-yet");

  await button("Record").click();
  await button("Stop").waitFor({ timeout: 30_000 });
  await pause(1200);
  await click(messages.nth(1).getByRole("button", { name: "Star" }));
  await click(messages.nth(1).getByRole("button", { name: "Archive" }));
  await shot("02-recording");
  await click(page.getByRole("button", { name: "Confirm archive" }));
  await shot("03-a-step-changed-page-objects");

  // The agent works in the same Session while the person records.
  await addMessage("Dentist on Monday");
  await pause(2500);
  await shot("04-a-run-arrives-while-recording");

  // A Run that fails: a Page Object the page no longer has.
  await run(
    "call",
    "InboxMessage.toggleStar",
    "--params",
    JSON.stringify({ id: "po999" })
  ).catch(() => {});
  await pause(800);
  await shot("05-a-failed-run");

  await button("Give Activity the whole window").click();
  await shot("06-activity-takes-the-window");
  await button("Show the page").click();

  await panel.setViewportSize({ width: 420, height: 820 });
  await shot("07-narrow");
  await panel.setViewportSize({ width: 1180, height: 820 });

  // The theme button moves System, Light, Dark, and back to System.
  const theme = panel.getByRole("button", { name: /^Theme: / });
  await theme.click();
  await theme.click();
  await shot("08-dark");
  await theme.click();

  await panel.getByRole("radio", { name: "Record lens" }).click();
  await shot("09-concept-a-other-lens");
  await panel.getByRole("radio", { name: "Record", exact: true }).click();
  await shot("10-concept-a-record-lens");
  await panel.getByRole("radio", { name: "One timeline" }).click();

  await button("Finish").click();
  await panel.getByText("Saved", { exact: true }).waitFor({ timeout: 30_000 });
  await addMessage("After the recording");
  await pause(800);
  await shot("11-finished-with-a-package");

  await browser.close().catch(() => {});
  console.log(failures.length ? failures.join("\n") : "no page errors");
}
