import type { Layer } from "effect";

import type { SessionBrowser } from "../../session/application";
import { e2eBrowser } from "./live/e2eBrowser";
import { projectE2E } from "./projectE2E";

/** The browser of a Session of a project that tests with e2e; undefined for
 * every other project. */
export const projectE2EBrowser = (
  projectDir: string
): Layer.Layer<SessionBrowser> | undefined => {
  const web = projectE2E(projectDir);
  return web === undefined ? undefined : e2eBrowser(web);
};
