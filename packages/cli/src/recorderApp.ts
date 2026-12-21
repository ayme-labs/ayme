// `ayme_capture`: the Recorder that `ayme mcp` runs on the browser of its
// Session, and the page that shows its window in an Agent App's chat (MCP
// Apps). The recording lives in this process, as MCP Apps expect of the
// server whose page an Agent App shows (ADR-0081).
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { startRecorder, type Recorder } from "@ayme-dev/recorder";
import type { RecordingOutcome } from "@ayme-dev/recorder/contract";
import {
  openSession,
  recordSession,
  type SessionRecording,
} from "@ayme-dev/session";
import { fromJsonSchema, type McpServer } from "@modelcontextprotocol/server";

import { SESSION_PROCESS } from "./readCommand";

const RECORDER_URI = "ui://ayme/recorder.html";
const MCP_APP_MIME_TYPE = "text/html;profile=mcp-app";

/** The id of the element that holds what the page's script reads, as JSON:
 * a {@link PageConfig}. */
const CONFIG_ID = "ayme-recorder-app";

/**
 * The tool an agent calls to start a recording and show the developer the
 * Recorder in its chat.
 *
 * @experimental `ayme_capture`: its input, what it tells the agent and the
 * message the window sends when the developer finishes may change in any
 * release.
 */
const ayme_capture = "ayme_capture";

/**
 * The tool that tells an agent how the recording stands: the window's
 * message at the end reaches the chat only while the Agent App shows the
 * window.
 *
 * @experimental `ayme_capture_status`: what it tells the agent may change
 * in any release.
 */
const ayme_capture_status = "ayme_capture_status";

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

/** A recording `ayme mcp` runs. */
type Recording = {
  /** Its name in the tool's result and in the page: a window in the chat
   * shows the recording its own tool call started, and no other. No
   * secret. */
  readonly id: string;
  readonly recorder: Recorder;
  /** Its window's channel, with the token that admits a window of the
   * chat. */
  readonly socket: string;
};

/** What the page's script reads of the recordings of this `ayme mcp`: the
 * window's script (agentAppMount.tsx) reads the same shape. */
type PageConfig = {
  /** The recording that runs, and its window's channel. */
  readonly recording?: { readonly id: string; readonly socket: string };
  /** What to say of each recording that ended, by its id. */
  readonly ended: Readonly<Record<string, string>>;
};

/** What the agent, and a window opened after the end, are told of how the
 * recording `id` ended, in the words `ayme capture` prints. */
const endedText = (id: string, outcome: RecordingOutcome): string => {
  switch (outcome.kind) {
    case "saved":
      return `Recording ${id} ended. Recording package: ${outcome.folder}/package.yaml`;
    case "empty":
      return `Recording ${id} ended empty; no recording package was created.`;
    case "failed":
      return `Recording ${id} failed: ${outcome.reason}`;
  }
};

/** What the agent is told of the recording `id` that its call started. The
 * window's script knows its own recording by this text's first sentence
 * (`windowFor` in agentAppMount.tsx): change both together. An Agent App
 * that shows no MCP Apps does not say so when it connects, as Claude Code
 * does not, so the text names the window's own address for that case. */
const startedText = (id: string, windowUrl: string | null): string =>
  `Recording ${id} started. Its Recorder shows in this chat when the Agent App shows MCP Apps${windowUrl ? `; if the developer sees none, they can open ${windowUrl} in a browser` : ""}. It records what the developer does in the Session's browser. When the developer presses Finish, the Recorder's window sends a message here with the Recording Package's path; nothing to wait for until then. If the developer says they finished and no message came, ${ayme_capture_status} tells how the recording ended.`;

/** What the agent is told when it asks for a recording while `id` runs. */
const runsText = (id: string, windowUrl: string | null): string =>
  `Recording ${id} already runs, and ayme mcp records one at a time. Its Recorder shows earlier in this chat${windowUrl ? `; if the developer does not see it, they can open ${windowUrl} in a browser` : ""}.`;

const inline = (script: string) =>
  script.replace(/<(\/script|!--)/gi, "\\u003C$1");

/** The page of every `ayme_capture` call: the window's script, which shows
 * the recording its own call started once the Agent App hands it that
 * call's result, and `config`. It may connect only to the recording that
 * runs. */
