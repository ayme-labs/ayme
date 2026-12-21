import { expect, it } from "vitest";

import { useChromium } from "../../../testing/nodeHost.testSupport";
import { savePageProbes } from "../../../testing/savePageProbes.testSupport";

// Playwright's highlight adds an overlay host under <html>; that it is no
// page activity is checked in inPageDriver.runtime.test.ts.

useChromium();

it("probes the page again for a change of the app made while a highlight shows", async () => {
  const { page, probesWhenQuiet, highlight } = await savePageProbes();
  const started = await probesWhenQuiet();

  await highlight(true);
  await page.locator("#host").evaluate((host) => {
    host.append(document.createElement("p"));
  });

  expect(await probesWhenQuiet()).toBeGreaterThan(started);
});
