// This page as the Host of its own document, on the engine a Session uses:
// ayme's Node Host over a Playwright Lite page of this document, as a
// Session is the Host of a Tab over a Playwright page of the browser it
// drives.
import type { AymeRuns } from "@ayme-dev/ayme";
import {
  createNodeHost,
  inspectorPortOf,
  type InspectorPort,
} from "@ayme-dev/ayme/internal";
import { createPage, selectors } from "@ayme-dev/playwright-lite";
import { ListPage } from "#pom/ListPage";

/** The Caller ayme names a Run from the Inspector with. */
const INSPECTOR_CALLER = "inspector";

export type PlaygroundHost = {
  /** The Inspector contract of the page, as a Session serves a Tab's. */
  readonly inspector: InspectorPort;
  readonly runs: AymeRuns;
  stop(): void;
};

/**
 * Starts the Host of this document with the demo's Page Objects. `ignore`
 * names what is not the demo, the Inspector's frame included.
 */
export async function startPlaygroundHost(
  ignore: string
): Promise<PlaygroundHost> {
  // The browser runtime's limits: a read of Playwright Lite waits without
  // one otherwise, and an action on an element that is not there would
  // never end.
  const page = createPage({ actionTimeout: 1_000, navigationTimeout: 30_000 });
  const ayme = createNodeHost(
    { page, pageObjects: [ListPage], ignore },
    selectors
  );
  const stop = await ayme.start();
  const port = inspectorPortOf(ayme);
  return {
    inspector: {
      subscribe: (listener) => port.subscribe(listener),
      // A Run from the Inspector is the Inspector's, whatever the window
      // names, as a Session's is.
      request: (method, params) =>
        port.request(
          method,
          method === "runTool"
            ? { ...(params as object), by: INSPECTOR_CALLER }
            : params
        ),
    },
    runs: ayme.runs,
    stop,
  };
}
