import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { aymeCommand, runAyme } from "@ayme-dev/cli/testing";
import {
  Inspector,
  INSPECTOR_SELECTOR_ENGINE,
  registerInspectorSelectors,
} from "@ayme-dev/inspector/testing";
import { Controls } from "@ayme-dev/recorder-window/testing";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { chromium, selectors, type Browser, type Page } from "@playwright/test";

import { expect, isAlive, test as base } from "./aymeCommand";

// `ayme mcp` of `@ayme-dev/cli`, started as an Agent App starts it, as a
// child process the test talks to through an MCP SDK client over stdio. It
// has one job: it shows the developer the Inspector of a Session, and the
// Recorder recording its browser, in the Agent App's chat.
// These tests stand in for an Agent App that shows MCP Apps: they read the
// page the tool points to over MCP, as the Agent App does, and show it in a
// frame sandboxed without `allow-same-origin`, under the Content Security
// Policy the page declares, through the ext-apps SDK's own host side
// (`app/agentApp.ts`). The test's own Playwright connection to the
// Session's browser plays the developer's browser automation. The
// Inspector renders into a closed shadow root; its page objects reach it
// through these selectors.

/** The MCP revisions an Agent App may open with. */
const REVISIONS = ["2025-11-25", "2026-07-28"] as const;

/** The tools `ayme mcp` offers. */
const INSPECT = "ayme_inspect";
const CAPTURE = "ayme_capture";
const STATUS = "ayme_capture_status";

type Mcp = Awaited<ReturnType<typeof startMcp>>;

/** What a tool call's result says, and whether it is an error. */
async function said(
  calling: Promise<unknown>
): Promise<{ text: string; isError: boolean }> {
  const { content, isError } = (await calling) as {
    content: { type: string; text: string }[];
    isError?: boolean;
  };
  expect(content).toHaveLength(1);
  return { text: content[0]!.text, isError: isError === true };
}

/** Starts `ayme mcp` with `args` in `cwd`, with `env`, and opens an MCP
 * conversation with it under `revision`. */
async function startMcp(
  args: readonly string[],
  {
    cwd,
    env,
    revision = "2025-11-25",
  }: {
    cwd: string;
    env: Record<string, string>;
    revision?: (typeof REVISIONS)[number];
  }
) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [aymeCommand, "mcp", ...args],
    cwd,
    env,
    stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", (chunk: Buffer) => (stderr += String(chunk)));
  const client = new Client(
    { name: "ayme-e2e", version: "0.0.0" },
    revision === "2026-07-28"
      ? { versionNegotiation: { mode: { pin: revision } } }
      : undefined
  );
  await client.connect(transport);
  return {
    client,
    stderr: () => stderr,
    /** Calls `ayme_inspect`, and resolves with its whole result. */
    inspect: () => client.callTool({ name: INSPECT, arguments: {} }),
    /** Calls `ayme_capture`, and resolves with what its result says and
     * whether it is an error. */
    capture: () => said(client.callTool({ name: CAPTURE, arguments: {} })),
    /** Calls `ayme_capture_status`, of the `recording` with that id when
     * one is given, and resolves with what it says. */
    status: async (recording?: string) =>
      (
        await said(
          client.callTool({
            name: STATUS,
            arguments: recording === undefined ? {} : { recording },
          })
        )
      ).text,
    /** The page `tool` points an Agent App to, as the Agent App reads it. */
    async page(tool = INSPECT) {
      const { tools } = await client.listTools();
      const uri = (
        tools.find(({ name }) => name === tool)?._meta?.ui as
          { resourceUri?: string } | undefined
      )?.resourceUri;
      expect(uri).toMatch(/^ui:\/\//);
      const { contents } = await client.readResource({ uri: uri! });
      const [page] = contents;
      expect(page).toMatchObject({ mimeType: "text/html;profile=mcp-app" });
      const csp = (page!._meta?.ui as { csp?: { connectDomains?: string[] } })
        ?.csp;
      return {
        html: (page as { text: string }).text,
        connectDomains: csp?.connectDomains ?? [],
      };
    },
    close: () => client.close(),
    /** Kills it outright, as an Agent App that ends a turn may, and
     * resolves once its process is gone. */
    async kill() {
      const pid = transport.pid!;
      process.kill(pid, "SIGKILL");
      await expect.poll(() => isAlive(pid)).toBe(false);
    },
  };
}

