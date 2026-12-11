import type { ToolInfo } from "@ayme-dev/ayme/inspector";

import {
  inspectorClient,
  useInspectorState,
  type InspectorClient,
} from "../../shared/infrastructure";

/** The tools the panel can run now. */
export type LiveTools = Readonly<{
  /**
   * Every tool the session lists, `page_objects` first: each one whose Page
   * Object or element is on the page. A tool can be listed and unavailable
   * (ADR-0062): `available` says whether a call would run it, and `reason`
   * why not.
   */
  live: readonly ToolInfo[];
}>;

let snapshot: LiveTools | undefined;

// The same object until something changes: the contract hands back the same
// list until it changes, so keep one.
function liveToolsOf(client: InspectorClient): LiveTools {
  const live = client.current().tools;
  if (snapshot?.live !== live) snapshot = Object.freeze({ live });
  return snapshot;
}

/**
 * The live tools of the started session, read from the Inspector contract
 * and kept current: the runtime announces each change.
 */
export function useLiveTools(
  client: InspectorClient = inspectorClient()
): LiveTools {
  useInspectorState(client);
  return liveToolsOf(client);
}
