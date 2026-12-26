import { expect, it } from "vitest";

import {
  hostOn,
  pageObjectTree,
  pageShowing,
  testOrigin,
  useChromium,
} from "../../../testing/nodeHost.testSupport";

useChromium();

it("lists a Tab that shows an SVG image, which has no body, as a page without Page Objects", async () => {
  const page = await pageShowing("");
  const address = `${testOrigin}/logo.svg`;
  await page.route(address, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
    })
  );
  await page.goto(address);
  const ayme = await hostOn(page, []);

  expect(await pageObjectTree(ayme)).toBe("No Page Object is on the page.");
});

it.each([
  ["froze Element.prototype", () => void Object.freeze(Element.prototype)],
  [
    "made attachShadow read-only",
    () =>
      void Object.defineProperty(Element.prototype, "attachShadow", {
        writable: false,
      }),
  ],
])("installs on a page that %s", async (_, lock) => {
  const page = await pageShowing("");
  await page.evaluate(lock);
  const ayme = await hostOn(page, []);

  expect(await pageObjectTree(ayme)).toBe("No Page Object is on the page.");
});