const test = base.extend<{
  /** Starts `ayme mcp` in the project, as the Session's commands run, with
   * `env` added to theirs; it ends with the test. */
  mcp: (
    args?: readonly string[],
    options?: {
      env?: Record<string, string>;
      revision?: (typeof REVISIONS)[number];
    }
  ) => Promise<Mcp>;
  /** The Session's commands' environment, which `ayme inspect` and
   * `ayme mcp` get too. */
  commandEnv: Record<string, string>;
}>({
  commandEnv: async ({ temporary }, use, testInfo) => {
    await use({
      ...(process.env as Record<string, string>),
      AYME_CACHE_DIR: testInfo.outputPath("cache"),
      TMPDIR: temporary,
    });
  },
  mcp: async ({ project, commandEnv }, use) => {
    const started: Mcp[] = [];
    await use(async (args = [], { env = {}, revision } = {}) => {
      const mcp = await startMcp(args, {
        cwd: project,
        env: { ...commandEnv, ...env },
        revision,
      });
      started.push(mcp);
      return mcp;
    });
    await Promise.all(started.map((mcp) => mcp.close()));
  },
});

test.beforeAll(() => registerInspectorSelectors(selectors));

const cleanups: (() => Promise<unknown>)[] = [];
test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

/** The address `ayme open` printed. */
const addressIn = (stdout: string) =>
  /at (http:\/\/127\.0\.0\.1:\d+)\./.exec(stdout)?.[1];

/** The browser automation's first Tab, connected to the Session's browser
 * that `ayme open` printed the address of. */
async function automatedTab(opened: string): Promise<Page> {
  const browser = await chromium.connectOverCDP(addressIn(opened)!);
  cleanups.push(() => browser.close());
  return browser.contexts()[0]!.pages()[0]!;
}

/**
 * A Chromium the browser automation started at `url`, for `ayme attach`,
 * with the address of its DevTools protocol. With `shown` it does not say
 * it is headless: where the tests run there may be no screen to show a
 * window on, so it runs headless under a user agent of its own, which is
 * all a Session reads of whether a browser it joined shows one.
 */
async function automationAt(
  url: string,
  { shown }: { shown: boolean }
): Promise<{ address: string; page: Page }> {
  const profile = await mkdtemp(join(tmpdir(), "ayme-automation-"));
  cleanups.push(() => rm(profile, { recursive: true, force: true }));
  // Port 0: Chromium picks a free one and writes it into the profile.
  const context = await chromium.launchPersistentContext(profile, {
    args: [
      "--remote-debugging-port=0",
      ...(shown ? ["--user-agent=Mozilla/5.0 Chrome/999.0.0.0"] : []),
    ],
  });
  cleanups.push(() => context.close());
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(url);
  const port = (
    await readFile(join(profile, "DevToolsActivePort"), "utf8")
  ).split("\n")[0]!;
  return { address: `http://127.0.0.1:${port}`, page };
}

/**
 * Shows `app` in a stand-in Agent App, in a browser context of its own,
 * under the policy T3 Code was measured to apply, the strictest of the
 * Agent Apps measured: inline scripts and styles only, and connections only
 * to the origins the page declares. From a loopback server of its own: a
 * document Playwright fulfils has no address, so Chrome would take it for a
 * public one and block its connection to the loopback server. With
 * `captured`, what an `ayme_capture` call answered, the chat shows that call,
 * and the Agent App hands the page that text as the result of the tool call
 * the page belongs to.
 */
