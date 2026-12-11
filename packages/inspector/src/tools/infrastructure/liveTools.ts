import type { ToolInfo } from "@ayme-dev/ayme/inspector";

import {
  inspectorClient,
  useInspectorState,
  type InspectorClient,
} from "../../shared/infrastructure";

/**
 * The tools the panel can run now, read from the Inspector contract and kept
 * current: every tool the session lists, each one whose Page Object or
 * element is on the page. A tool can be listed and unavailable (ADR-0062):
 * `available` says whether a call would run it, and `reason` why not. The
 * contract hands back the same array until the list changes.
 */
export function useLiveTools(
  client: InspectorClient = inspectorClient()
): readonly ToolInfo[] {
  return useInspectorState(client).tools;
}
