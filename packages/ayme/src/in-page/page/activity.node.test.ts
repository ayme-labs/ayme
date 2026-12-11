import { renderCompactStructuralNodeForest } from "@ayme-dev/core/structural-observation";
import type { Page } from "@playwright/test";
import { expect, it, vi } from "vitest";

import { inspectorPortOf, observePageObjects } from "../../internal";
import { ayme } from "../../page-objects/domain";
import type { InspectorLook } from "../../shared";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
} from "../../../testing/nodeHost.testSupport";

// Playwright's highlight adds an overlay host under <html>; that it is no
// page activity is checked in inPageDriver.node.test.ts. A change of the app
// made while it shows still is.

useChromium();

const quiet = () => new Promise((resolve) => setTimeout(resolve, 300));

it("a change of the app still is", async () => {
  const page = await pageShowing(
    '<main id="host"><button>Save</button></main>'
  );
  // Each probe asks the predicate once: its calls count the probes the
  // page's activity starts, which no Node front door counts itself.
  const present = vi.fn(() => true);
  class SavePage {
    constructor(readonly page: Page) {}
    get button() {
      return this.page.getByRole("button", { name: "Save" });
    }
  }
  ayme({ present })(SavePage);
  compiled(SavePage, {
    className: "SavePage",
    members: [{ memberName: "button", kind: "locator", access: "getter" }],
    tools: [],
    components: [],
  });
  const host = await hostOn(page, [SavePage]);
  const inspector = inspectorPortOf(host);
  await observePageObjects(host);
  const look = (await inspector.request("look", undefined)) as InspectorLook;
  const ref = /\b(e\d+) button "Save"/.exec(
    renderCompactStructuralNodeForest(look.projected)
  )?.[1];
  expect(ref).toBeDefined();
  await quiet();
  const started = present.mock.calls.length;

  await inspector.request("highlight", { layer: "hover", refs: [ref!] });
  await page.locator("#host").evaluate((host) => {
    host.append(document.createElement("p"));
  });
  await quiet();

  expect(present.mock.calls.length).toBeGreaterThan(started);
});