async function showInAgentApp(
  browser: Browser,
  baseURL: string,
  app: { html: string; connectDomains: string[] },
  captured?: string
) {
  // The page holds the Session's token: it goes to the frame at an address
  // no other local client can guess, and is kept nowhere.
  const path = `/${randomBytes(16).toString("hex")}`;
  const frameServer = createServer((request, response) =>
    request.url !== path
      ? response.writeHead(404).end()
      : response
          .writeHead(200, {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
            "content-security-policy": [
              "default-src 'none'",
              "script-src 'unsafe-inline'",
              "style-src 'unsafe-inline'",
              "img-src data: blob:",
              "font-src data:",
              "media-src data: blob:",
              `connect-src ${app.connectDomains.join(" ") || "'none'"}`,
              "frame-src 'none'",
              "object-src 'none'",
              "base-uri 'none'",
              "form-action 'none'",
            ].join("; "),
          })
          .end(app.html)
  );
  await new Promise<void>((resolve) =>
    frameServer.listen(0, "127.0.0.1", resolve)
  );
  const { port } = frameServer.address() as AddressInfo;
  const frameAddress = `http://127.0.0.1:${port}${path}`;
  const context = await browser.newContext();
  cleanups.push(async () => {
    await context.close();
    await closeServer(frameServer);
  });
  const page = await context.newPage();
  await page.goto(
    `${baseURL}/agent-app.html?modes=inline&announce=1&resize=1&frame=${encodeURIComponent(frameAddress)}${captured === undefined ? "" : `&tool=${CAPTURE}&result=${encodeURIComponent(captured)}`}`
  );
  // The chat names the tool whose page it shows: a screenshot of it is
  // read as what happened.
  await expect(page.locator("#tool")).toHaveText(
    captured === undefined ? INSPECT : CAPTURE
  );
  const frame = page.frameLocator("#app");
  const inspector = new Inspector(
    page,
    frame.locator(`${INSPECTOR_SELECTOR_ENGINE}=[data-ayme-inspector-root]`)
  );
  return {
    inspector,
    recorder: new Controls(
      frame.getByRole("toolbar", { name: "Recorder controls" })
    ),
    /** What the window shows of what was recorded, once it tells it. */
    shows: (text: string) => frame.getByText(text).first(),
    /** What the page says in place of the Recorder. */
    notice: frame.getByRole("status"),
    /** Everything the page shows. */
    shown: frame.locator("#root"),
    /** The text of each message the page sent to the chat. */
    messages: () =>
      page.evaluate(
        () =>
          (window as unknown as { agentAppSaw: { messages: string[] } })
            .agentAppSaw.messages
      ),
  };
}

function closeServer(server: Server) {
  server.closeAllConnections();
  return new Promise((resolve) => server.close(resolve));
}

/** The text of every Session log under `folder`. */
function sessionLogs(folder: string): string {
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith("session.log"))
    .map((path) => readFileSync(join(folder, path), "utf8"))
    .join("\n");
}

for (const revision of REVISIONS)
  test(`under MCP revision ${revision}, ayme mcp lists the tools that show the Recorder and the Inspector, and the one that tells how a recording stands, and only the Recorder's acts, with no Session open yet`, async ({
    mcp,
  }) => {
    const { client } = await mcp([], { revision });

    const { tools } = await client.listTools();

    expect(tools.map(({ name }) => name)).toEqual([CAPTURE, STATUS, INSPECT]);
    expect(tools[2]!.annotations).toMatchObject({ readOnlyHint: true });
    expect(tools[1]!.annotations).toMatchObject({ readOnlyHint: true });
    expect(tools[0]!.annotations).not.toHaveProperty("readOnlyHint");
    expect(tools[0]!.description).toMatch(/^Experimental: /);
    expect(tools[1]!.description).toMatch(/^Experimental: /);
    // Only the Recorder's and the Inspector's tools show a page.
    expect(tools[1]!._meta).toBeUndefined();
    const { resources } = await client.listResources();
    expect(resources.map(({ uri }) => uri)).toEqual([
      "ui://ayme/recorder.html",
      "ui://ayme/inspector.html",
    ]);
    // No other route reaches the Session: no prompts, completions or
    // resource templates. Sent as they are, since the client answers a
    // listing of what the server does not offer by itself.
    const capabilities = client.getServerCapabilities();
    expect(capabilities).not.toHaveProperty("prompts");
    expect(capabilities).not.toHaveProperty("completions");
    await expect(
      client.request({ method: "prompts/list", params: {} })
    ).rejects.toThrow();
    await expect(
      client.request({
        method: "completion/complete",
        params: {
          ref: { type: "ref/resource", uri: "ui://ayme/inspector.html" },
          argument: { name: "uri", value: "" },
        },
      })
    ).rejects.toThrow();
    expect(
      await client
        .request({ method: "resources/templates/list", params: {} })
        .then(
          ({ resourceTemplates }) => resourceTemplates,
          () => []
        )
    ).toEqual([]);
  });

