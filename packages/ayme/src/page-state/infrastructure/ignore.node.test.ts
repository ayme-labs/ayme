import { renderCompactStructuralNodeForest } from "@ayme-dev/core/structural-observation";
import { selectors, type Locator, type Page } from "@playwright/test";
import { describe, expect, it } from "vitest";

import {
  createNodeHost,
  inPage,
  inspectorPortOf,
  observePageObjects,
} from "../../internal";
import type { InspectorLook } from "../../inspector";
import { ayme as model } from "../../page-objects/domain";
import {
  ToolInputError,
  type ElementFilter,
  type PomManifest,
  type ToolManifest,
} from "../../shared";
import { rootOf } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

// The `ignore` filter of a Node Host, in the page state its Inspector looks
// at and in its Page Object Tools.

useChromium();

const action = (methodName: string, toolName = methodName): ToolManifest => ({
  methodName: methodName.split(".").at(-1)!,
  toolName,
  description: methodName,
  parameters: [],
});

/** The page state a look at the host's page reads, as compact text. */
async function lookAt(ayme: NodeHost): Promise<string> {
  const look = (await inspectorPortOf(ayme).request(
    "look",
    undefined
  )) as InspectorLook;
  return renderCompactStructuralNodeForest(look.projected);
}

/** A Page Object rooted at `#panel` with one action, `Panel.act`. */
function panelModel() {
  class Panel {
    readonly root: Locator;
    constructor(page: Page) {
      this.root = page.locator("#panel");
    }
    act() {}
  }
  model({ root: rootOf })(Panel);
  const manifest: PomManifest = {
    className: "Panel",
    members: [{ memberName: "root", kind: "locator", access: "field" }],
    tools: [action("act", "Panel.act")],
    components: [],
  };
  return compiled(Panel, manifest);
}

const byAssistant: ElementFilter = (session) => session.locator("#assistant");

describe("the ignore filter in page state capture", () => {
  it("drops ignored subtrees from the page state", async () => {
    const page = await pageShowing(`
      <main>
        <button id="save">Save changes</button>
        <aside id="assistant"><button id="help">Get help</button></aside>
      </main>
    `);
    const ayme = await hostOn(page, [], { ignore: byAssistant });

    const text = await lookAt(ayme);
    expect(text).toContain("Save changes");
    expect(text).not.toContain("Get help");
    expect(structuralRefFor(text, "Get help")).toBeUndefined();

    const saveRef = structuralRefFor(text, "Save changes");
    if (!saveRef) throw new Error("Expected a ref for Save changes.");
    expect(await page.locator(`ayme-ref=${saveRef}`).getAttribute("id")).toBe(
      "save"
    );
  });

  it("drops a nested present Page Object Root inside an ignored element", async () => {
    const page = await pageShowing(`
      <div id="assistant">
        <section id="panel"><button>Panel action</button></section>
      </div>
      <button id="main">Main action</button>
    `);
    const ayme = await hostOn(page, [panelModel()], { ignore: byAssistant });

    await observePageObjects(ayme);
    const text = await lookAt(ayme);
    expect(text).toContain("Main action");
    expect(text).not.toMatch(/Panel(?:\.|:)/);
    expect(text).not.toContain("Panel action");
  });

  it("does not hide ignored content from tool publication", async () => {
    const page = await pageShowing(`
      <div id="assistant">
        <section id="panel"><button>Panel action</button></section>
      </div>
    `);
    const ayme = await hostOn(page, [panelModel()], { ignore: byAssistant });

    await observePageObjects(ayme);
    expect(
      ayme.tools
        .list()
        .filter(({ group, available }) => group === "pageObject" && available)
        .map(({ name }) => name)
    ).toEqual(["Panel.act"]);
    const text = await lookAt(ayme);
    expect(text).not.toMatch(/Panel(?:\.|:)/);
    expect(text).not.toContain("Panel action");
  });

  it("leaves none of its Locator's matches in the document's module once the session stops", async () => {
    const page = await pageShowing(`
      <main><button>Save changes</button></main>
      <aside id="assistant"><button>Get help</button></aside>
    `);
    const ayme = createNodeHost({ page, ignore: byAssistant }, selectors);
    const stop = await ayme.start();
    expect(await lookAt(ayme)).not.toContain("Get help");

    stop();

    // The key the session handed the module the Locator's matches under.
    const capture = () =>
      inPage(page).capture({
        elements: { ignores: [{ matches: "ignore" }] },
      });
    await expect.poll(async () => (await capture()).excludedRefs).toEqual([]);
  });

  it("calls the function once, on start, with the session's Page", async () => {
    const page = await pageShowing("");
    const pages: unknown[] = [];

    await hostOn(page, [], {
      ignore: (session) => {
        pages.push(session);
        return session.locator("#assistant");
      },
    });

    expect(pages).toEqual([page]);
  });

  it("refuses to start when the function throws or returns no Locator, naming `ignore`", async () => {
    const page = await pageShowing(
      '<main>App</main><aside id="assistant">Help</aside>'
    );
    const refusal = (ignore: ElementFilter) =>
      createNodeHost({ page, pageObjects: [], ignore }, selectors)
        .start()
        .then(
          () => undefined,
          (error: unknown) => error
        );

    const threw = await refusal(() => {
      throw new Error("the panel is not mounted");
    });
    const gaveNone = await refusal((() => "#assistant") as never);

    expect(threw).toBeInstanceOf(ToolInputError);
    expect(threw).toHaveProperty(
      "message",
      "The `ignore` function threw when the session started: the panel is not mounted"
    );
    expect(gaveNone).toBeInstanceOf(ToolInputError);
    expect(gaveNone).toHaveProperty(
      "message",
      expect.stringContaining("The `ignore` function did not return a Locator.")
    );
    // Neither left an owner behind: a Node Host that registers starts.
    await expect(
      hostOn(page, [], { ignore: "#assistant" })
    ).resolves.toBeDefined();
  });

  it("excludes a marked subtree without mutating capture styles", async () => {
    const page = await pageShowing(`
      <main><h1>Consumer application</h1></main>
      <div data-ayme-exclude style="display: block"><span>POM inspector controls</span></div>
    `);
    const ayme = await hostOn(page, []);

    const text = await lookAt(ayme);
    expect(text).toContain("Consumer application");
    expect(text).not.toContain("POM inspector controls");
    expect(
      await page
        .locator("[data-ayme-exclude]")
        .evaluate((host: HTMLElement) => host.style.getPropertyValue("display"))
    ).toBe("block");
  });
});

function structuralRefFor(
  text: string,
  accessibleName: string,
  role = "button"
) {
  const escapedName = accessibleName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.match(
    new RegExp(`(?:^|\\s)(e\\d+) ${role} "${escapedName}"`)
  )?.[1];
}

describe("registering a selector filter on a Node Host", () => {
  it("keeps a selector as data, checked through the page's module, and leaves out what it matches", async () => {
    const page = await pageShowing(
      '<main><button>Save</button></main><aside id="panel"><button>Get help</button></aside>'
    );
    const ayme = await hostOn(page, [], { ignore: "#panel" });

    const text = await lookAt(ayme);

    expect(text).toContain("Save");
    expect(text).not.toContain("Get help");
  });
});
