import type {
  InspectorCommandResult,
  InspectorContract,
  InspectorEvent,
  InspectorLook,
  InspectorState,
} from "@ayme-dev/ayme/inspector";

import { attachInspectorHost } from "./mountInspector";
import { renderInspector } from "./renderInspector";
import { replaceInspectorTransport } from "../shared/infrastructure";

/**
 * The Inspector contract as a request per method and a stream of its
 * events: the shape of a Node Host's `inspectorPortOf`.
 */
type InspectorPort = {
  request(method: string, params?: unknown): Promise<unknown>;
  subscribe(listener: (event: unknown) => void): () => void;
};

/**
 * Mounts the Inspector's panel in this page, fed by `port` instead of by an
 * ayme runtime in the page: it floats, docks, resizes and collapses as the
 * panel `mountInspector` mounts, and remembers its layout the same way. The
 * panel shows no Connections pill, since only a runtime in the page
 * publishes through WebMCP. Mount it once per document.
 *
 * @experimental
 */
export function mountInspectorWithPort(port: InspectorPort) {
  const command = (method: string) => (params?: unknown) =>
    port.request(method, params) as Promise<InspectorCommandResult>;
  const contract: InspectorContract = {
    getState: () => port.request("getState") as Promise<InspectorState>,
    subscribe: (observer) =>
      port.subscribe((event) => observer.onEvent(event as InspectorEvent)),
    runTool: command("runTool"),
    highlight: command("highlight"),
    demo: command("demo"),
    look: () => port.request("look") as Promise<InspectorLook>,
    pomDefinitionText: (params) =>
      port.request("pomDefinitionText", params) as Promise<string>,
  };
  // The panel shares the page's document, so it sees the page change as the
  // in-page panel does: not `external`.
  replaceInspectorTransport(contract);
  const { host, shadowRoot } = attachInspectorHost();
  const unmountUi = renderInspector(shadowRoot, { connections: false });
  return {
    dispose() {
      unmountUi();
      host.remove();
    },
  };
}