test("an Agent App shows the Inspector of the Session -s names, which runs a Page Object Tool on the Session's Tab as a Run of the Inspector", async ({
  ayme,
  mcp,
  baseURL,
  browser,
}) => {
  const shop = await automatedTab(
    (await ayme("open", "-s=shop", `${baseURL}/shop.html`)).stdout
  );
  const agentApp = await mcp(["-s=shop"]);

  expect(await agentApp.inspect()).toEqual({
    content: [
      {
        type: "text",
        text: "The Inspector of the Session shop shows in this chat when your Agent App shows MCP Apps. ayme -s=shop inspect prints its address, to open in a browser.",
      },
    ],
  });
  const { inspector } = await showInAgentApp(
    browser,
    baseURL!,
    await agentApp.page()
  );
  await expect
    .poll(() => inspector.navigator.page.objectPaths())
    .toEqual(expect.arrayContaining(["ShopPage", "Basket"]));
  await (await inspector.tool("Basket.add")).run({ item: "Milk" });

  const run = inspector.runs.latest("Basket.add");
  await expect.poll(() => run.status()).toBe("Succeeded");
  expect(await run.caller()).toEqual({ icon: "Run by you from the Inspector" });
  await expect(shop.getByRole("listitem")).toHaveText(["Milk"]);
});

for (const [named, args, env] of [
  ["-s=shop", ["-s=shop"], {}],
  ["AYME_SESSION=shop", [], { AYME_SESSION: "shop" }],
] as const)
  test(`started before any Session, with ${named}, the tool and the page say how to start that Session, and once it opens beside a default Session on another page, both reach it`, async ({
    ayme,
    mcp,
    project,
    baseURL,
    browser,
  }) => {
    const agentApp = await mcp(args, { env });

    const none = `No Session named shop is open in ${project}. Start one with ayme -s=shop open.`;
    expect(await agentApp.inspect()).toEqual({
      content: [{ type: "text", text: none }],
      isError: true,
    });
    const notice = await agentApp.page();
    expect(notice.html).toContain(
      `${none} Then ask your agent to show the Inspector again.`
    );
    expect(notice.connectDomains).toEqual([]);

    await ayme("open", `${baseURL}/sign-in.html`);
    expect(await agentApp.inspect()).toEqual({
      content: [
        {
          type: "text",
          text: `No Session named shop is open in ${project}. The Sessions open there are named: default. Start one with ayme -s=shop open.`,
        },
      ],
      isError: true,
    });
    await ayme("open", "-s=shop", `${baseURL}/shop.html`);

    expect(await agentApp.inspect()).toEqual({
      content: [
        {
          type: "text",
          text: "The Inspector of the Session shop shows in this chat when your Agent App shows MCP Apps. ayme -s=shop inspect prints its address, to open in a browser.",
        },
      ],
    });
    const { inspector } = await showInAgentApp(
      browser,
      baseURL!,
      await agentApp.page()
    );
    // The Tools lens lists the tools of the Tab the Inspector shows alone.
    await inspector.navigator.showLens("Tools");
    await expect
      .poll(() => inspector.navigator.tools.listed())
      .toEqual({
        "Page Object Tools": expect.arrayContaining(["Basket.add"]),
      });
    expect(
      (await inspector.navigator.tools.listed())["Page Object Tools"]
    ).not.toContain("SignInPage.signIn");
  });

test("a window at the address ayme inspect prints connects, and again after a reload, with no secret; the view in the chat by the Session's token, which neither the command's output nor the window's address nor the Session's log holds", async ({
  ayme,
  mcp,
  baseURL,
  browser,
  commandEnv,
  project,
  temporary,
}) => {
  await ayme("open", `${baseURL}/shop.html`);
  const inspected = await runAyme(["inspect"], {
    cwd: project,
    env: commandEnv,
  });
  const address = /at (http:\/\/\S+\/inspector)\./.exec(inspected.stdout)?.[1];
  expect(address, inspected.stdout).toBeDefined();

  const window = await browser.newPage();
  cleanups.push(() => window.close());
  await window.goto(address!);
  const inWindow = new Inspector(window);
  await inWindow.open();
  await expect
    .poll(() => inWindow.navigator.page.objectPaths())
    .toContain("Basket");
  await window.reload();
  await inWindow.open();
  await expect
    .poll(() => inWindow.navigator.page.objectPaths())
    .toContain("Basket");
  const page = await (await mcp()).page();
  const { inspector: inChat } = await showInAgentApp(browser, baseURL!, page);
  await expect
    .poll(() => inChat.navigator.page.objectPaths())
    .toContain("Basket");

  const token = /token=([\w-]{32})/.exec(page.html)?.[1];
  expect(token).toBeDefined();
  expect(`${inspected.stdout}${inspected.stderr}`).not.toContain(token);
  expect(window.url()).toBe(address);
  expect(sessionLogs(temporary)).not.toContain(token);
});

