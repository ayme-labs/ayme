import type { Locator, Page } from "@playwright/test";
import { afterEach, describe, expect, it, vi } from "vitest";

import { observePageObjects } from "../../internal";
import { ayme } from "../domain/decorators";
import { rootOf } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

// Root placement on a Node Host: a Page Object rooted at the fixture's
// element, observed on a real page, and what its listed tool says of the
// root. The fixtures label each element that may be in the way by its id.

useChromium();

/** A Page Object `className` rooted at `selector`, with one action, `${className}.act`. */
function rootedAt(className: string, selector: string) {
  class Model {
    readonly root: Locator;
    constructor(page: Page) {
      this.root = page.locator(selector);
    }
    act() {}
  }
  ayme({ root: rootOf })(Model);
  return compiled(Model, {
    className,
    members: [],
    tools: [
      {
        methodName: "act",
        toolName: `${className}.act`,
        description: "act",
        parameters: [],
      },
    ],
    components: [],
  });
}

const unreachable = /^a click would not reach it(?:; (.+) is in the way)?$/;

/**
 * What `host`'s last observation found of `className`'s root, in the browser
 * probe's terms: a root that is absent withdraws the tool; one a click would
 * not reach lists it unavailable, naming what is in the way. Any other reason
 * is returned as is, so an assertion shows it.
 */
function rootFound(host: NodeHost, className: string) {
  const tool = host.tools
    .list()
    .find(({ name }) => name === `${className}.act`);
  if (!tool) return { present: false, available: false };
  if (tool.available) return { present: true, available: true };
  const found = unreachable.exec(tool.reason ?? "");
  if (!found) return { present: true, available: false, reason: tool.reason };
  return found[1] === undefined
    ? { present: true, available: false }
    : { present: true, available: false, inTheWay: found[1] };
}

/**
 * A page showing `body` and a Node Host over it with a Page Object rooted at
 * each of `roots`' selectors, by class name; `observePomRoot` observes the
 * page again and reads what it found of one root.
 */
async function rootsOn(
  body: string,
  roots: Record<string, string> = { Root: "#root" }
) {
  const page = await pageShowing(body);
  const host = await hostOn(
    page,
    Object.entries(roots).map(([className, selector]) =>
      rootedAt(className, selector)
    )
  );
  const observePomRoot = async (className = "Root") => {
    await observePageObjects(host);
    return rootFound(host, className);
  };
  // Preserve the original availability matrix while testing presence separately.
  const probePomReachability = async (className = "Root") =>
    (await observePomRoot(className)).available;
  return { page, host, observePomRoot, probePomReachability };
}

describe("POM root reachability", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("recognizes visible informational and disabled roots without clicking", async () => {
    const { probePomReachability } = await rootsOn(
      '<section id="root">Information</section><button disabled>Disabled</button>',
      { Root: "#root", Button: "button" }
    );
    await expect(probePomReachability("Root")).resolves.toBe(true);
    await expect(probePomReachability("Button")).resolves.toBe(true);
  });

  it.each([
    "display:none",
    "visibility:hidden",
    "width:0;height:0;overflow:hidden",
  ])("rejects a root with %s", async (style) => {
    const { probePomReachability } = await rootsOn(
      `<div id="root" style="${style}">Hidden</div>`
    );
    await expect(probePomReachability()).resolves.toBe(false);
  });

  it("rejects missing and ambiguous roots", async () => {
    // The ambiguous root's diagnostic is logged in Node, where the host observes.
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { probePomReachability } = await rootsOn(
      '<div class="root">One</div><div class="root">Two</div>',
      { Missing: "#missing", Ambiguous: ".root" }
    );
    await expect(probePomReachability("Missing")).resolves.toBe(false);
    await expect(probePomReachability("Ambiguous")).resolves.toBe(false);
  });

  it.each(["translateX(-100%)", "translateX(4000px)"])(
    "rejects an off-canvas fixed root with %s even on a scrollable document",
    async (transform) => {
      const { page, probePomReachability } = await rootsOn(
        `<body style="width:8000px;height:8000px"><aside id="root" style="position:fixed;left:0;top:0;width:240px;height:200px;transform:${transform}">Sidebar</aside></body>`
      );
      expect(await page.locator("#root").isVisible()).toBe(true);
      await expect(probePomReachability()).resolves.toBe(false);
    }
  );
});
