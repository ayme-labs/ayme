import type { Page } from "@playwright/test";
import { describe, expect, it } from "vitest";

import { observePageObjects } from "../../internal";
import { rooted } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
  lookAtPage,
} from "../../../testing/nodeHost.testSupport";

// The Page Object Root Marks a Node Host's page state shows: one for each
// declared root that matches exactly one element.

useChromium();

describe("registered Page Object roots", () => {
  it("emits only explicit roots with exactly one current-document match", async () => {
    const page = await pageShowing(`
      <div class="one">One</div>
      <div class="many"></div>
      <div class="many"></div>
    `);

    class ExamplePage {
      readonly zero;
      readonly one;
      readonly many;
      constructor(readonly page: Page) {
        this.zero = rooted(page.locator(".zero"), {});
        this.one = rooted(page.locator(".one"), {});
        this.many = rooted(page.locator(".many"), {});
      }
      get ignored() {
        return this.page.locator("body");
      }
    }
    compiled(ExamplePage, {
      className: "ExamplePage",
      tools: [],
      members: [
        { memberName: "ignored", kind: "locator", access: "field" },
        ...["zero", "one", "many"].map((memberName) => ({
          memberName,
          kind: "component" as const,
          access: "field" as const,
          componentClassName: "Root",
          collection: false,
        })),
      ],
      components: [
        {
          className: "Root",
          members: [{ memberName: "root", kind: "locator", access: "field" }],
          tools: [],
        },
      ],
    });
    const host = await hostOn(page, [ExamplePage]);
    await observePageObjects(host);

    // No Node front door lists the roots themselves; the Inspector's look
    // names the element of each.
    const roots = (await lookAtPage(host)).look.targets.filter(
      ({ path, ref }) => path.endsWith(".@root") && ref !== undefined
    );
    expect(roots.map(({ path }) => path)).toEqual(["ExamplePage.one.@root"]);
    expect(
      await page
        .locator(`ayme-ref=${roots[0]!.ref}`)
        .evaluate((element) => element.className)
    ).toBe("one");
  });
});