async function pageOf(
  config: PageConfig,
  script: string
): Promise<{ html: string; connectDomains: string[] }> {
  const build = await readFile(script, "utf8");
  return {
    html: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>ayme Recorder</title>
    <style>html,body{margin:0}</style>
  </head>
  <body>
    <div id="root"></div>
    <script type="application/json" id="${CONFIG_ID}">${inline(JSON.stringify(config))}</script>
    <script type="module">${inline(build)}</script>
  </body>
</html>
`,
    connectDomains: config.recording
      ? [new URL(config.recording.socket).origin]
      : [],
  };
}

/**
 * A recording on `place`'s Session's browser, as the Session grants it: one
 * at a time, on a browser the developer sees. With no Session and a `url`,
 * it opens one there, on a browser the developer sees, which stays open
 * after the recording until `ayme close`. Otherwise, why there is none.
 */
async function sessionRecording(
  place: Place,
  url: string | undefined
): Promise<Extract<SessionRecording, { kind: "recording" }> | string> {
  const asked = await recordSession(place);
  if (asked.kind === "recording") return asked;
  if (asked.kind === "refused") return asked.text;
  if (url === undefined)
    return `${asked.text}\nCall ${ayme_capture} with a url to open a Session there.`;
  const opened = await openSession({
    ...place,
    request: { open: { url, headed: true } },
    // This same command, run as the Session's background process.
    processCommand: [process.argv[1]!, SESSION_PROCESS],
  });
  if (!opened.ok) return opened.text;
  const again = await recordSession(place);
  return again.kind === "recording" ? again : again.text;
}

/**
 * The Recorder of one `ayme mcp`: `register` adds `ayme_capture` and
 * `ayme_capture_status` to a server. `ayme_capture` starts a Recorder on
 * the browser of `place`'s Session, unless one runs, and the Agent App
 * shows its window, from `files`, in the chat. One recording at a time: the
 * Agent App keeps one `ayme mcp` for the conversation, and the Session
 * refuses a second `ayme mcp` while this one records. `end` ends a
 * recording under way, as `ayme mcp` stops, and waits until its Recording
 * Package is written.
 */
export function recorderApp(place: Place, files: RecorderFiles) {
  let running: Recording | undefined;
  let starting: Promise<Recording | string> | undefined;
  /** How each recording that ended did, by its id, the last one last. */
  const ended = new Map<string, RecordingOutcome>();

  /** Starts a recording; resolves with why none started, if none did. */
  async function start(url: string | undefined): Promise<Recording | string> {
    const token = randomBytes(24).toString("base64url");
    const session = await sessionRecording(place, url);
    if (typeof session === "string") return session;
    let recorder: Recorder;
    try {
      recorder = await startRecorder({
        projectDir: place.projectDir,
        browser: { attach: { cdpEndpoint: session.address } },
        window: { folder: files.window, token },
        toolbar: { script: files.toolbar },
      });
    } catch (error) {
      session.ended();
      return error instanceof Error ? error.message : String(error);
    }
    const channel = new URL("channel", recorder.windowUrl!);
    channel.protocol = "ws:";
    channel.searchParams.set("token", token);
    const now: Recording = {
      id: randomBytes(4).toString("hex"),
      recorder,
      socket: channel.href,
    };
    running = now;
    void recorder.done.then((outcome) => {
      ended.set(now.id, outcome);
      running = undefined;
      session.ended();
    });
    // A recording ends with its Session: `ayme detach` leaves the browser
    // running, and the next Session of it knows of no recording.
    void session.sessionEnded.then(() => {
      if (running === now) recorder.end();
    });
    return now;
  }

  const register = (server: McpServer) => {
    server.registerTool(
      ayme_capture,
      {
        description: `Experimental: starts a recording of what the developer does in the browser of this folder's Session, and shows them the Recorder in this chat, when the Agent App shows MCP Apps. With no Session open, give \`url\`: it opens one there on a browser the developer sees, which stays open after the recording until ${closeCommand(place)}. A Session on a headless browser is refused. It returns at once. When the developer presses Finish, the window sends a message to this chat with the Recording Package's path; ${ayme_capture_status} tells the same when no message came. One recording runs at a time.`,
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
        const text = (text: string) => ({
          content: [{ type: "text" as const, text }],
        });
        // One recording, one call, one window: a call that meets a start
        // under way, or a recording, starts none.
        if (starting) await starting;
        if (running)
          return text(runsText(running.id, running.recorder.windowUrl));
        starting = start(url).finally(() => (starting = undefined));
        const started = await starting;
        return typeof started === "string"
          ? { ...text(started), isError: true }
          : text(startedText(started.id, started.recorder.windowUrl));
      }
    );

    server.registerTool(
      ayme_capture_status,
      {
        description: `Experimental: how the recording ${ayme_capture} started stands: whether it still runs, or how the last one ended, with its Recording Package's path. It reads nothing from the page and acts on nothing.`,
        inputSchema: fromJsonSchema<Record<string, never>>({
          type: "object",
          properties: {},
        }),
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      () => {
        const last = [...ended].at(-1);
        return {
          content: [
            {
              type: "text",
              text: running
                ? `Recording ${running.id} runs: the developer has not finished it.`
                : last
                  ? endedText(...last)
                  : `No recording ran in this conversation. ${ayme_capture} starts one.`,
            },
          ],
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
        const config: PageConfig = {
          ...(running
            ? { recording: { id: running.id, socket: running.socket } }
            : {}),
          ended: Object.fromEntries(
            [...ended].map(([id, outcome]) => [id, endedText(id, outcome)])
          ),
        };
        const { html, connectDomains } = await pageOf(config, files.agentApp);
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