/** The Recording Package a message, or a status, names: it is in
 * `project` and holds what was recorded. */
function packageIn(told: string, project: string): string {
  const pkg = /Recording package: (\/.+\/package\.yaml)$/.exec(told)?.[1];
  expect(pkg, told).toBeDefined();
  expect(pkg!.startsWith(join(project, "ayme", "recordings"))).toBe(true);
  expect(existsSync(pkg!)).toBe(true);
  return pkg!;
}

test("an Agent App shows the Recorder recording the browser a Session attached to: the developer records in the chat, on Finish the window they pressed it in tells the agent where the Recording Package is, and each call's window shows its own recording only", async ({
  ayme,
  mcp,
  project,
  baseURL,
  browser,
}) => {
  const shop = await automationAt(`${baseURL}/shop.html`, { shown: true });
  await ayme("attach", `--cdp=${shop.address}`);
  const agentApp = await mcp();

  const first = await agentApp.capture();

  const [, id, window] =
    /^Recording (\w+) started\. Its Recorder shows in this chat when the Agent App shows MCP Apps; if the developer sees none, they can open (http:\/\/127\.0\.0\.1:\d+\/) in a browser\. /.exec(
      first.text
    ) ?? [];
  expect(id, first.text).toBeDefined();
  expect(first.isError).toBe(false);
  expect(first.text).toContain(
    `ayme_capture_status with recording ${id} tells how it ended.`
  );
  // The same call's window, as a second window of the Agent App on this
  // chat draws it.
  const twin = await showInAgentApp(
    browser,
    baseURL!,
    await agentApp.page(CAPTURE),
    first.text
  );
  await expect(twin.recorder.recordButton).toBeVisible();
  const { recorder, messages } = await showInAgentApp(
    browser,
    baseURL!,
    await agentApp.page(CAPTURE),
    first.text
  );
  // Called again while it records, it starts no recording, and its window
  // says where the Recorder is.
  const again = await agentApp.capture();
  expect(again).toEqual({
    text: `Recording ${id} already runs, and a Session records one at a time. Its Recorder shows in the chat that started it; if the developer does not see it, they can open ${window} in a browser.`,
    isError: false,
  });
  const second = await showInAgentApp(
    browser,
    baseURL!,
    await agentApp.page(CAPTURE),
    again.text
  );
  await expect(second.notice).toHaveText(again.text);
  expect(await agentApp.status()).toBe(
    `Recording ${id} runs: the developer has not finished it.`
  );
  await recorder.recordButton.click();
  await expect(recorder.stopButton).toBeVisible();
  // The developer's input, played by the test's own connection.
  await shop.page.getByLabel("Item").fill("Milk");
  await recorder.finishButton.click();

  await expect.poll(messages, { timeout: 30_000 }).toHaveLength(1);
  const [message] = await messages();
  const pkg = packageIn(message!, project);
  expect(message).toBe(`The recording ended. Recording package: ${pkg}`);
  expect(readFileSync(pkg, "utf8")).toContain("Milk");
  expect(await second.messages()).toEqual([]);
  // The twin shows the end, and leaves telling the agent to the window
  // Finish was pressed in: the agent is told once.
  await expect(twin.shown).toContainText(`Saved ${pkg}`);
  expect(await twin.messages()).toEqual([]);
  // What the agent asks when no message came.
  const ended = `Recording ${id} ended. Recording package: ${pkg}`;
  expect(await agentApp.status()).toBe(ended);

  // The Session takes the next recording once the first ended.
  const next = await agentApp.capture();
  expect(next.text).toMatch(/^Recording \w+ started\. /);
  expect(next.text).not.toContain(`Recording ${id} `);
  // Asked by its id, the first is told of still, as a chat that started it
  // asks while another chat of the folder records.
  expect(await agentApp.status()).toMatch(/^Recording \w+ runs: /);
  expect(await agentApp.status(id)).toBe(ended);
  // Drawn again, as an Agent App reloading the chat does, the first call's
  // window says how its recording ended, and only the last call's shows
  // the recording that runs now.
  const page = await agentApp.page(CAPTURE);
  expect(page.connectDomains).toHaveLength(1);
  const redrawn = await showInAgentApp(browser, baseURL!, page, first.text);
  await expect(redrawn.notice).toHaveText(ended);
  const latest = await showInAgentApp(browser, baseURL!, page, next.text);
  await expect(latest.recorder.recordButton).toBeVisible();
});

