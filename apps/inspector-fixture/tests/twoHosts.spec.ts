import {
  expect,
  selectors,
  test,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  ayme,
  createAyme,
  registerAymeRef,
  registerCompiledPom,
  type PlaywrightAyme,
} from "@ayme-dev/ayme/playwright";

import type { InspectorLook } from "@ayme-dev/ayme/inspector";
import { inspectorPortOf } from "@ayme-dev/ayme/internal";

import { AppView } from "./appView";

// E2E, tracer bullet 5 of the Node host work (#1169): on the dogfood page the
// page's own runtime runs tools for the app, as `ayme.tools.run` does, while
// a Node host attaches to the same page through
// `@ayme-dev/ayme/playwright`. Both mint refs for the page's elements, which
// their Inspectors highlight through, and they must do so from one ref world:
// over a hundred additions, with each side looking at the page right after
// the other acted, no look shows a ref twice, both sides give each item the
// same ref, and a click through a ref lands on its element.

const ADDITIONS_PER_SIDE = 52;
// Items on the list before it is cleared, so every item is in view to click.
const BATCH = 5;
const CLICK_EVERY = 4;

/** An item on the list, as a Node host's Page Object (its browser twin is compiled by the plugin). */
class ListItem {
  constructor(readonly root: Locator) {}
}
ayme({ root: (self: ListItem) => self.root })(ListItem);

/**
 * The fixture's list page, as a Node host's Page Object: the browser's twin
 * is compiled by the plugin, so this one is registered with the same manifest.
 */
class ListPage {
  constructor(private readonly page: Page) {}
  get newItemInput() {
    return this.page.getByRole("textbox", { name: "New item" });
  }
  get addItemButton() {
    return this.page.getByRole("button", { name: "Add item" });
  }
  get items() {
    return this.page.getByRole("list", { name: "Items" }).getByRole("listitem");
  }
  async entries() {
    return (await this.items.all()).map((item) => new ListItem(item));
  }
  async addItem(text: string) {
    await this.newItemInput.fill(text);
    await this.addItemButton.click();
  }
}
ayme(ListPage);
registerCompiledPom(ListPage, {
  className: "ListPage",
  members: [
    { memberName: "newItemInput", kind: "locator", access: "getter" },
    { memberName: "addItemButton", kind: "locator", access: "getter" },
    {
      memberName: "items",
      kind: "locator",
      access: "getter",
      collection: true,
    },
    {
      memberName: "entries",
      kind: "component",
      access: "method",
      componentClassName: "ListItem",
      collection: true,
    },
  ],
  components: [{ className: "ListItem", members: [], tools: [] }],
  tools: [
    {
      methodName: "addItem",
      toolName: "ListPage.addItem",
      parameters: [
        { name: "text", optional: false, schema: { type: "string" } },
      ],
    },
  ],
});

/** The refs a look gives, and each list item's ref, by the item's index. */
type Seen = { refs: readonly string[]; items: readonly string[] };

/** What `look` saw, as refs: every ref, and the ref of each list item. */
function seenIn({
  refs,
  targetsByRef,
}: Pick<InspectorLook, "refs" | "targetsByRef">): Seen {
  const items: string[] = [];
  for (const [ref, paths] of Object.entries(targetsByRef))
    for (const path of paths) {
      const index = /^ListPage\.entries\[(\d+)\]\.@root$/.exec(path)?.[1];
      if (index !== undefined) items[Number(index)] = ref;
    }
  return { refs, items };
}

test("a Node host and the page's own runtime share one ref world over a hundred additions", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(600_000);
  // Before the page loads, so its frames know the Node host's `ayme-ref`.
  await registerAymeRef(selectors);
  // The app in the page: it runs tools on the page's runtime.
  const app = {
    async call(name: string, input: Record<string, unknown> = {}) {
      try {
        const result = await new AppView(page).run(name, input);
        return { text: JSON.stringify(result), isError: false };
      } catch (error) {
        return { text: String(error), isError: true };
      }
    },
  };
  await page.goto(`${baseURL}/dogfood.html`);
  await page.waitForFunction(() =>
    window.fixtureAyme?.tools
      .list()
      .some(({ name, available }) => name === "ListPage.addItem" && available)
  );
  // Where a click lands: the text of the element it reached.
  await page.evaluate(() => {
    const clicked: string[] = [];
    (window as unknown as { clicked: string[] }).clicked = clicked;
    document.addEventListener(
      "click",
      (event) =>
        clicked.push((event.target as Element).textContent?.trim() ?? ""),
      true
    );
  });
  const node: PlaywrightAyme = createAyme({
    page,
    pageObjects: [ListPage],
  });
  const stop = await node.start();

  const nodeSees = async () =>
    seenIn(
      (await inspectorPortOf(node).request("look", undefined)) as InspectorLook
    );
  const appSees = async () =>
    seenIn(
      await page.evaluate(async () => {
        const slot = (globalThis as Record<symbol, unknown>)[
          Symbol.for("ayme.inspectorContract")
        ] as { contract: { look(): Promise<InspectorLook> } };
        const { refs, targetsByRef } = await slot.contract.look();
        return { refs, targetsByRef };
      })
    );
  const lastClick = () =>
    page.evaluate(() =>
      (window as unknown as { clicked: string[] }).clicked.at(-1)
    );
  const unique = ({ refs }: Seen, side: string) => {
    expect(new Set(refs).size, `${side} sees a ref twice`).toBe(refs.length);
  };

  for (let step = 1; step <= ADDITIONS_PER_SIDE; step += 1) {
    // Each side looks at the page right before it acts, and right after the
    // other acted, in turn first.
    const nodeFirst = step % 2 === 1;
    const addByNode = async () => {
      await nodeSees();
      await node.tools.run("ListPage.addItem", { text: `Node ${step}` });
    };
    const addByApp = async () => {
      await appSees();
      const { text, isError } = await app.call("ListPage.addItem", {
        text: `Item ${step}`,
      });
      expect(isError, text).toBe(false);
    };
    if (nodeFirst) {
      await addByNode();
      await addByApp();
    } else {
      await addByApp();
      await addByNode();
    }

    const seenByNode = await nodeSees();
    const seenByApp = await appSees();
    unique(seenByNode, "the Node host");
    unique(seenByApp, "the page's runtime");
    expect(seenByNode.items).toEqual(seenByApp.items);

    // A click through a ref lands on its element, whichever side minted it.
    // Each click takes seconds on a page this busy, so some steps click.
    if (step % CLICK_EVERY === 1) {
      const items = await page
        .getByRole("list", { name: "Items" })
        .getByRole("listitem")
        .allTextContents();
      for (const added of [`Node ${step}`, `Item ${step}`]) {
        const ref = seenByApp.items[items.indexOf(added)];
        await page.locator(`ayme-ref=${ref}`).click();
        expect(await lastClick()).toBe(added);
      }
    }

    // The page's actions time out after a second, which a list that
    // scrolls and the panel's Runs timeline, one more row for every call,
    // would overrun: so each batch clears both.
    if (step % BATCH === 0) {
      const cleared = await app.call("ListPage.clear");
      expect(cleared.isError, cleared.text).toBe(false);
      const runs = await new AppView(page).id("RunsView");
      const forgotten = await app.call("RunsView.clear", { id: runs });
      expect(forgotten.isError, forgotten.text).toBe(false);
    }
  }

  stop();
});
