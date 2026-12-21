import { App } from "@modelcontextprotocol/ext-apps/app-with-deps";

import { openRecorderChannel } from "../channel";
import {
  type AgentAppPage,
  INLINE_HEIGHT,
  mountAgentAppWindow,
  RECORDER_LOST,
  showNotice,
  STARTING,
  windowFor,
} from "./agentAppMount";

// The window's script as an Agent App shows it in its chat (MCP Apps): `ayme
// mcp` puts it inside the page, with the recordings it ran and, for the one
// that runs, the address of the recorder's channel and the token that
// admits it (ADR-0081). It only mounts what agentAppMount.tsx decides.

const page = JSON.parse(
  document.getElementById("ayme-recorder-app")!.textContent!
) as AgentAppPage;

const root = document.getElementById("root")!;
showNotice(root, STARTING);

const app = new App(
  { name: "ayme-recorder", version: "1" },
  {},
  { autoResize: false }
);
app.onteardown = async () => ({});
let shown = false;
// Before `connect`: the Agent App may hand the result on at once.
app.addEventListener("toolresult", (result) => {
  if (shown) return;
  shown = true;
  const show = windowFor(page, result);
  if ("notice" in show) {
    showNotice(root, show.notice);
    return void app.sendSizeChanged({ height: root.scrollHeight });
  }
  let unmount = () => {};
  const channel = openRecorderChannel(show.socket, {
    reportsEnd: true,
    onLost: () => {
      unmount();
      showNotice(root, RECORDER_LOST);
    },
  });
  void app.sendSizeChanged({ height: INLINE_HEIGHT });
  unmount = mountAgentAppWindow(
    root,
    channel,
    (text) =>
      void app.sendMessage({ role: "user", content: [{ type: "text", text }] })
  );
});
// Not shown by an Agent App after all: nothing hands it a result.
void app.connect().catch(() => {});
