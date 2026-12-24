import type { Page } from "@playwright/test";
import { expect, it } from "vitest";

import { ayme as aymeModel } from "../page-objects/domain";
import {
  callerOf,
  compiled,
  hostOn,
  pageShowing,
  useChromium,
} from "../../testing/nodeHost.testSupport";

useChromium();

it("lists and runs the page's Page Objects when one of them is rooted in a frame, and names that one", async () => {
  const page = await pageShowing(
    '<main><button>Save</button></main><iframe srcdoc="<section id=widget><button>Add</button></section>"></iframe>'
  );
  await page.frameLocator("iframe").getByRole("button").waitFor();
  class Main {
    constructor(readonly page: Page) {}
    async save() {
      await this.page.getByRole("button", { name: "Save" }).click();
    }
  }
  compiled(Main, {
    className: "Main",
    members: [],
    tools: [
      {
        methodName: "save",
        toolName: "Main.save",
        description: "Save",
        parameters: [],
      },
    ],
    components: [],
  });
  class Widget {
    constructor(readonly page: Page) {}
    get root() {
      return this.page.frameLocator("iframe").locator("#widget");
    }
  }
  aymeModel({ root: (self: Widget) => self.root })(Widget);
  compiled(Widget, {
    className: "Widget",
    members: [
      {
        memberName: "root",
        kind: "locator",
        access: "getter",
        collection: false,
      },
    ],
    tools: [],
    components: [],
  });
  const caller = callerOf(await hostOn(page, [Main, Widget]));

  const { pageObjectTree, pageObjectCodeThrew } = await caller.listing();

  expect(pageObjectTree).toBe("Main");
  expect(pageObjectCodeThrew).toBe(
    [
      "ayme leaves out what it can't read on this Tab:",
      "- Widget: its root is inside a frame, which ayme does not read.",
    ].join("\n")
  );
  await expect(caller.run("Main.save", {})).resolves.toMatchObject({
    settled: true,
  });
});
