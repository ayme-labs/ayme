import { selectors, type Locator, type Page } from "@playwright/test";
import { describe, expect, it } from "vitest";

import { createNodeHost, observePageObjects } from "../../internal";
import { ayme as model } from "../../page-objects/domain";
import {
  ToolInputError,
  type ElementFilter,
  type PomManifest,
} from "../../shared";
import { rootOf } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
  lookAtPage,
  action,
  pageObjectTree,
} from "../../../testing/nodeHost.testSupport";

// The `ignore` filter of a Node Host, in what its Inspector looks at and in
// its Page Object Tools.

useChromium();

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

/** A page's Page Object with one declared element, its `main`. */
function shellModel() {
  class Shell {
    readonly main: Locator;
    constructor(page: Page) {
      this.main = page.locator("main");
    }
  }
  return compiled(Shell, {
    className: "Shell",
    members: [{ memberName: "main", kind: "locator", access: "field" }],
    tools: [],
    components: [],
  });
}

const byAssistant: ElementFilter = (session) => session.locator("#assistant");

describe("the ignore filter", () => {
  it("drops a present Page Object Root inside an ignored element, and a selector ignores what a Locator does", async () => {
    const shown = async (options: { ignore?: ElementFilter }) => {
      const page = await pageShowing(
        '<div id="assistant"><section id="panel"><button>Panel action</button></section></div>'
      );
      const ayme = await hostOn(page, [panelModel()], options);
      await observePageObjects(ayme);
      return (await lookAtPage(ayme)).text;
    };

    expect(await shown({})).toMatch(/Panel: Panel action/);
    expect(await shown({ ignore: byAssistant })).toBe("");
    expect(await shown({ ignore: "#assistant" })).toBe("");
  });

  it.each([
    ["a Locator", byAssistant, ""],
    ["a Locator", byAssistant, "pointer-events: none"],
    // Valid CSS that Playwright's own selector parser refuses.
    ["a selector", "*|*#assistant", ""],
  ])(
    "leaves an element that %s ignores out of a declared one around it (%#)",
    async (_filter, ignore, style) => {
      const page = await pageShowing(
        `<main><p>App</p><div id="assistant" style="${style}"><b>Help</b><button>Ask</button></div></main>`
      );
      const ayme = await hostOn(page, [shellModel()], { ignore });
      await observePageObjects(ayme);

      expect(await pageObjectTree(ayme)).toBe(
        "Shell\n  main: main:\n    - paragraph: App"
      );
    }
  );

  it.each<[string, ElementFilter | undefined]>([
    ["a selector", ".ad"],
    ["a Locator", (session: Page) => session.locator(".ad")],
    ["`data-ayme-exclude`", undefined],
  ])("leaves out what %s matches in a shadow root", async (_filter, ignore) => {
    const page = await pageShowing("<main>App<div></div></main>");
    await page.evaluate(
      (mark) => {
        document
          .querySelector("div")!
          .attachShadow({ mode: "open" }).innerHTML =
          `<p>Card</p><p ${mark}>Ad</p>`;
      },
      ignore ? "class=ad" : "data-ayme-exclude"
    );
    const ayme = await hostOn(page, [shellModel()], { ignore });
    await observePageObjects(ayme);

    expect(await pageObjectTree(ayme)).toBe(
      "Shell\n  main: main:\n    - text: App\n    - paragraph: Card"
    );
  });

  it("does not hide ignored content from the tool list", async () => {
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
});
