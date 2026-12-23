import { createRequire } from "node:module";
import { expect, it, onTestFinished } from "vitest";

import { hostOn, useChromium } from "../../testing/nodeHost.testSupport";
import { errorText } from "../shared";

useChromium();

/** Playwright loaded a second time, as a project with two installs of it has it. */
function anotherPlaywright(): typeof import("@playwright/test") {
  const require = createRequire(import.meta.url);
  const loaded = { ...require.cache };
  for (const file of Object.keys(loaded))
    if (/[\\/]playwright(-core)?[\\/]/.test(file)) delete require.cache[file];
  try {
    return require("playwright");
  } finally {
    Object.assign(require.cache, loaded);
  }
}

it("refuses to start on a Page of another copy of Playwright, whose elements it could not read", async () => {
  const browser = await anotherPlaywright().chromium.launch();
  onTestFinished(() => browser.close());
  const page = await browser.newPage();

  expect(await hostOn(page, []).then(() => "started", errorText)).toBe(
    "RuntimeStateError: This Page comes from another copy of Playwright than the @playwright/test ayme uses, so ayme cannot read its elements. Install one version of Playwright in the project, and open the Page with it."
  );
});
