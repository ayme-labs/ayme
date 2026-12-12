import type {
  InspectorCommandResult,
  InspectorContract,
  InspectorEvent,
  InspectorLook,
  InspectorState,
} from "@ayme-dev/ayme/inspector";

import { mountInspectorOver } from "./mountInspector";
import type { Layout } from "../panel/domain";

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
 * publishes through WebMCP. While a Run it started runs, it lets clicks
 * through to the page under it, so the Run reaches what the panel covers.
 * It is the page's one Inspector: it throws while another is mounted, and
 * `mountInspector` throws while it is.
 *
 * @param options.layout - Where the panel sits until the visitor chooses a
 *   placement on this site: `"float"`, the default, or docked `"left"`,
 *   `"right"` or `"bottom"`.
 * @experimental
 */
export function mountInspectorWithPort(
  port: InspectorPort,
  options: { layout?: Layout } = {}
) {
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
  return mountInspectorOver(contract, options.layout);
}
