// `ayme mcp`: MCP over stdio for an Agent App, with one job, showing the
// developer a Session's Inspector and the Recorder in the Agent App's chat
// (MCP Apps). An agent reads and acts on the page through the `ayme`
// commands, never through it.
import { agentAppPage, askSession } from "@ayme-dev/session";
import { McpServer } from "@modelcontextprotocol/server";
import {
  StdioServerTransport,
  serveStdio,
} from "@modelcontextprotocol/server/stdio";

import { version } from "../package.json";
import { ENDING_SIGNALS, UNCAUGHT, shown } from "./capture";
import { recorderApp, type RecorderFiles } from "./recorderApp";

const INSPECTOR_URI = "ui://ayme/inspector.html";

/** The MIME type of a page an Agent App shows (MCP Apps), as
 * `@modelcontextprotocol/ext-apps` names it: its server helpers only add
 * this and the tool's `_meta` below, so the command bundles none of it. */
const MCP_APP_MIME_TYPE = "text/html;profile=mcp-app";

type Place = { readonly projectDir: string; readonly name?: string };

/**
 * One server object an Agent App talks to, with a tool for each window it
 * shows the developer in its chat (ADR-0081). `ayme_inspect` reads nothing
 * from the page and acts on nothing; its page is the Inspector of `place`'s
 * Session with the Inspector's built `script` in it. `recorder` adds
 * `ayme_capture`. An Agent App needs a tool to show a page: it shows a
 * tool's page when the tool is called. Each asks the Session afresh, so it
 * follows a Session started after `ayme mcp`.
 */
export function inspectorServer(
  place: Place,
  script: string,
  recorder?: { readonly register: (server: McpServer) => void }
): McpServer {
  const server = new McpServer({ name: "ayme", version });
  recorder?.register(server);
  server.registerTool(
    "ayme_inspect",
    {
      description:
        "Shows the developer the Inspector of the Session in this chat, when the Agent App shows MCP Apps: the Page Objects and Page Object Tools of the Session's Tab, to watch and run by hand. It reads nothing from the page for you and acts on nothing: run ayme page-objects, ayme tools and ayme call for that.",
      annotations: { readOnlyHint: true, openWorldHint: false },
      // The flat key is the one Agent Apps read before `ui` was nested.
      _meta: {
        ui: { resourceUri: INSPECTOR_URI },
        "ui/resourceUri": INSPECTOR_URI,
      },
    },
    async () => {
      const { ok, text } = await askSession(place, {
        inspector: { agentApp: {} },
      });
      return {
        content: [{ type: "text", text }],
        ...(ok ? {} : { isError: true }),
      };
    }
  );
  server.registerResource(
    "Inspector",
    INSPECTOR_URI,
    { mimeType: MCP_APP_MIME_TYPE },
    async () => {
      const { html, connectDomains } = await agentAppPage(place, script);
      const ui = { csp: { connectDomains: [...connectDomains] } };
      return {
        contents: [
          {
            uri: INSPECTOR_URI,
            mimeType: MCP_APP_MIME_TYPE,
            text: html,
            _meta: { ui },
          },
        ],
      };
    }
  );
  return server;
}

/**
 * Serves {@link inspectorServer} over stdio, under revision 2026-07-28 and
 * the older ones that open with `initialize`, with the Recorder's built
 * `recorderFiles`, and resolves once the connection to the Agent App closed,
 * a signal stopped it or an error nothing caught broke it, and a recording
 * under way ended: with 1 when an error broke it or that recording could not
 * be saved, else 0.
 */
export function serveMcp(
  place: Place,
  script: string,
  recorderFiles: RecorderFiles
): Promise<number> {
  const recorder = recorderApp(place, recorderFiles);
  return new Promise((resolve) => {
    let broke = false;
    // What the developer recorded so far is saved, not lost, however `ayme mcp` stops; a second stop waits for the first.
    let ending: Promise<void> | undefined;
    const end = () =>
      (ending ??= recorder.end().then(
        (outcome) => {
          if (outcome?.kind === "failed")
            process.stderr.write(
              `ayme mcp could not save the recording: ${outcome.reason}\n`
            );
          resolve(broke || outcome?.kind === "failed" ? 1 : 0);
        },
        (cause: unknown) => {
          process.stderr.write(
            `ayme mcp could not end the recording: ${shown(cause)}\n`
          );
          resolve(1);
        }
      ));
    for (const signal of ENDING_SIGNALS) process.on(signal, end);
    for (const event of UNCAUGHT)
      process.on(event, (cause) => {
        process.stderr.write(
          `ayme mcp hit an error it did not expect, and stops after saving a recording under way: ${shown(cause)}\n`
        );
        broke = true;
        void end();
      });
    const transport = new StdioServerTransport();
    const close = transport.close.bind(transport);
    transport.close = async () => {
      await close();
      await end();
    };
    serveStdio(() => inspectorServer(place, script, recorder), { transport });
  });
}
