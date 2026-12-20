// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { captureAriaSnapshot, pageObjectRoots } = vi.hoisted(() => ({
  captureAriaSnapshot: vi.fn(),
  pageObjectRoots: vi.fn(),
}));

import type { Page } from "@playwright/test";
import {
  AriaRefSchema,
  renderCompactStructuralNodeForest,
  type ProjectedStructuralNode,
} from "@ayme-dev/core/structural-observation";
import { standInPageStateHost } from "../../../testing/in-page/inPageStandIn.testSupport";
import { configurePageStateIgnoreOf, pageStateOf } from "./pageStates";

const ref = AriaRefSchema.parse;

// The page each test reads: a key of its own, whose host captures the
// current Document through the stand-in module.
let page: Page;
const host = standInPageStateHost(captureAriaSnapshot, async () => ({
  roots: await pageObjectRoots(),
  absentElements: [],
}));
/** The page state of the current Document, as a look reads it. */
const lookAtPage = () => pageStateOf(page, host).look();
const configurePageStateIgnore = (
  ignore: Parameters<typeof configurePageStateIgnoreOf>[1]
) => configurePageStateIgnoreOf(page, ignore);
const pageStateText = async () => (await lookAtPage()).text;

describe("the page state", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "document",
      document.implementation.createHTMLDocument("Page state test")
    );
    page = {} as Page;
    document.body.innerHTML = `
      <button id="captured">Captured omitted</button>
      <div id="synthetic" aria-label="Synthetic root"></div>
      <button id="hidden" hidden>Hidden root</button>
    `;
    vi.clearAllMocks();
  });

  afterEach(() => {
    configurePageStateIgnore(undefined);
    vi.unstubAllGlobals();
  });

  it("decorates a retained real POM root and omits unrepresented leaf and foreign roots", async () => {
    const captured = document.querySelector("#captured");
    const hidden = document.querySelector("#hidden");
    if (!captured || !hidden) throw new Error("Missing test roots.");
    const foreignDocument = document.implementation.createHTMLDocument("frame");
    const foreign = foreignDocument.body.appendChild(
      foreignDocument.createElement("button")
    );

    captureAriaSnapshot.mockReturnValue({
      distilledText: `
- generic [ref=e1]:
  - button "Captured omitted" [ref=e2]
`.trim(),
      fullText: `
- generic [ref=e1]:
  - button "Captured omitted" [ref=e2]
`.trim(),
      refsByElement: new Map([
        [document.body, "e1"],
        [captured, "e2"],
        [hidden, "e3"],
        [foreign, "e4"],
      ]),
    });
    pageObjectRoots.mockResolvedValue([
      { mark: "Captured", element: captured },
      { mark: "Hidden", element: hidden },
      { mark: "Foreign", element: foreign },
    ]);

    await expect(pageStateText()).resolves.toMatchInlineSnapshot(`
      "- e1:
        - e2 Captured "Captured omitted""
    `);
  });

  it.each([
    ["ListPage.items[0]", '"ListPage.items[0]"'],
    ["Shell.panel", "Shell.panel"],
  ])(
    "does not accept the path %s as an inline class mark",
    async (mark, rendered) => {
      const captured = document.querySelector("#captured")!;
      captureAriaSnapshot.mockReturnValue({
        distilledText: '- button "Captured omitted" [ref=e2]',
        fullText: '- button "Captured omitted" [ref=e2]',
        refsByElement: new Map([[captured, "e2"]]),
      });
      pageObjectRoots.mockResolvedValue([{ mark, element: captured }]);
      expect(await pageStateText()).toBe(
        `- e2 button "Captured omitted":\n  - /pom: ${rendered}`
      );
    }
  );

  it("reparents an omitted POM root without duplicating a distilled descendant", async () => {
    document.body.innerHTML = `
      <div id="pom-root">
        <button id="child">Nested child</button>
      </div>
    `;
    const pomRoot = document.querySelector("#pom-root");
    const child = document.querySelector("#child");
    if (!pomRoot || !child) throw new Error("Missing test roots.");

    captureAriaSnapshot.mockReturnValue({
      distilledText: `
- generic [ref=e1]:
  - button "Nested child" [ref=e3]
`.trim(),
      fullText: `
- generic [ref=e1]:
  - generic [ref=e2]:
    - button "Nested child" [ref=e3]
`.trim(),
      refsByElement: new Map([
        [document.body, "e1"],
        [pomRoot, "e2"],
        [child, "e3"],
      ]),
    });
    pageObjectRoots.mockResolvedValue([{ mark: "Item", element: pomRoot }]);

    await expect(pageStateText()).resolves.toMatchInlineSnapshot(`
      "- e1:
        - e2 Item:
          - e3 button "Nested child""
    `);
  });

  it("restores an omitted POM root at its distilled descendant's position", async () => {
    document.body.innerHTML = `
      <button id="preceding">Preceding</button>
      <div id="pom-root"><button id="child">Nested child</button></div>
      <button id="following">Following</button>
    `;
    const preceding = document.querySelector("#preceding");
    const pomRoot = document.querySelector("#pom-root");
    const child = document.querySelector("#child");
    const following = document.querySelector("#following");
    if (!preceding || !pomRoot || !child || !following)
      throw new Error("Missing test roots.");

    captureAriaSnapshot.mockReturnValue({
      distilledText: `
- generic [ref=e1]:
  - button "Preceding" [ref=e2]
  - button "Nested child" [ref=e4]
  - button "Following" [ref=e5]
`.trim(),
      fullText: `
- generic [ref=e1]:
  - button "Preceding" [ref=e2]
  - generic [ref=e3]:
    - button "Nested child" [ref=e4]
  - button "Following" [ref=e5]
`.trim(),
      refsByElement: new Map([
        [document.body, "e1"],
        [preceding, "e2"],
        [pomRoot, "e3"],
        [child, "e4"],
        [following, "e5"],
      ]),
    });
    pageObjectRoots.mockResolvedValue([{ mark: "Item", element: pomRoot }]);

    await expect(pageStateText()).resolves.toMatchInlineSnapshot(`
      "- e1:
        - e2 button "Preceding"
        - e3 Item:
          - e4 button "Nested child"
        - e5 button "Following""
    `);
  });

  it("mints a synthetic ref for an anchored omitted root with a retained descendant", async () => {
    document.body.innerHTML = `
      <div id="pom-root" role="region" aria-label="Synthetic root">
        Synthetic visible <span aria-hidden="true">Hidden text</span>
        <button id="child">Nested child</button>
      </div>
    `;
    const pomRoot = document.querySelector("#pom-root");
    const child = document.querySelector("#child");
    if (!pomRoot || !child) throw new Error("Missing test roots.");

    captureAriaSnapshot.mockReturnValue({
      distilledText: `
- generic [ref=e1]:
  - button "Nested child" [ref=e3]
`.trim(),
      fullText: `
- generic [ref=e1]:
  - generic:
    - button "Nested child" [ref=e3]
`.trim(),
      refsByElement: new Map([
        [document.body, "e1"],
        [child, "e3"],
      ]),
    });
    pageObjectRoots.mockResolvedValue([
      { mark: "Synthetic", element: pomRoot },
    ]);

    await expect(pageStateText()).resolves.toMatchInlineSnapshot(`
      "- e1:
        - s_1 Synthetic:
          - e3 button "Nested child""
    `);
  });

  it("coalesces two marks on the same omitted element into one synthetic ref", async () => {
    document.body.innerHTML = `
      <div id="pom-root" aria-label="Shared root">
        <button id="child">Child</button>
      </div>
    `;
    const pomRoot = document.querySelector("#pom-root");
    const child = document.querySelector("#child");
    if (!pomRoot || !child) throw new Error("Missing test roots.");

    captureAriaSnapshot.mockReturnValue({
      distilledText: `
- generic [ref=e1]:
  - button "Child" [ref=e2]
`.trim(),
      fullText: `
- generic [ref=e1]:
  - generic:
    - button "Child" [ref=e2]
`.trim(),
      refsByElement: new Map([
        [document.body, "e1"],
        [child, "e2"],
      ]),
    });
    pageObjectRoots.mockResolvedValue([
      { mark: "PageA", element: pomRoot },
      { mark: "PageB", element: pomRoot },
    ]);

    await expect(pageStateText()).resolves.toMatchInlineSnapshot(`
      "- e1:
        - s_1:
          - /pom: ["PageA","PageB"]
          - e2 button "Child""
    `);
  });

  it.each([
    ["first-first", ["First", "Second"]],
    ["second-first", ["Second", "First"]],
  ])(
    "keeps sibling synthetic roots in full-tree order when registered %s",
    async (_registrationOrder, marks) => {
      document.body.innerHTML = `
        <div id="first"><button id="first-child">First</button></div>
        <div id="second"><button id="second-child">Second</button></div>
      `;
      const first = document.querySelector("#first");
      const second = document.querySelector("#second");
      const firstChild = document.querySelector("#first-child");
      const secondChild = document.querySelector("#second-child");
      if (!first || !second || !firstChild || !secondChild)
        throw new Error("Missing test roots.");

      captureAriaSnapshot.mockReturnValue({
        distilledText: `
- generic [ref=e1]:
  - button "First" [ref=e2]
  - button "Second" [ref=e3]
`.trim(),
        fullText: `
- generic [ref=e1]:
  - generic:
    - button "First" [ref=e2]
  - generic:
    - button "Second" [ref=e3]
`.trim(),
        refsByElement: new Map([
          [document.body, "e1"],
          [firstChild, "e2"],
          [secondChild, "e3"],
        ]),
      });
      const roots = new Map([
        ["First", first],
        ["Second", second],
      ]);
      pageObjectRoots.mockResolvedValue(
        marks.map((mark) => ({ mark, element: roots.get(mark)! }))
      );

      const output = await pageStateText();

      if (_registrationOrder === "first-first") {
        expect(output).toMatchInlineSnapshot(`
          "- e1:
            - s_1 First:
              - e2 button "First"
            - s_2 Second:
              - e3 button "Second""
        `);
      } else {
        expect(output).toMatchInlineSnapshot(`
          "- e1:
            - s_2 First:
              - e2 button "First"
            - s_1 Second:
              - e3 button "Second""
        `);
      }
    }
  );

  it("deduplicates identical marks on one omitted element", async () => {
    document.body.innerHTML = `
      <div id="pom-root"><button id="child">Child</button></div>
    `;
    const pomRoot = document.querySelector("#pom-root");
    const child = document.querySelector("#child");
    if (!pomRoot || !child) throw new Error("Missing test roots.");

    captureAriaSnapshot.mockReturnValue({
      distilledText: `
- generic [ref=e1]:
  - button "Child" [ref=e2]
`.trim(),
      fullText: `
- generic [ref=e1]:
  - generic:
    - button "Child" [ref=e2]
`.trim(),
      refsByElement: new Map([
        [document.body, "e1"],
        [child, "e2"],
      ]),
    });
    pageObjectRoots.mockResolvedValue([
      { mark: "Page", element: pomRoot },
      { mark: "Page", element: pomRoot },
    ]);

    await expect(pageStateText()).resolves.toMatchInlineSnapshot(`
      "- e1:
        - s_1 Page:
          - e2 button "Child""
    `);
  });

  it("nests outer and inner ref-less roots even when registered inner-first with an unrelated root between them", async () => {
    // The unrelated root is nested under two extra non-POM wrapper divs so
    // its absolute DOM depth exceeds the inner POM root's depth, proving
    // that the sort uses POM containment depth rather than DOM ancestry.
    document.body.innerHTML = `
      <div id="outer" aria-label="Outer">
        <div id="inner" aria-label="Inner">
          <button id="child">Leaf</button>
        </div>
      </div>
      <div><div><div id="unrelated" aria-label="Unrelated">
        <button id="other">Other</button>
      </div></div></div>
    `;
    const outer = document.querySelector("#outer");
    const inner = document.querySelector("#inner");
    const child = document.querySelector("#child");
    const unrelated = document.querySelector("#unrelated");
    const other = document.querySelector("#other");
    if (!outer || !inner || !child || !unrelated || !other)
      throw new Error("Missing test roots.");

    captureAriaSnapshot.mockReturnValue({
      distilledText: `
- generic [ref=e1]:
  - button "Leaf" [ref=e2]
  - button "Other" [ref=e3]
`.trim(),
      fullText: `
- generic [ref=e1]:
  - generic:
    - generic:
      - button "Leaf" [ref=e2]
  - generic:
    - generic:
      - generic:
        - button "Other" [ref=e3]
`.trim(),
      refsByElement: new Map([
        [document.body, "e1"],
        [child, "e2"],
        [other, "e3"],
      ]),
    });
    // Registrations arrive inner-first with unrelated between inner and outer.
    pageObjectRoots.mockResolvedValue([
      { mark: "Inner", element: inner },
      { mark: "Unrelated", element: unrelated },
      { mark: "Outer", element: outer },
    ]);

    // Unrelated (POM depth 0, reg idx 1) is processed before outer
    // (POM depth 0, reg idx 2), while outer still precedes inner (POM depth 1).
    await expect(pageStateText()).resolves.toMatchInlineSnapshot(`
      "- e1:
        - s_2 Outer:
          - s_3 Inner:
            - e2 button "Leaf"
        - s_1 Unrelated:
          - e3 button "Other""
    `);
  });

  it("resolves root candidates before capture and correlates only those candidates", async () => {
    document.body.innerHTML = '<button id="pre-capture">Pre-capture</button>';
    const preCaptureRoot = document.querySelector("#pre-capture");
    if (!preCaptureRoot) throw new Error("Missing pre-capture root.");
    let rootsResolved = false;

    pageObjectRoots.mockImplementation(async () => {
      await Promise.resolve();
      rootsResolved = true;
      document.body.insertAdjacentHTML(
        "beforeend",
        '<button id="post-capture">Post-capture</button>'
      );
      return [{ mark: "PreCapture", element: preCaptureRoot }];
    });
    captureAriaSnapshot.mockImplementation(() => {
      expect(rootsResolved).toBe(true);
      const postCaptureRoot = document.querySelector("#post-capture");
      if (!postCaptureRoot) throw new Error("Missing post-capture root.");
      return {
        distilledText: `
- generic [ref=e1]:
  - button "Pre-capture" [ref=e2]
  - button "Post-capture" [ref=e3]
`.trim(),
        fullText: `
- generic [ref=e1]:
  - button "Pre-capture" [ref=e2]
  - button "Post-capture" [ref=e3]
`.trim(),
        refsByElement: new Map([
          [document.body, "e1"],
          [preCaptureRoot, "e2"],
          [postCaptureRoot, "e3"],
        ]),
      };
    });

    await expect(pageStateText()).resolves.toMatchInlineSnapshot(`
      "- e1:
        - e2 PreCapture "Pre-capture"
        - e3 button "Post-capture""
    `);
  });

  it("drops ignored elements even when they contain a present Page Object Root", async () => {
    document.body.innerHTML = `
      <div id="assistant">
        <div id="panel"><button id="panel-action">Panel action</button></div>
      </div>
      <button id="main">Main action</button>
    `;
    const assistant = document.querySelector("#assistant");
    const panel = document.querySelector("#panel");
    const panelAction = document.querySelector("#panel-action");
    const main = document.querySelector("#main");
    if (!assistant || !panel || !panelAction || !main)
      throw new Error("Missing test roots.");

    configurePageStateIgnore({ selector: "#assistant" });
    captureAriaSnapshot.mockReturnValue({
      distilledText: `
- generic [ref=e1]:
  - button "Panel action" [ref=e2]
  - button "Main action" [ref=e3]
`.trim(),
      fullText: `
- generic [ref=e1]:
  - generic [ref=e4]:
    - generic [ref=e5]:
      - button "Panel action" [ref=e2]
  - button "Main action" [ref=e3]
`.trim(),
      refsByElement: new Map([
        [document.body, "e1"],
        [assistant, "e4"],
        [panel, "e5"],
        [panelAction, "e2"],
        [main, "e3"],
      ]),
    });
    pageObjectRoots.mockResolvedValue([{ mark: "Panel", element: panel }]);

    await expect(pageStateText()).resolves.toMatchInlineSnapshot(`
      "- e1:
        - e3 button "Main action""
    `);
  });

  it("excludes a subtree that carries the exclude mark through the built-in ignore", async () => {
    document.body.innerHTML = `
      <main><h1 id="app">Consumer application</h1></main>
      <div data-ayme-exclude><span id="inspector">POM inspector controls</span></div>
    `;
    const app = document.querySelector("#app");
    const host = document.querySelector("[data-ayme-exclude]");
    const inspector = document.querySelector("#inspector");
    if (!app || !host || !inspector) throw new Error("Missing test roots.");

    captureAriaSnapshot.mockReturnValue({
      distilledText: `
- generic [ref=e1]:
  - heading "Consumer application" [ref=e2]
  - generic "POM inspector controls" [ref=e3]
`.trim(),
      fullText: `
- generic [ref=e1]:
  - main [ref=e4]:
    - heading "Consumer application" [ref=e2]
  - generic [ref=e5]:
    - generic "POM inspector controls" [ref=e3]
`.trim(),
      refsByElement: new Map([
        [document.body, "e1"],
        [app, "e2"],
        [host, "e5"],
        [inspector, "e3"],
      ]),
    });
    pageObjectRoots.mockResolvedValue([]);

    await expect(pageStateText()).resolves.toMatchInlineSnapshot(`
      "- e1:
        - e2 heading "Consumer application""
    `);
    expect(captureAriaSnapshot).toHaveBeenCalledWith(document.body);
  });

  it("keeps concurrent capture results scoped to their own capture", async () => {
    const captured = document.querySelector("#captured");
    if (!captured) throw new Error("Missing test root.");

    captureAriaSnapshot
      .mockReturnValueOnce({
        distilledText:
          '- generic [ref=e1]:\n  - button "First capture" [ref=e2]',
        fullText: '- generic [ref=e1]:\n  - button "First capture" [ref=e2]',
        refsByElement: new Map([
          [document.body, "e1"],
          [captured, "e2"],
        ]),
      })
      .mockReturnValueOnce({
        distilledText:
          '- generic [ref=e3]:\n  - button "Second capture" [ref=e4]',
        fullText: '- generic [ref=e3]:\n  - button "Second capture" [ref=e4]',
        refsByElement: new Map([
          [document.body, "e3"],
          [captured, "e4"],
        ]),
      });
    pageObjectRoots.mockResolvedValue([]);

    const [first, second] = await Promise.all([lookAtPage(), lookAtPage()]);

    expect(first.tree.getNode(ref("e2"))?.name).toBe("First capture");
    expect(second.tree.getNode(ref("e4"))?.name).toBe("Second capture");
  });
});

