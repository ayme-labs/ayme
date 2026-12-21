import { App } from "@modelcontextprotocol/ext-apps/app-with-deps";

import { openRecorderChannel } from "../channel";
import {
  INLINE_HEIGHT,
  mountAgentAppWindow,
  showRecorderLost,
} from "./agentAppMount";

// The window's script as an Agent App shows it in its chat (MCP Apps): `ayme
// mcp` puts it inside the page, with the address of the recorder's channel
// and the token that admits it (ADR-0081). It only mounts the window.

const { socket } = JSON.parse(
  document.getElementById("ayme-recorder-app")!.textContent!
) as { readonly socket: string };

const app = new App(
  { name: "ayme-recorder", version: "1" },
  {},
  { autoResize: false }
);
app.onteardown = async () => ({});
const connected = app.connect().then(
  () => {
    void app.sendSizeChanged({ height: INLINE_HEIGHT });
    return true;
  },
  // Not shown by an Agent App after all: there is no chat to tell.
  () => false
);

const root = document.getElementById("root")!;
let unmount = () => {};
const channel = openRecorderChannel(socket, {
  onLost: () => {
    unmount();
    showRecorderLost(root);
  },
});
/** Whether this window is the one to tell the chat: the first of its
 * recording to ask `ayme mcp`, or any, when the Agent App passes no call. */
const first = () =>
  app
    .callServerTool({
      name: "ayme_capture_tell",
      arguments: { token: new URL(socket).searchParams.get("token") },
    })
    .then(
      (answer) =>
        (answer.structuredContent as { tell?: boolean } | undefined)?.tell !==
        false,
      () => true
    );

unmount = mountAgentAppWindow(root, channel, (text) => {
  void (async () => {
    if ((await connected) && (await first()))
      await app.sendMessage({
        role: "user",
        content: [{ type: "text", text }],
      });
  })();
});
