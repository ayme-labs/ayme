// SPIKE (one window), do not merge: a running window for a reviewer. It
// starts a Session with its Inspector window in a prepared situation, and
// gives a reviewer small commands to look at the window, act in it, act as
// the person in the app, and act as the agent.
//
//   node spike/review.mjs start <scenario>      runs until `stop`; prints READY
//   node spike/review.mjs <scenario> win shot <file.png> | snap | click <role> <name> [nth]
//                                    | key <key> | type <text> | wheel <dy> | size <w> <h> | reload
//   node spike/review.mjs <scenario> app shot <file.png> | snap | click <role> <name> [nth]
//                                    | fill <role> <name> <text> | goto <path> | tab <path>
//     (TAB=<part of an address> before an app command picks that Tab)
//   node spike/review.mjs <scenario> ayme <args...>      the agent's command in the Session
//   node spike/review.mjs <scenario> stop
//
// Scenarios: record-only (a project without Page Objects), agent (an agent
// works, nothing is recorded), long (a long session: recordings, failed
// Runs, two Tabs), worst (worst-case content: long, unbreakable, mixed
// scripts, many rows), plain (the inbox, nothing prepared).
import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const fixture = fileURLToPath(new URL("..", import.meta.url));
const cliManifest = createRequire(import.meta.url).resolve(
  "@ayme-dev/cli/package.json"
);
const ayme = join(
  dirname(cliManifest),
  JSON.parse(await readFile(cliManifest, "utf8")).bin.ayme
);
const stateDir = process.env.REVIEW_DIR ?? join(tmpdir(), "ayme-one-window");
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const [first, ...rest] = process.argv.slice(2);
if (first === "start") await start(rest[0] ?? "plain");
else await command(first, rest);

/** Runs `ayme <args>` in `cwd` for the Session `session`. */
function run(session, cwd, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [ayme, ...args], {
      cwd,
      env: { ...process.env, AYME_SESSION: session },
    });
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (out += chunk));
    child.on("exit", (code) => resolve({ ok: code === 0, out }));
  });
}

/** A click as a person makes it: raw input, which no automation reports. */
async function press(page, target) {
  const box = await target.boundingBox();
  if (!box) throw new Error("Nothing to click there: it is not visible.");
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const devtools = await page.context().newCDPSession(page);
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
  await devtools.detach();
}