describe("the look's projected forest", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "document",
      document.implementation.createHTMLDocument("Projected forest test")
    );
    page = {} as Page;
    document.body.innerHTML = `
      <main id="list">
        <h1>Groceries</h1>
        <input id="done" type="checkbox" aria-label="Done" checked />
        <ul><li id="milk">Milk</li></ul>
      </main>
    `;
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function look() {
    const element = (id: string) => document.getElementById(id)!;
    captureAriaSnapshot.mockReturnValue({
      distilledText: `
- generic [ref=e1]:
  - main [ref=e2]:
    - heading "Groceries" [level=1] [ref=e3]
    - checkbox "Done" [checked] [ref=e4]
    - list [ref=e5]:
      - listitem [ref=e6]: Milk
`.trim(),
      fullText: `
- generic [ref=e1]:
  - main [ref=e2]:
    - heading "Groceries" [level=1] [ref=e3]
    - checkbox "Done" [checked] [ref=e4]
    - list [ref=e5]:
      - listitem [ref=e6]: Milk
`.trim(),
      refsByElement: new Map([
        [document.body, "e1"],
        [element("list"), "e2"],
        [document.querySelector("h1")!, "e3"],
        [element("done"), "e4"],
        [document.querySelector("ul")!, "e5"],
        [element("milk"), "e6"],
      ]),
    });
    // A lowercase mark is inline; two marks on one element are a property.
    pageObjectRoots.mockResolvedValue([
      { mark: "listpage", element: element("list") },
      { mark: "Done", element: element("done") },
      { mark: "Toggle", element: element("done") },
    ]);
    return lookAtPage();
  }

  function* walk(
    nodes: readonly (ProjectedStructuralNode | string)[]
  ): Generator<ProjectedStructuralNode> {
    for (const node of nodes)
      if (typeof node !== "string") {
        yield node;
        yield* walk(node.children);
      }
  }

  it("is the forest the text is rendered from", async () => {
    const { text, projected } = await look();

    expect(renderCompactStructuralNodeForest(projected)).toBe(text);
    expect(text).toMatchInlineSnapshot(`
      "- e1:
        - e2 listpage:
          - e3 heading "Groceries" [level=1]
          - e4 checkbox "Done" [checked]:
            - /pom: ["Done","Toggle"]
          - e5 list:
            - e6 listitem: Milk"
    `);
    expect([...walk(projected.roots)].map(({ ref }) => ref)).toEqual([
      "e1",
      "e2",
      "e3",
      "e4",
      "e5",
      "e6",
    ]);
  });

  it("carries a lowercase Page Object Root Mark as a mark, not a role", async () => {
    const { projected } = await look();
    const main = [...walk(projected.roots)].find(({ ref }) => ref === "e2");

    expect(main).toMatchObject({
      prefixes: ["e2", "listpage"],
      role: "generic",
      name: "",
    });
  });
});
