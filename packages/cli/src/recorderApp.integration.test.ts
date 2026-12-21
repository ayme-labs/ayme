import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { McpServer } from "@modelcontextprotocol/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { recorderApp } from "./recorderApp";

// Integration tests: what `ayme_capture` answers in a project folder where no
// Session is open. The command file a Session's background process runs is
// a stub that prints what it was started with and exits, so no Session
// starts: the end-to-end test in `apps/mcp-fixture` records in a real one.

type Handler = (input: Record<string, unknown>) => Promise<unknown>;

let folder: string;
const commandFile = process.argv[1];

beforeEach(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), "ayme-cli-capture-")));
  vi.stubEnv("AYME_CACHE_DIR", join(folder, "cache"));
  const stub = join(folder, "command.mjs");
  writeFileSync(
    stub,
    "console.error(JSON.stringify(process.argv.slice(2))); process.exit(1);\n"
  );
  process.argv[1] = stub;
});
afterEach(() => {
  process.argv[1] = commandFile;
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

/** `ayme_capture`, what it says it does, and the Recorder's page, as `ayme
 * mcp` in `folder` has them, for the Session `name` names. */
function recorder(name?: string) {
  const tools = new Map<string, Handler>();
  const descriptions = new Map<string, string>();
  let page: (() => Promise<unknown>) | undefined;
  const server = {
    registerTool: (
      tool: string,
      config: { description: string },
      handler: Handler
    ) => {
      tools.set(tool, handler);
      descriptions.set(tool, config.description);
    },
    registerResource: (
      _name: string,
      _uri: string,
      _meta: unknown,
      read: () => Promise<unknown>
    ) => void (page = read),
  };
  const agentApp = join(folder, "agentApp.js");
  writeFileSync(agentApp, "/* the window's script */");
  recorderApp({ projectDir: folder, name }, agentApp).register(
    server as unknown as McpServer
  );
  return {
    capture: tools.get("ayme_capture")!,
    status: tools.get("ayme_capture_status")!,
    description: descriptions.get("ayme_capture")!,
    page: page!,
  };
}

it("tells the agent to close the Session by its name, the default one too", () => {
  expect(recorder().description).toContain("until ayme -s=default close.");
  expect(recorder("shop").description).toContain("until ayme -s=shop close.");
});

describe("ayme_capture with no Session open", () => {
  it("says there is no Session and how to open one, and its page has the window's script with no recording to connect to", async () => {
    const { capture, page } = recorder();
    expect(await capture({})).toEqual({
      content: [
        {
          type: "text",
          text: expect.stringMatching(
            new RegExp(
              // The folder is a path, read literally.
              `^No Session is open in ${folder.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\..*\nCall ayme_capture with a url to open a Session there\\.$`
            )
          ),
        },
      ],
      isError: true,
    });
    expect(await page()).toMatchObject({
      contents: [
        {
          text: expect.stringMatching(
            /<script type="application\/json" id="ayme-recorder-app">\{"ended":\{\}\}<\/script>\s*<script type="module">\/\* the window's script \*\/<\/script>/
          ),
          _meta: { ui: { csp: { connectDomains: [] } } },
        },
      ],
    });
  });

  it("with a url, starts a Session there on a browser the developer sees, by running this same command as its background process", async () => {
    const { capture } = recorder();
    const answer = (await capture({ url: "http://localhost:5173/" })) as {
      content: { text: string }[];
      isError: boolean;
    };
    expect(answer.isError).toBe(true);
    // The stub's line: the word that makes a Session's process, and its options.
    const [word, options] = JSON.parse(answer.content[0]!.text) as string[];
    expect(word).toBe("__session");
    expect(JSON.parse(options!)).toMatchObject({
      projectDir: folder,
      request: { open: { url: "http://localhost:5173/", headed: true } },
    });
  });
});

it("ayme_capture_status says that no recording ran, and which tool starts one, before any did, and that nothing is kept of one asked for by its id", async () => {
  const { status } = recorder();
  expect(await status({})).toEqual({
    content: [
      {
        type: "text",
        text: "No recording ran on this folder's Session. ayme_capture starts one.",
      },
    ],
  });
  expect(await status({ recording: "1a2b3c4d" })).toEqual({
    content: [
      {
        type: "text",
        text: "Nothing is kept of a recording 1a2b3c4d on this folder's Session.",
      },
    ],
  });
});