test("ayme_capture refuses a Session on a headless browser, one ayme opened and one it attached to, and says how to end each", async ({
  ayme,
  mcp,
  baseURL,
}) => {
  await ayme("open", `${baseURL}/shop.html`);
  const { address } = await automationAt(`${baseURL}/shop.html`, {
    shown: false,
  });
  await ayme("attach", "-s=joined", `--cdp=${address}`);

  expect(await (await mcp()).capture()).toEqual({
    text: "The Session's browser is headless, so the developer sees no browser to record in. ayme -s=default close ends the Session and closes the browser.",
    isError: true,
  });
  expect(await (await mcp(["-s=joined"])).capture()).toEqual({
    text: "The Session's browser is headless, so the developer sees no browser to record in. ayme -s=joined detach ends the Session and leaves the browser running.",
    isError: true,
  });
});

/** A Session joined to a browser that shows the shop, and an `ayme mcp`
 * whose recording runs there, with its window in the chat, recording. */
async function recordingShop({
  ayme,
  mcp,
  baseURL,
  browser,
}: {
  ayme: (...args: string[]) => Promise<{ stdout: string }>;
  mcp: () => Promise<Mcp>;
  baseURL: string | undefined;
  browser: Browser;
}) {
  const shop = await automationAt(`${baseURL}/shop.html`, { shown: true });
  await ayme("attach", `--cdp=${shop.address}`);
  const agentApp = await mcp();
  const { text } = await agentApp.capture();
  const id = /^Recording (\w+) started\./.exec(text)?.[1];
  expect(id, text).toBeDefined();
  const chat = await showInAgentApp(
    browser,
    baseURL!,
    await agentApp.page(CAPTURE),
    text
  );
  await chat.recorder.recordButton.click();
  await expect(chat.recorder.stopButton).toBeVisible();
  return { shop: shop.page, agentApp, text, id: id!, chat };
}

test("a recording outlives the ayme mcp that started it: once that one is killed, another tells that it runs and draws its window again, whose Finish saves what was recorded under both and tells the chat", async ({
  ayme,
  mcp,
  project,
  baseURL,
  browser,
}) => {
  const { shop, agentApp, text, id, chat } = await recordingShop({
    ayme,
    mcp,
    baseURL,
    browser,
  });
  await shop.getByLabel("Item").fill("Milk");

  await agentApp.kill();
  // The browser is still recorded, with no ayme mcp at all.
  await shop.getByLabel("Item").press("Enter");

  const next = await mcp();
  expect(await next.status()).toBe(
    `Recording ${id} runs: the developer has not finished it.`
  );
  // Asked for again, it starts no second one.
  expect((await next.capture()).text).toContain(`Recording ${id} already runs`);
  const redrawn = await showInAgentApp(
    browser,
    baseURL!,
    await next.page(CAPTURE),
    text
  );
  await expect(redrawn.recorder.stopButton).toBeVisible();
  await shop.getByLabel("Item").fill("Bread");
  await redrawn.recorder.finishButton.click();

  await expect.poll(redrawn.messages, { timeout: 30_000 }).toHaveLength(1);
  const pkg = packageIn((await redrawn.messages())[0]!, project);
  const recorded = readFileSync(pkg, "utf8");
  expect(recorded).toContain("Milk");
  expect(recorded).toContain("Bread");
  // The window drawn before the kill never lost its Recorder either: it
  // shows the end, and leaves telling the agent to the one Finish was
  // pressed in.
  await expect(chat.shown).toContainText(`Saved ${pkg}`);
  expect(await chat.messages()).toEqual([]);
  const ended = `Recording ${id} ended. Recording package: ${pkg}`;
  await expect.poll(next.status).toBe(ended);
  // A third ayme mcp, started after it all, still knows.
  await next.kill();
  const last = await mcp();
  expect(await last.status()).toBe(ended);
  const after = await showInAgentApp(
    browser,
    baseURL!,
    await last.page(CAPTURE),
    text
  );
  await expect(after.notice).toHaveText(ended);
});

