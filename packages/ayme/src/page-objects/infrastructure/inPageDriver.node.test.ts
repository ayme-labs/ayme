import { renderCompactStructuralNodeForest } from "@ayme-dev/core/structural-observation";
import type { Page } from "@playwright/test";
import { expect, it, vi } from "vitest";

import { inspectorPortOf, observePageObjects } from "../../internal";
import { ayme } from "../domain";
import type { InspectorLook } from "../../shared";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
} from "../../../testing/nodeHost.testSupport";

// Playwright's highlight adds an overlay host under <html>. That is no change
// of the page: the registry must not probe again for it.

useChromium();

const quiet = () => new Promise((resolve) => setTimeout(resolve, 300));

it("a highlight's overlay does not make the registry's page driver probe", async () => {
  const page = await pageShowing(
    '<main id="host"><button>Save</button></main>'
  );
  // Each probe asks the predicate once: its calls count the probes, which
  // no Node front door counts itself.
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
  expect(started).toBeGreaterThan(0);

  // The Inspector highlights through Playwright's `locator.highlight`.
  await inspector.request("highlight", { layer: "hover", refs: [ref!] });
  await quiet();
  expect(await page.locator("x-pw-glass").count()).toBeGreaterThan(0);
  await inspector.request("highlight", { layer: "hover", refs: [] });
  await quiet();

  expect(present.mock.calls.length).toBe(started);
});
