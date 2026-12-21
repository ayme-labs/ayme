import { expect, it } from "vitest";

import { useChromium } from "../../../testing/nodeHost.testSupport";
import { savePageProbes } from "../../../testing/savePageProbes.testSupport";

// Playwright's highlight adds an overlay host under <html>. That is no change
// of the page: the registry must not probe again for it.

useChromium();

it("leaves the registry's page driver idle while a highlight's overlay comes and goes", async () => {
  const { page, probesWhenQuiet, highlight } = await savePageProbes();
  const started = await probesWhenQuiet();
  expect(started).toBeGreaterThan(0);

  // The Inspector highlights through Playwright's `locator.highlight`.
  await highlight(true);
  expect(await page.locator("x-pw-glass").count()).toBeGreaterThan(0);
  expect(await probesWhenQuiet()).toBe(started);
  await highlight(false);

  expect(await probesWhenQuiet()).toBe(started);
});
