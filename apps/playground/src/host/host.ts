// The playground Host reuses the engine a Session uses: ayme's Node Host,
// here over a Playwright Lite page of this document, where a Session's is
// over a Playwright page of the browser it drives.
import type { AymeOptions, AymeRuns } from "@ayme-dev/ayme";
import {
  createNodeHost,
  inspectorPortOf,
  type InspectorPort,
} from "@ayme-dev/ayme/internal";
import { createPage, selectors } from "@ayme-dev/playwright-lite";
import { ListPage } from "#pom/ListPage";

export type PlaygroundHost = {
  readonly inspector: InspectorPort;
  readonly runs: AymeRuns;
};

export const startPlaygroundHost = () => startHost([ListPage]);

export async function startHost(
  pageObjects: AymeOptions["pageObjects"]
): Promise<PlaygroundHost> {
  // The page's limits: a read of Playwright Lite waits without
  // one otherwise, and an action on an element that is not there would
  // never end.
  const page = createPage({ actionTimeout: 1_000, navigationTimeout: 30_000 });
  const ayme = createNodeHost({ page, pageObjects }, selectors);
  await ayme.start();
  return { inspector: inspectorPortOf(ayme), runs: ayme.runs };
}
