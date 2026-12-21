// `ayme_capture`: the Recorder that `ayme mcp` runs on the browser of its
// Session, and the page that shows its window in an Agent App's chat (MCP
// Apps). The recording lives in this process, as MCP Apps expect of the
// server whose page an Agent App shows (ADR-0081).
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { startRecorder, type Recorder } from "@ayme-dev/recorder";
import type { RecordingOutcome } from "@ayme-dev/recorder/contract";
import { askSession, openSession } from "@ayme-dev/session";
import { fromJsonSchema, type McpServer } from "@modelcontextprotocol/server";

import { SESSION_PROCESS } from "./readCommand";

const RECORDER_URI = "ui://ayme/recorder.html";
const MCP_APP_MIME_TYPE = "text/html;profile=mcp-app";

/** The id of the element that names the page's socket, as JSON
 * `{ "socket": url }`. The window's Agent App script reads it. */
const CONFIG_ID = "ayme-recorder-app";

/**
 * The tool an agent calls to show the developer the Recorder in its chat.
 *
 * @experimental `ayme_capture`: its input, what it tells the agent and the
 * message the window sends when the developer finishes may change in any
 * release.
 */
const ayme_capture = "ayme_capture";

/** The tool the Recorder's window calls, through the Agent App, before it
 * tells the chat how the recording ended. */
const TELL = "ayme_capture_tell";

/** Where the Recorder's built files are, beside the command's file. */
export type RecorderFiles = {
  /** The window's folder, which the Recorder serves. */
  readonly window: string;
  /** The in-page toolbar's script. */
  readonly toolbar: string;
  /** The window's script for an Agent App's chat. */
  readonly agentApp: string;
};

type Place = { readonly projectDir: string; readonly name?: string };

/** The command that closes the Session `ayme mcp` reaches, always by its
 * name: the agent's shell may have an AYME_SESSION of its own. With no
 * name it is the one @ayme-dev/session's `nameOf` gives. */
const closeCommand = (place: Place): string =>
  `ayme -s=${place.name ?? "default"} close`;

/** What the agent is told of a recording on a headless browser. */
const headlessText = (place: Place): string =>
  `\nThe Session's browser is headless, so the developer sees no browser to record in. To give them one, close the Session with ${closeCommand(place)}, then call ayme_capture with a url.`;

type Running = { readonly recorder: Recorder; readonly socket: string };

/** What the window says, and the agent is told, of how a recording ended,
 * in the words `ayme capture` prints. */
const endedText = (outcome: RecordingOutcome): string => {
  switch (outcome.kind) {
    case "saved":
      return `The last recording ended. Recording package: ${outcome.folder}/package.yaml`;
    case "empty":
      return "The last recording ended empty; no recording package was created.";
    case "failed":
      return `The last recording failed: ${outcome.reason}`;
  }
};

