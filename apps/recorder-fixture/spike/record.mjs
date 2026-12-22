// SPIKE (recorder Page Objects): records the inbox fixture with the built
// `ayme` command, beside a Session that reads the project's Page Objects.
//
//   node spike/record.mjs                 a scripted flow, then the package's path
//   node spike/record.mjs --manual        opens a visible browser: you click, then Finish
//   node spike/record.mjs --headed        the scripted flow in a visible browser
//   node spike/record.mjs --rows=5000     a large page
//   node spike/record.mjs --no-page-objects   the same recording without them
//   node spike/record.mjs --flow=navigate|redraw|measure|half
//
// Run it from apps/recorder-fixture, after `pnpm turbo build --filter=@ayme-dev/cli...`.
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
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
const rows = Number(args.get("rows") ?? 4);
const flow = args.get("flow") ?? "demo";
const manual = args.has("manual");
const headed = args.has("headed");
const withPageObjects = !args.has("no-page-objects");
const out = args.get("out");
const quiet = args.has("quiet");
const log = (...parts) => quiet || console.log(...parts);

const cliManifest = createRequire(import.meta.url).resolve(
  "@ayme-dev/cli/package.json"
);
const ayme = join(
  dirname(cliManifest),
  JSON.parse(await readFile(cliManifest, "utf8")).bin.ayme
);
const session = `spike-${process.pid}`;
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
const url = `${origin}/inbox.html${rows === 4 ? "" : `?rows=${rows}`}`;

let capture;
const cleanUp = async () => {
  capture?.kill("SIGINT");
  await run("close").catch(() => {});
  server.close();
};
process.on("SIGINT", () => void cleanUp().then(() => process.exit(130)));

