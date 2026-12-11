import { renderCompactStructuralNodeForest } from "@ayme-dev/core/structural-observation";
import { describe, expect, it } from "vitest";

import { inspectorPortOf } from "../internal";
import type { InspectorLook } from "../inspector";
import {
  hostOn,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../testing/nodeHost.testSupport";

useChromium();

/** The page state a look at the host's page reads, as compact text. */
async function lookAt(ayme: NodeHost): Promise<string> {
  const look = (await inspectorPortOf(ayme).request(
    "look",
    undefined
  )) as InspectorLook;
  return renderCompactStructuralNodeForest(look.projected);
}

describe("a look at the page of a Node Host", () => {
  it("captures a link whose accessible name starts and ends with a slash", async () => {
    const page = await pageShowing('<a id="home" href="/">/</a>');
    const ayme = await hostOn(page, []);

    const text = await lookAt(ayme);

    const homeRef = text.match(/(?:^|\s)(e\d+) link "\/"/)?.[1];
    if (!homeRef) throw new Error("Expected a Structural Ref for the link.");
    expect(await page.locator(`ayme-ref=${homeRef}`).getAttribute("id")).toBe(
      "home"
    );
  });
});