const inline = (script: string) =>
  script.replace(/<(\/script|!--)/gi, "\\u003C$1");

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const documentOf = (body: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>ayme Recorder</title>
    <style>html,body{margin:0}</style>
  </head>
  <body>
    ${body}
  </body>
</html>
`;

/** The page while `running` records, or one that says why there is none:
 * how the `last` recording ended, if one did. */
async function pageOf(
  running: Running | undefined,
  last: RecordingOutcome | undefined,
  script: string
): Promise<{ html: string; connectDomains: string[] }> {
  if (!running) {
    const why = last ? endedText(last) : "No recording is running.";
    return {
      html: documentOf(
        `<p role="status" style="margin:0;padding:16px;font:14px system-ui,sans-serif;color-scheme:light dark">${escapeHtml(why)} Ask your agent to start a recording.</p>`
      ),
      connectDomains: [],
    };
  }
  const build = await readFile(script, "utf8");
  return {
    html: documentOf(
      `<div id="root"></div>
    <script type="application/json" id="${CONFIG_ID}">${inline(JSON.stringify({ socket: running.socket }))}</script>
    <script type="module">${inline(build)}</script>`
    ),
    connectDomains: [new URL(running.socket).origin],
  };
}

/**
 * The DevTools address of `place`'s Session's browser. With no Session and
 * a `url`, it opens one there, on a browser the developer sees, which stays
 * open after the recording until `ayme close`. Otherwise, why there is no
 * browser to record.
 */
async function sessionBrowser(
  place: Place,
  url: string | undefined
): Promise<{ readonly address: string; readonly headless?: true } | string> {
  const asked = await askSession(place, { address: {} });
  // A headless one is recorded too: a browser automation can act in it.
  if (asked.ok)
    return asked.data as { readonly address: string; readonly headless?: true };
  if (url === undefined)
    return `${asked.text}\nCall ayme_capture with a url to open a Session there.`;
  const opened = await openSession({
    ...place,
    request: { open: { url, headed: true } },
    // This same command, run as the Session's background process.
    processCommand: [process.argv[1]!, SESSION_PROCESS],
  });
  if (!opened.ok) return opened.text;
  return { address: (opened.data as { readonly address: string }).address };
}

/**
 * The Recorder of one `ayme mcp`: `register` adds `ayme_capture`, and the
 * tool its window calls, to a server; `ayme_capture` which starts a Recorder on the browser of `place`'s Session,
 * unless one runs, and the Agent App shows its window, from `files`, in the
 * chat. One recording at a time: the Agent App keeps one `ayme mcp` for the
 * conversation. `end` ends a recording under way, as `ayme mcp` stops, and
 * waits until its Recording Package is written.
 */
export function recorderApp(place: Place, files: RecorderFiles) {
  let running: Running | undefined;
  let starting: Promise<string | undefined> | undefined;
  let last: RecordingOutcome | undefined;
  /** Whether the browser recorded is headless. */
  let headless = false;

  /** The tokens of the recordings whose end a window has told the chat. */
  const told = new Set<string>();

  /** Starts a recording; resolves with why none started, if none did. */
  async function start(url: string | undefined): Promise<string | undefined> {
    const token = randomBytes(24).toString("base64url");
    let recorder: Recorder;
    try {
      const browser = await sessionBrowser(place, url);
      if (typeof browser === "string") return browser;
      headless = browser.headless === true;
      recorder = await startRecorder({
        projectDir: place.projectDir,
        browser: { attach: { cdpEndpoint: browser.address } },
        window: { folder: files.window, token },
        toolbar: { script: files.toolbar },
      });
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    const channel = new URL("channel", recorder.windowUrl!);
    channel.protocol = "ws:";
    channel.searchParams.set("token", token);
    const now = { recorder, socket: channel.href };
    running = now;
    void recorder.done.then((outcome) => {
      last = outcome;
      if (running === now) running = undefined;
    });
    return undefined;
  }

  const register = (server: McpServer) => {
    server.registerTool(
      ayme_capture,
      {
        description: `Experimental: shows the developer the Recorder in this chat, when the Agent App shows MCP Apps, recording what they do in the browser of this folder's Session. With no Session open, give \`url\`: it opens one there on a browser the developer sees, which stays open after the recording until ${closeCommand(place)}. It returns at once. When the developer presses Finish, the window sends a message to this chat with the Recording Package's path. Calling it while a recording runs shows that recording again.`,
        inputSchema: fromJsonSchema<{ url?: string }>({
          type: "object",
          properties: {
            url: {
              type: "string",
              description:
                "Where to open a Session when none is open, such as http://localhost:5173",
            },
          },
        }),
        annotations: { openWorldHint: false },
        // The flat key is the one Agent Apps read before `ui` was nested.
        _meta: {
          ui: { resourceUri: RECORDER_URI },
          "ui/resourceUri": RECORDER_URI,
        },
      },
      async ({ url }) => {
        if (!running) {
          starting ??= start(url).finally(() => (starting = undefined));
          const why = await starting;
          if (why !== undefined)
            return { content: [{ type: "text", text: why }], isError: true };
        }
        return {
          content: [
            {
              type: "text",
              text: `The Recorder shows in this chat, recording the Session's browser. When the developer presses Finish, the window sends a message here with the Recording Package's path; nothing to wait for until then.${headless ? headlessText(place) : ""}`,
            },
          ],
        };
      }
    );

    server.registerTool(
      TELL,
      {
        description:
          "For the Recorder's window in the chat, not the agent: whether the window that asks is the first of its recording to ask, and so the one to tell the chat how the recording ended.",
        inputSchema: fromJsonSchema<{ token: string }>({
          type: "object",
          properties: { token: { type: "string" } },
          required: ["token"],
        }),
        annotations: { openWorldHint: false },
        // Hidden from the agent: MCP Apps lets only the server's own page call it.
        _meta: { ui: { visibility: ["app"] } },
      },
      ({ token }) => {
        const first = !told.has(token);
        told.add(token);
        return {
          content: [{ type: "text", text: first ? "Tell." : "Told already." }],
          structuredContent: { tell: first },
        };
      }
    );

    server.registerResource(
      "Recorder",
      RECORDER_URI,
      { mimeType: MCP_APP_MIME_TYPE },
      async () => {
        // An Agent App may read the page while the call that starts the
        // recording is still under way.
        await starting;
        const { html, connectDomains } = await pageOf(
          running,
          last,
          files.agentApp
        );
        return {
          contents: [
            {
              uri: RECORDER_URI,
              mimeType: MCP_APP_MIME_TYPE,
              text: html,
              _meta: { ui: { csp: { connectDomains } } },
            },
          ],
        };
      }
    );
  };

  return {
    register,
    /** Ends the recording under way, and resolves with how it ended, or
     * with nothing when none was under way. */
    async end(): Promise<RecordingOutcome | undefined> {
      await starting;
      const now = running;
      now?.recorder.end();
      return now?.recorder.done;
    },
  };
}