async function start(scenario) {
  await mkdir(stateDir, { recursive: true });
  const stateFile = join(stateDir, `${scenario}.json`);
  const session = `review-${scenario}-${process.pid}`;
  // A project without Page Objects is a folder with none in it. It sits
  // under the fixture's node_modules, where it finds the fixture's
  // Playwright and git does not see it.
  const project =
    scenario === "record-only"
      ? join(fixture, "node_modules", `.review-project-${process.pid}`)
      : fixture;
  await mkdir(project, { recursive: true });
  if (project !== fixture) {
    // A Session needs the file that lists the Page Objects, even when it
    // lists none.
    await mkdir(join(project, "ayme"), { recursive: true });
    await writeFile(
      join(project, "ayme", "page-objects.ts"),
      "export default [];\n"
    );
  }

  const TYPES = { ".html": "text/html", ".js": "text/javascript" };
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    try {
      const body = await readFile(join(fixture, "app", path));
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
  const firstPage = scenario === "record-only" ? "login.html" : "inbox.html";

  const opened = await run(session, project, [
    "open",
    `${origin}/${firstPage}`,
    "--json",
  ]);
  if (!opened.ok) throw new Error(opened.out);
  const appCdp = /https?:\/\/[\w.]+:\d+/.exec(opened.out)[0];
  const inspect = await run(session, project, ["inspect", "--json"]);
  const windowUrl = /https?:\/\/[\w.]+:\d+\/inspector/.exec(inspect.out)[0];

  // The reviewer's one browser: the window, in a browser of its own.
  const windowPort = 9400 + (process.pid % 500);
  // A persistent context, so a later connection finds the page in the
  // browser's default context.
  const profile = join(stateDir, `${session}-window`);
  const context = await chromium.launchPersistentContext(profile, {
    args: [`--remote-debugging-port=${windowPort}`],
    viewport: { width: 1180, height: 820 },
    // So "Copy" works as it does for a person.
    permissions: ["clipboard-read", "clipboard-write"],
  });
  // The window mounts in a closed shadow root, which a reviewer's locators
  // cannot reach: open it, as the Inspector's own dogfooding does.
  await context.addInitScript(() => {
    const attachShadow = window.Element.prototype.attachShadow;
    window.Element.prototype.attachShadow = function (init) {
      return attachShadow.call(
        this,
        this.localName === "ayme-inspector" ? { ...init, mode: "open" } : init
      );
    };
  });
  const win = context.pages()[0] ?? (await context.newPage());
  await win.goto(windowUrl);

  // The window's size is this process's to set: another connection's
  // size ends with that connection.
  const control = createServer(async (request, response) => {
    const asked = new URL(request.url, "http://x").searchParams;
    await win.setViewportSize({
      width: Number(asked.get("w")),
      height: Number(asked.get("h")),
    });
    response.end("ok");
  });
  await new Promise((resolve) => control.listen(0, "127.0.0.1", resolve));

  const state = {
    control: `http://127.0.0.1:${control.address().port}`,
    scenario,
    session,
    project,
    origin,
    appCdp,
    windowUrl,
    windowCdp: `http://127.0.0.1:${windowPort}`,
    pid: process.pid,
  };
  await writeFile(stateFile, JSON.stringify(state, null, 2));

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await context.close().catch(() => {});
    await run(session, project, ["close"]);
    server.close();
    control.close();
    await rm(stateFile, { force: true });
    await rm(profile, { recursive: true, force: true });
    if (project !== fixture)
      await rm(project, { recursive: true, force: true });
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  // A scenario that fails takes its Session and its browsers with it: on a
  // machine other agents share, a leftover browser is theirs to pay for.
  process.on("unhandledRejection", (reason) => {
    console.error(reason);
    void stop();
  });

  const app = await chromium.connectOverCDP(appCdp);
  const pageAt = (path) =>
    app
      .contexts()
      .flatMap((open) => open.pages())
      .find((open) => open.url().includes(path));
  const call = (tool, params, tab) =>
    run(session, project, [
      "call",
      tool,
      ...(params ? ["--params", JSON.stringify(params)] : []),
      ...(tab ? [`--tab=${tab}`] : []),
    ]);
  const windowButton = (name) =>
    win.getByRole("button", { name, exact: true }).first();

  /** One thing an agent does on the inbox: mostly a tool, sometimes a read,
   * sometimes a call that fails. */
  let turn = 0;
  // The inbox's address as its Tab shows it: `--tab` takes it exactly.
  let inbox = `${origin}/inbox.html`;
  const agentTurn = async () => {
    turn += 1;
    if (turn % 9 === 0)
      return call("InboxMessage.toggleStar", { id: "po999" }, inbox);
    if (turn % 11 === 0) {
      // The agent archives a message, then asks for it again.
      const id = await anId();
      await call("InboxMessage.archive", { id }, inbox);
      return call("InboxMessage.toggleStar", { id }, inbox);
    }
    if (turn % 7 === 0) return run(session, project, ["page-objects"]);
    if (turn % 5 === 0)
      return call("InboxMessage.archive", { id: await anId() }, inbox);
    if (turn % 2 === 0)
      return call("InboxMessage.toggleStar", { id: await anId() }, inbox);
    return call("InboxPage.addMessage", { subject: `Note ${turn}` }, inbox);
  };
  const anId = async () => {
    const read = await run(session, project, [
      "page-objects",
      `--tab=${inbox}`,
    ]);
    return /InboxMessage (po\d+)/.exec(read.out)?.[1] ?? "po1";
  };
  /** A person's steps on the inbox while a recording runs. */
  const personSteps = async (count) => {
    const page = pageAt("inbox.html");
    const rows = page
      .getByRole("list", { name: "Messages", exact: true })
      .getByRole("listitem");
    for (let step = 0; step < count; step += 1) {
      const row = rows.nth(step % Math.max(1, await rows.count()));
      if (step % 6 === 5) {
        await press(page, row.getByRole("button", { name: "Archive" }));
        await pause(900);
        await press(
          page,
          page.getByRole("button", { name: "Confirm archive" })
        );
      } else if (step % 4 === 3) {
        await press(page, page.getByRole("button", { name: "Redraw" }));
      } else {
        await press(page, row.getByRole("button", { name: /Star|Unstar/ }));
      }
      await pause(1100);
    }
  };
  const record = async () => {
    await windowButton("Record").click();
    await windowButton("Stop").waitFor({ timeout: 30_000 });
    await pause(1000);
  };
  const finish = async () => {
    await windowButton("Finish").click();
    await windowButton("Record").waitFor({ timeout: 30_000 });
  };

  if (scenario === "agent" || scenario === "long") {
    // The inbox starts with more rows, so tools have something to work on.
    inbox = `${origin}/inbox.html?rows=8`;
    await pageAt("inbox.html").goto(inbox);
    await pause(1500);
  }
  if (scenario === "long") {
    for (let n = 0; n < 30; n += 1) await agentTurn();
    await record();
    await personSteps(24);
    for (let n = 0; n < 6; n += 1) await agentTurn();
    await personSteps(8);
    await finish();
    for (let n = 0; n < 40; n += 1) await agentTurn();
    // The second recording goes to another page and comes back, in the one
    // Tab the Recorder allows.
    await record();
    const page = pageAt("inbox.html");
    await personSteps(6);
    await page.goto(`${origin}/list.html`);
    await pause(1500);
    for (let n = 0; n < 4; n += 1) {
      await press(page, page.getByRole("button", { name: "Delete" }).first());
      await pause(1100);
    }
    await page.goto(inbox);
    await pause(1500);
    await personSteps(8);
    for (let n = 0; n < 8; n += 1) await agentTurn();
    await finish();
    for (let n = 0; n < 30; n += 1) await agentTurn();
    await record();
    await personSteps(9);
    // A second Tab, opened while the third recording runs.
    const list = await app.contexts()[0].newPage();
    await list.goto(`${origin}/list.html`);
    await pause(1500);
    await pageAt("inbox.html").bringToFront();
    for (let n = 0; n < 4; n += 1) await agentTurn();
  }
  if (scenario === "worst") {
    const long = "Quarterly".repeat(40);
    const page = pageAt("inbox.html");
    inbox = `${origin}/inbox.html?rows=40&campaign=${"x".repeat(260)}&lang=ar`;
    await page.goto(inbox);
    await pause(1500);
    const subjects = [
      long,
      "a",
      "مرحبا بالعالم, שלום עולם, 你好世界 👩‍👩‍👧‍👦🏳️‍🌈",
      "<script>alert('x')</script> & \"quotes\" \\ backslash",
      "line one\nline two\tand a tab",
      "https://example.com/a/very/long/path/that/does/not/break/" +
        "segment/".repeat(30),
    ];
    for (const subject of subjects)
      await call("InboxPage.addMessage", { subject }, inbox);
    await call("InboxMessage.toggleStar", { id: `po${"9".repeat(60)}` }, inbox);
    await call("NoSuchPage.noSuchTool".repeat(8), {
      some: { deep: [1, 2, { value: long }] },
    });
    await record();
    await personSteps(7);
    for (const subject of subjects.slice(0, 3))
      await call("InboxPage.addMessage", { subject }, inbox);
    await finish();
    await record();
    await personSteps(4);
    await call("InboxPage.addMessage", { subject: long }, inbox);
  }
  console.log(`READY ${stateFile}`);

  // The agent keeps working, slowly in the long session.
  if (scenario === "agent" || scenario === "long") {
    const every = scenario === "agent" ? 6000 : 25_000;
    for (let n = 0; n < 150 && !stopping; n += 1) {
      await pause(every);
      if (!stopping) await agentTurn();
    }
  }
  await new Promise(() => {});
}

async function command(scenario, [target, verb, ...args]) {
  const state = JSON.parse(
    await readFile(join(stateDir, `${scenario}.json`), "utf8")
  );
  if (target === "stop") {
    process.kill(state.pid, "SIGTERM");
    return;
  }
  if (target === "win" && verb === "size") {
    await globalThis.fetch(`${state.control}/?w=${args[0]}&h=${args[1]}`);
    return;
  }
  if (target === "ayme") {
    const done = await run(state.session, state.project, [verb, ...args]);
    console.log(done.out.trim());
    return;
  }
  const browser = await chromium.connectOverCDP(
    target === "win" ? state.windowCdp : state.appCdp
  );
  try {
    const pages = browser.contexts().flatMap((open) => open.pages());
    // The app's page: the Tab opened last, or the one TAB names by a part
    // of its address.
    const page =
      target === "win"
        ? pages[0]
        : (pages.findLast((open) =>
            open.url().includes(process.env.TAB ?? state.origin)
          ) ?? pages[0]);
    const found = (role, name, nth = "0") =>
      page.getByRole(role, { name, exact: true }).nth(Number(nth));
    switch (verb) {
      case "shot":
        await page.screenshot({ path: args[0] });
        console.log(args[0]);
        break;
      case "snap":
        console.log(await page.locator("body").ariaSnapshot());
        break;
      case "click":
        if (target === "app") await press(page, found(...args));
        else await found(...args).click({ timeout: 5000 });
        await pause(target === "app" ? 1300 : 400);
        break;
      case "fill":
        await found(args[0], args[1]).click({ timeout: 5000 });
        await page.keyboard.type(args[2], { delay: 30 });
        await pause(600);
        break;
      case "type":
        await page.keyboard.type(args[0], { delay: 30 });
        break;
      case "key":
        await page.keyboard.press(args[0]);
        await pause(300);
        break;
      case "wheel": {
        const size = await page.evaluate(() => ({
          width: window.innerWidth,
          height: window.innerHeight,
        }));
        await page.mouse.move(size.width / 2, size.height * 0.8);
        await page.mouse.wheel(0, Number(args[0]));
        await pause(300);
        break;
      }
      case "reload":
        await page.reload();
        await pause(1000);
        break;
      case "goto":
        await page.goto(`${state.origin}/${args[0]}`);
        await pause(1300);
        break;
      case "tab": {
        const opened = await page.context().newPage();
        await opened.goto(`${state.origin}/${args[0]}`);
        await pause(1300);
        break;
      }
      default:
        throw new Error(`No such command: ${verb}`);
    }
  } finally {
    await browser.close();
  }
}