for (const word of ["close", "detach"] as const)
  test(`ayme ${word} while a recording runs saves it first and says where, and an ayme mcp asked after the Session still knows`, async ({
    ayme,
    mcp,
    project,
    baseURL,
    browser,
  }) => {
    const { shop, agentApp, id, chat } = await recordingShop({
      ayme,
      mcp,
      baseURL,
      browser,
    });
    await agentApp.kill();
    await shop.getByLabel("Item").fill("Milk");
    await expect(shop.getByLabel("Item")).toHaveValue("Milk");

    const { stdout } = await ayme(word);

    expect(stdout).toContain("The Session ended. Its browser keeps running.");
    const pkg = packageIn(stdout.trim(), project);
    expect(readFileSync(pkg, "utf8")).toContain("Milk");
    await expect.poll(chat.messages).toHaveLength(1);
    expect(await (await mcp()).status()).toBe(
      `Recording ${id} ended. Recording package: ${pkg}`
    );
    // The joined browser is put back: its page takes input as before.
    await shop.getByLabel("Item").fill("Bread");
    await expect(shop.getByLabel("Item")).toHaveValue("Bread");
  });

test("a developer who closes the browser while it is recorded ends the Session, which saves the recording first", async ({
  ayme,
  mcp,
  project,
  baseURL,
  browser,
  sessionProcess,
}) => {
  const { shop, agentApp, id, chat } = await recordingShop({
    ayme,
    mcp,
    baseURL,
    browser,
  });
  await agentApp.kill();
  const session = sessionProcess()!;
  await shop.getByLabel("Item").fill("Milk");
  // Heard by the Recorder: input the browser closes on at once is lost, as
  // with ayme capture.
  await expect(chat.shows("Milk")).toBeVisible();

  await shop.context().close();

  await expect.poll(chat.messages, { timeout: 30_000 }).toHaveLength(1);
  const pkg = packageIn((await chat.messages())[0]!, project);
  expect(readFileSync(pkg, "utf8")).toContain("Milk");
  await expect.poll(() => isAlive(session)).toBe(false);
  expect(await (await mcp()).status()).toBe(
    `Recording ${id} ended. Recording package: ${pkg}`
  );
});

test("a Session killed outright takes its recording with it: nothing is saved, and the window and the status say so", async ({
  ayme,
  mcp,
  project,
  baseURL,
  browser,
  sessionProcess,
}) => {
  const { shop, agentApp, text, id, chat } = await recordingShop({
    ayme,
    mcp,
    baseURL,
    browser,
  });
  await shop.getByLabel("Item").fill("Milk");

  process.kill(sessionProcess()!, "SIGKILL");

  await expect(chat.notice).toContainText("The Recorder is gone");
  expect(existsSync(join(project, "ayme", "recordings"))).toBe(false);
  const lost = `Recording ${id} was lost: its Session's process was stopped before it could save it.`;
  expect(await agentApp.status()).toBe(lost);
  expect(await agentApp.status(id)).toBe(lost);
  // Drawn again, the chat's window says the same.
  const redrawn = await showInAgentApp(
    browser,
    baseURL!,
    await agentApp.page(CAPTURE),
    text
  );
  await expect(redrawn.notice).toHaveText(lost);
});

test("the Session's own Page Object Tools and listings go on while its browser is recorded, and are recorded too", async ({
  ayme,
  mcp,
  project,
  baseURL,
  browser,
}) => {
  const { shop, chat } = await recordingShop({ ayme, mcp, baseURL, browser });

  const listed = await ayme("page-objects");
  const po = /\bpo\d+\b/.exec(listed.stdout)?.[0];
  const add = (item: string) =>
    ayme(
      "call",
      "Basket.add",
      `--params=${JSON.stringify({ id: po, args: { item } })}`
    );
  const during = await add("Milk");
  expect(during.stdout).toContain("listitem: Milk");
  await chat.recorder.finishButton.click();
  await expect.poll(chat.messages, { timeout: 30_000 }).toHaveLength(1);
  const pkg = packageIn((await chat.messages())[0]!, project);
  // A Run is recorded as the developer's own input: nothing tells them apart.
  expect(readFileSync(pkg, "utf8")).toContain("text: Milk");
  await add("Bread");
  await expect(shop.getByRole("listitem")).toHaveText(["Milk", "Bread"]);
});
