// `ayme_capture`: the front of the Recorder that the Session's process runs,
// and the page that shows its window in an Agent App's chat (MCP Apps).
import { readFile } from "node:fs/promises";
import {
  openSession,
  recordingsOf,
  recordingStatus,
  startRecording,
  type SessionAnswer,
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

type Place = { readonly projectDir: string; readonly name?: string };

/** The command that closes the Session `ayme mcp` reaches, always by its
 * name: the agent's shell may have an AYME_SESSION of its own. With no
 * name it is the one @ayme-dev/session's `nameOf` gives. */
const closeCommand = (place: Place): string =>
  `ayme -s=${place.name ?? "default"} close`;

/** What the page's script reads of the recordings of the folder's Session: the
 * window's script (agentAppMount.tsx) reads the same shape. */
type PageConfig = {
  /** The recording that runs, and its window's channel. */
  readonly recording?: { readonly id: string; readonly socket: string };
  /** What to say of each recording that ended, by its id. */
  readonly ended: Readonly<Record<string, string>>;
};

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
 * Asks `place`'s Session for a recording. With no Session and a `url`, it
 * opens one there, on a browser the developer sees, which stays open after
 * the recording until `ayme close`.
 */
async function startOn(
  place: Place,
  url: string | undefined
): Promise<SessionAnswer> {
  const asked = await startRecording(place);
  if (!asked.noSession) return asked;
  if (url === undefined)
    return {
      ok: false,
      text: `${asked.text}\nCall ${ayme_capture} with a url to open a Session there.`,
    };
  const opened = await openSession({
    ...place,
    request: { open: { url, headed: true } },
    // This same command, run as the Session's background process.
    processCommand: [process.argv[1]!, SESSION_PROCESS],
  });
  return opened.ok ? startRecording(place) : opened;
}

/**
 * The front of the Recorder in an `ayme mcp`: `register` adds `ayme_capture`
 * and `ayme_capture_status` to a server. The Session's process runs the
 * Recorder, and this one keeps nothing of it: each call and each read of
 * the page asks the Session, so any `ayme mcp` of the folder tells of a
 * recording another one started, also once that one is gone. `agentApp` is
 * the window's built script for a chat.
 */
export function recorderApp(place: Place, agentApp: string) {
  /** The start under way that this one asked for: an Agent App may read the
   * page before the call that starts the recording answered. */
  let starting: Promise<unknown> | undefined;

  const register = (server: McpServer) => {
    server.registerTool(
      ayme_capture,
      {
        description: `Experimental: starts a recording of what the developer does in the browser of this folder's Session, and shows them the Recorder in this chat, when the Agent App shows MCP Apps. With no Session open, give \`url\`: it opens one there on a browser the developer sees, which stays open after the recording until ${closeCommand(place)}. With one open, \`url\` is not used: it records the page that Session shows. A Session on a headless browser is refused. It returns at once. When the developer presses Finish, the window sends a message to this chat with the Recording Package's path; ${ayme_capture_status} tells the same when no message came. One recording runs at a time.`,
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
        const asking = startOn(place, url);
        starting = asking;
        const { ok, text } = await asking;
        return {
          content: [{ type: "text", text }],
          ...(ok ? {} : { isError: true }),
        };
      }
    );

    server.registerTool(
      ayme_capture_status,
      {
        description: `Experimental: how a recording ${ayme_capture} started stands: whether it still runs, or how it ended, with its Recording Package's path. Give \`recording\`, the id ${ayme_capture} answered with, to ask of that one; without it, it tells of the one that runs, or else the last that ended. It reads nothing from the page and acts on nothing.`,
        inputSchema: fromJsonSchema<{ recording?: string }>({
          type: "object",
          properties: {
            recording: {
              type: "string",
              description: `The id of a recording, as ${ayme_capture} answered: "Recording <id> started."`,
            },
          },
        }),
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      async ({ recording }) => ({
        content: [
          {
            type: "text",
            text: await recordingStatus(place, recording),
          },
        ],
      })
    );

    server.registerResource(
      "Recorder",
      RECORDER_URI,
      { mimeType: MCP_APP_MIME_TYPE },
      async () => {
        await starting;
        const { running, ended } = await recordingsOf(place);
        const config: PageConfig = {
          ...(running
            ? { recording: { id: running.id, socket: running.socket } }
            : {}),
          ended: Object.fromEntries(ended),
        };
        const { html, connectDomains } = await pageOf(config, agentApp);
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

  return { register };
}
