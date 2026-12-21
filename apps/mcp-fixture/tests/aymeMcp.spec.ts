import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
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

import { expect, test as base } from "./aymeCommand";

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
const TELL = "ayme_capture_tell";

type Mcp = Awaited<ReturnType<typeof startMcp>>;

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
    /** Calls `ayme_capture`, and resolves with its whole result. */
    capture: () => client.callTool({ name: CAPTURE, arguments: {} }),
    /** Calls a tool as the Agent App does for the page it shows. */
    call: (params: { name: string; arguments?: Record<string, unknown> }) =>
      client.callTool(params),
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
 * Shows `app` in a stand-in Agent App, in a browser context of its own,
 * under the policy T3 Code was measured to apply, the strictest of the
 * Agent Apps measured: inline scripts and styles only, and connections only
 * to the origins the page declares. From a loopback server of its own: a
 * document Playwright fulfils has no address, so Chrome would take it for a
 * public one and block its connection to the loopback server.
 */
async function showInAgentApp(
  browser: Browser,
  baseURL: string,
  app: { html: string; connectDomains: string[] },
  /** Answers the page's calls of the server's tools, when given. */
  server?: (params: {
    name: string;
    arguments?: Record<string, unknown>;
  }) => Promise<unknown>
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
  if (server) await page.exposeFunction("aymeServer", server);
  await page.goto(
    `${baseURL}/agent-app.html?modes=inline&announce=1&resize=1&frame=${encodeURIComponent(frameAddress)}`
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
  test(`under MCP revision ${revision}, ayme mcp lists the tools that show the Recorder and the Inspector, and one only the Recorder's window may call, and only the Inspector's reads nothing, with no Session open yet`, async ({
    mcp,
  }) => {
    const { client } = await mcp([], { revision });

    const { tools } = await client.listTools();

    expect(tools.map(({ name }) => name)).toEqual([CAPTURE, TELL, INSPECT]);
    expect(tools[2]!.annotations).toMatchObject({ readOnlyHint: true });
    expect(tools[0]!.annotations).not.toHaveProperty("readOnlyHint");
    expect(tools[0]!.description).toMatch(/^Experimental: /);
    expect(tools[1]!._meta).toEqual({ ui: { visibility: ["app"] } });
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

test("an Agent App shows the Recorder recording the Session's browser: the developer records in the chat, and on Finish one window of the recording, of the two the agent showed, tells the agent where the Recording Package is", async ({
  ayme,
  mcp,
  project,
  baseURL,
  browser,
}) => {
  const shop = await automatedTab(
    (await ayme("open", `${baseURL}/shop.html`)).stdout
  );
  const agentApp = await mcp();

  expect(await agentApp.capture()).toEqual({
    content: [
      {
        type: "text",
        text: "The Recorder shows in this chat, recording the Session's browser. When the developer presses Finish, the window sends a message here with the Recording Package's path; nothing to wait for until then.\nThe Session's browser is headless, so the developer sees no browser to record in. To give them one, close the Session with ayme -s=default close, then call ayme_capture with a url.",
      },
    ],
  });
  const asked: string[] = [];
  const server = async (params: {
    name: string;
    arguments?: Record<string, unknown>;
  }) => {
    asked.push(params.name);
    return agentApp.call(params);
  };
  const { recorder, messages } = await showInAgentApp(
    browser,
    baseURL!,
    await agentApp.page(CAPTURE),
    server
  );
  // Called again while it records, it shows the same recording once more.
  expect(await agentApp.capture()).not.toHaveProperty("isError");
  const again = await showInAgentApp(
    browser,
    baseURL!,
    await agentApp.page(CAPTURE),
    server
  );
  await recorder.recordButton.click();
  await expect(again.recorder.stopButton).toBeVisible();
  // The developer's input, played by the test's own connection.
  await shop.getByLabel("Item").fill("Milk");
  await recorder.finishButton.click();

  await expect.poll(() => asked, { timeout: 30_000 }).toEqual([TELL, TELL]);
  // Whichever window asked first tells; the other stays silent.
  const told = async () => [...(await messages()), ...(await again.messages())];
  await expect.poll(told).toHaveLength(1);
  const [message] = await told();
  const pkg =
    /^The recording ended\. Recording package: (\/.+\/package\.yaml)$/.exec(
      message!
    )?.[1];
  expect(pkg, message).toBeDefined();
  expect(pkg!.startsWith(join(project, "ayme", "recordings"))).toBe(true);
  expect(existsSync(pkg!)).toBe(true);
  expect(readFileSync(pkg!, "utf8")).toContain("Milk");
  // Read again, as an Agent App reloading the chat, the page says how the
  // recording ended and connects nowhere.
  const after = await agentApp.page(CAPTURE);
  expect(after.html).toContain(
    `The last recording ended. Recording package: ${pkg}`
  );
  expect(after.connectDomains).toEqual([]);
});
