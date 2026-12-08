import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";

import type { InspectorPageObject } from "@ayme-dev/ayme/inspector";

import { forest, node } from "../../testing/structure/projected";
import { startedAyme } from "../../testing/tools/startedAyme";
import { renderInspector } from "./renderInspector";
import { Inspector } from "../../testing";

// Component tests: two collections over the same list items, and a locator
// over them too. Each member's items are there to find, whichever the
// registry lists first. The runtime is replaced by fixture targets and a
// look at the host page, so the evidence covers the panel and its runtime wiring.
const collectionOfItems = (memberName: string) =>
  ({
    memberName,
    kind: "component",
    access: "field",
    componentClassName: "ListItem",
    collection: true,
  }) as const;
const listPage: InspectorPageObject = {
  id: "ListPage",
  manifest: {
    className: "ListPage",
    members: [
      { memberName: "rows", kind: "locator", access: "field" },
      collectionOfItems("items"),
      collectionOfItems("entries"),
    ],
    components: [
      {
        className: "ListItem",
        members: [{ memberName: "root", kind: "locator", access: "field" }],
        tools: [],
      },
    ],
    tools: [],
  },
  memberObservations: [
    { memberName: "rows", kind: "locator", count: 2 },
    ...["items", "entries"].flatMap((collection) => [
      {
        memberName: collection,
        kind: "component-collection" as const,
        count: 2,
      },
      ...[0, 1].map((index) => ({
        memberName: `${collection}[${index}].root`,
        kind: "component-root" as const,
        count: 1,
      })),
    ]),
  ],
  presentPaths: ["", "items[0]", "items[1]", "entries[0]", "entries[1]"],
  rootMemberPaths: [],
  tools: [],
};

const page = createPage();
const inspector = new Inspector(
  page,
  page.locator("[data-ayme-inspector-root]")
);
const unmounts: (() => void)[] = [];

beforeEach(() => {
  const host = document.createElement("ul");
  host.innerHTML = `<li data-ref="e2">Milk</li><li data-ref="e3">Eggs</li>`;
  document.body.append(host);
  unmounts.push(() => host.remove());
  const [milk, eggs] = host.querySelectorAll("li");

  startedAyme.setRegistry({ pageObjects: [listPage] });
  // Two collections hold the same items; search finds the later one's too.
  startedAyme.setPage({
    projected: forest(
      node(
        { ref: "e1", role: "list", name: "Items" },
        node({ ref: "e2", role: "listitem" }, "Milk"),
        node({ ref: "e3", role: "listitem" }, "Eggs")
      )
    ),
    elementsByRef: new Map<string, Element>([
      ["e1", host],
      ["e2", milk!],
      ["e3", eggs!],
    ]),
    targets: [
      { path: "ListPage.rows", element: milk!, locator: "locator('li')" },
      { path: "ListPage.rows", element: eggs!, locator: "locator('li')" },
      {
        path: "ListPage.items[0].@root",
        element: milk!,
        locator: "locator('li').first()",
      },
      {
        path: "ListPage.items[1].@root",
        element: eggs!,
        locator: "locator('li').nth(1)",
      },
      {
        path: "ListPage.entries[0].@root",
        element: milk!,
        locator: "locator('.entry').first()",
      },
      {
        path: "ListPage.entries[1].@root",
        element: eggs!,
        locator: "locator('.entry').nth(1)",
      },
    ],
  });

  const inspectorHost = document.createElement("div");
  document.body.append(inspectorHost);
  const unmount = renderInspector(inspectorHost.attachShadow({ mode: "open" }));
  unmounts.push(() => {
    unmount();
    inspectorHost.remove();
  });
});

afterEach(() => {
  for (const unmount of unmounts.splice(0).reverse()) unmount();
  vi.clearAllMocks();
  startedAyme.reset();
  localStorage.clear();
  sessionStorage.clear();
});

/** The refs among the search results; the Model lens finds the objects. */
const refsFound = async () =>
  (await inspector.navigator.searchResults.allTextContents()).flatMap(
    (text) => /^Ref(e\d+)/.exec(text)?.[1] ?? []
  );

it.each(["ListPage.items[1]", "ListPage.entries[1]"])(
  "finds the item %s on the page",
  async (item) => {
    // Search finds refs while the Page lens shows the page's structure.
    await inspector.navigator.showStructure();
    await inspector.navigator.search(item);

    await expect.poll(refsFound).toEqual(["e3"]);
  }
);

it("finds every item a locator over the same items holds", async () => {
  await inspector.navigator.showStructure();
  await inspector.navigator.search("ListPage.rows");

  await expect.poll(refsFound).toEqual(["e2", "e3"]);
});
