import type { Page } from "@playwright/test";
import { expect, it } from "vitest";

import { observePageObjects } from "../../internal";
import { rooted } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageObjectToolNames,
  pageShowing,
  useChromium,
} from "../../../testing/nodeHost.testSupport";

// The in-page module's activity watcher observes the document, not its root
// element: a host whose module is installed while the document has no root
// element still observes once the root renders.

useChromium();

class Shell {
  readonly sidebar: object;
  constructor(page: Page) {
    this.sidebar = rooted(page.locator("#sidebar"), { close() {} });
  }
}
compiled(Shell, {
  className: "Shell",
  members: [
    {
      memberName: "sidebar",
      kind: "component",
      access: "field",
      componentClassName: "Panel",
      collection: false,
    },
  ],
  tools: [],
  components: [
    {
      className: "Panel",
      members: [
        {
          memberName: "root",
          kind: "locator",
          access: "field",
          collection: false,
        },
      ],
      tools: [
        {
          methodName: "close",
          toolName: "Panel.close",
          description: "Closes the panel.",
          parameters: [],
        },
      ],
    },
  ],
});

it("observes a Page Object registered before the document has its root element, once the root renders", async () => {
  const page = await pageShowing("<main>App</main>");
  await page.evaluate(() => {
    (window as { html?: Element }).html = document.documentElement;
    document.documentElement.remove();
  });
  const host = await hostOn(page, [Shell]);

  // The page runs on without a root element for a while, as it does until
  // the parser creates `<html>`; the host's first observation installs its
  // in-page module then.
  await observePageObjects(host);
  expect(await page.evaluate(() => document.documentElement)).toBeNull();
  expect(pageObjectToolNames(host)).toEqual([]);

  await page.evaluate(() => {
    document.append((window as { html?: Element }).html!);
    document.body.innerHTML =
      '<aside id="sidebar" style="width:240px;height:120px">Sidebar</aside>';
  });

  await expect.poll(() => pageObjectToolNames(host)).toEqual(["Panel.close"]);
});