try {
  // 1. The Session: it builds the project's Page Objects and opens the page.
  const opened = JSON.parse(
    await run("open", url, ...(manual || headed ? ["--headed"] : []), "--json")
  );
  const address = /https?:\/\/[\w.]+:\d+/.exec(JSON.stringify(opened))[0];
  log(`Session "${session}" on ${address}`);

  // 2. The Recorder joins that browser.
  const timings = out ? `${out}.reads.json` : undefined;
  capture = spawn(process.execPath, [ayme, "capture", `--cdp=${address}`], {
    cwd: project,
    env: {
      ...env,
      ...(withPageObjects ? {} : { AYME_SPIKE_NO_PAGE_OBJECTS: "1" }),
      ...(timings ? { AYME_SPIKE_TIMINGS: timings } : {}),
    },
  });
  let printed = "";
  capture.stdout.on("data", (chunk) => (printed += chunk));
  capture.stderr.on("data", (chunk) => (printed += chunk));
  const ended = new Promise((resolve) => capture.on("exit", resolve));
  const printedLine = async (pattern) => {
    for (;;) {
      const found = pattern.exec(printed);
      if (found) return found;
      if (capture.exitCode !== null) throw new Error(printed);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  const [, windowUrl] = await printedLine(/Recorder UI: (\S+)/);
  log(`Recorder window: ${windowUrl}`);

  if (manual) {
    log(
      "Press Record in the page's toolbar or in the window, click, then Finish."
    );
  } else {
    const steps = await scripted(address);
    if (out) await writeFile(`${out}.steps.json`, JSON.stringify(steps));
  }
  await ended;
  log(printed.trim());
  const saved = /Recording package: (\S+)/.exec(printed)?.[1];
  if (saved && out)
    await writeFile(`${out}.package.yaml`, await readFile(saved));
  if (saved) console.log(saved);
} finally {
  await run("close").catch(() => {});
  server.close();
}

/** A person at the page: raw input over this script's own connection. */
async function scripted(address) {
  const browser = await chromium.connectOverCDP(address);
  const page = browser
    .contexts()
    .flatMap((context) => context.pages())
    .find((open) => open.url().startsWith(origin));
  const devtools = await page.context().newCDPSession(page);
  const recorder = (command) =>
    page.evaluate(
      (sent) => window.__aymeRecorderToolbar({ kind: "send", command: sent }),
      command
    );
  /** The recorder's state, as the toolbar pulls it. */
  const state = async () =>
    (
      await page.evaluate(() =>
        window.__aymeRecorderToolbar({ kind: "update", after: -1 })
      )
    ).state;
  const entries = async () =>
    (await state()).visits.flatMap((visit) => visit.entries);
  const middleOf = async (target) => {
    const box = await target.boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const steps = [];
  /** Clicks, and waits until the click's entry shows: how long each took. */
  const click = async (name, target, { wait = true } = {}) => {
    const { x, y } = await middleOf(target);
    const before = (await entries()).filter(
      (e) => e.kind === "interaction"
    ).length;
    // The page hears the press and the release itself, to time the gate.
    await page
      .evaluate(() => {
        window.__spike = { down: 0, click: 0 };
        addEventListener(
          "mousedown",
          () => (window.__spike.down ||= performance.now()),
          { capture: true, once: true }
        );
        addEventListener(
          "click",
          () => (window.__spike.click ||= performance.now()),
          { capture: true, once: true }
        );
      })
      .catch(() => {});
    const started = performance.now();
    const mouse = { x, y, button: "left", clickCount: 1 };
    await devtools.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y,
    });
    await devtools.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      ...mouse,
    });
    await devtools.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      ...mouse,
    });
    if (!wait) return;
    let shown;
    for (;;) {
      const now = (await entries().catch(() => [])).filter(
        (e) => e.kind === "interaction"
      );
      if (now.length > before) {
        shown ??= performance.now();
        // With Page Objects, also until the step says how they changed.
        const last = now.at(-1);
        if (
          !withPageObjects ||
          "pageObjectChanges" in last ||
          performance.now() - shown > 3000
        )
          break;
      }
      if (performance.now() - started > 20_000)
        throw new Error(`no entry for ${name}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const heard = await page
      .evaluate(() => window.__spike)
      .catch(() => undefined);
    steps.push({
      name,
      // From the person's press to the page hearing the click the gate held.
      heldMs: heard?.click ? Math.round(heard.click - heard.down) : null,
      // From the press to the step showing in the recorder.
      shownMs: Math.round(shown - started),
      // And to the step saying how the Page Objects changed.
      pageObjectsMs: withPageObjects
        ? Math.round(performance.now() - started)
        : null,
    });
    // As a person does between two things: the page settles and is read.
    await new Promise((resolve) => setTimeout(resolve, 700));
  };
  const type = async (text) => {
    for (const key of text) {
      await devtools.send("Input.dispatchKeyEvent", {
        type: "keyDown",
        text: key,
        key,
      });
      await devtools.send("Input.dispatchKeyEvent", { type: "keyUp", key });
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    await new Promise((resolve) => setTimeout(resolve, 1200));
  };
  const messages = page
    .getByRole("list", { name: "Messages", exact: true })
    .getByRole("listitem");
  const button = (name) => page.getByRole("button", { name, exact: true });

  await recorder({ type: "record" });
  await new Promise((resolve) => setTimeout(resolve, 1500));

  if (flow === "demo") {
    await click(
      "star the second message",
      messages.nth(1).getByRole("button", { name: "Star" })
    );
    await click(
      "archive the second message",
      messages.nth(1).getByRole("button", { name: "Archive" })
    );
    await click("confirm", button("Confirm archive"));
    await click(
      "focus Subject",
      page.getByRole("textbox", { name: "Subject" })
    );
    await type("Dentist on Monday");
    await click("add", button("Add"));
  } else if (flow === "half") {
    // Half of these steps touch an element no Page Object declares.
    await click(
      "star the second message",
      messages.nth(1).getByRole("button", { name: "Star" })
    );
    await click(
      "snooze the third message",
      messages.nth(2).getByRole("button", { name: "Snooze" })
    );
    await click(
      "focus Subject",
      page.getByRole("textbox", { name: "Subject" })
    );
    await type("Dentist on Monday");
    await click("add", button("Add"));
    await click(
      "starred only",
      page.getByRole("checkbox", { name: "Starred only" })
    );
    await click("mark all read", button("Mark all read"));
  } else if (flow === "measure") {
    // Each round archives a message, so a small page gives fewer rounds.
    const rounds = Number(args.get("rounds") ?? Math.min(5, rows - 1));
    for (let round = 0; round < rounds; round += 1) {
      await click(
        "star",
        messages.nth(0).getByRole("button", { name: "Star" })
      );
      await click(
        "archive",
        messages.nth(0).getByRole("button", { name: "Archive" })
      );
      await click("confirm", button("Confirm archive"));
    }
  } else if (flow === "redraw") {
    await click(
      "star the first message",
      messages.nth(0).getByRole("button", { name: "Star" })
    );
    await click("redraw", button("Redraw"));
    await click(
      "star the second message",
      messages.nth(1).getByRole("button", { name: "Star" })
    );
  } else if (flow === "navigate") {
    // A click that leaves the page while the Page Objects are being read:
    // the star's read is under way when the link is clicked.
    await click("star", messages.nth(0).getByRole("button", { name: "Star" }), {
      wait: false,
    });
    await new Promise((resolve) =>
      setTimeout(resolve, Number(args.get("gap") ?? 30))
    );
    await click("help link", page.getByRole("link", { name: "Help" }), {
      wait: false,
    });
    await page.waitForURL(/help\.html/);
    await new Promise((resolve) => setTimeout(resolve, 2500));
  }
  await new Promise((resolve) => setTimeout(resolve, 800));
  await recorder({ type: "finish" }).catch(() => {});
  await browser.close().catch(() => {});
  return steps;
}
