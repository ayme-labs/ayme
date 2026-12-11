import { renderCompactStructuralNodeForest } from "@ayme-dev/core/structural-observation";
import { describe, expect, it } from "vitest";

import { inspectorPortOf } from "../../internal";
import type { InspectorLook } from "../../inspector";
import {
  hostOn,
  pageShowing,
  useChromium,
} from "../../../testing/nodeHost.testSupport";

useChromium();

describe("registering a selector filter on a Node Host", () => {
  it("keeps a selector as data, checked through the page's module, and leaves out what it matches", async () => {
    const page = await pageShowing(
      '<main><button>Save</button></main><aside id="panel"><button>Get help</button></aside>'
    );
    const ayme = await hostOn(page, [], { ignore: "#panel" });

    const look = (await inspectorPortOf(ayme).request(
      "look",
      undefined
    )) as InspectorLook;
    const text = renderCompactStructuralNodeForest(look.projected);

    expect(text).toContain("Save");
    expect(text).not.toContain("Get help");
  });
});
