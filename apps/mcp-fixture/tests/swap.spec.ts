import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, test } from "./aymeCommand";

// The Swap, run as a child process against a real browser: the test edits a
// Page Object file of its own copy of the project, and the Session builds it
// again and swaps it in between Runs, without a restart.

/** Replaces `from` with `to` in the project's file `file`. */
async function edit(project: string, file: string, from: string, to: string) {
  const path = join(project, "ayme", file);
  const source = await readFile(path, "utf8");
  expect(source).toContain(from);
  await writeFile(path, source.replace(from, to));
}

const BASKET = "pom/Basket.ts";

test("an edited Page Object is swapped in: its rebuilt tools are listed, and it keeps its Page Object Id", async ({
  ayme,
  project,
  baseURL,
}) => {
  await ayme("open", `${baseURL}/shop.html`);
  expect((await ayme("page-objects")).stdout).toContain("Basket po1");

  await edit(
    project,
    BASKET,
    '"Put an item in the basket."',
    '"Add an item to the basket."'
  );

  // Run at once, with no wait of the test's own: a command waits for the
  // build of the edit before it.
  expect((await ayme("tools")).stdout).toContain(
    "Basket.add: Add an item to the basket."
  );
  expect((await ayme("page-objects")).stdout).toContain("Basket po1");
  expect(
    await ayme(
      "call",
      "Basket.add",
      "--params",
      '{"id":"po1","args":{"item":"Milk"}}'
    )
  ).toMatchObject({ code: 0 });
  expect((await ayme("page-objects")).stdout).toContain("listitem: Milk");
});

test("a call right after an edit runs the edited action, and finds one just written", async ({
  ayme,
  project,
  baseURL,
}) => {
  await ayme("open", `${baseURL}/shop.html`);
  const call = (tool: string) =>
    ayme("call", tool, "--params", '{"id":"po1","args":{"item":"Milk"}}');

  await edit(
    project,
    BASKET,
    ".fill(item);",
    ".fill(item);\n    item += ' 2';"
  );
  expect(await call("Basket.add")).toMatchObject({ code: 0 });
  expect((await ayme("page-objects")).stdout).toContain("listitem: Milk 2");

  await edit(
    project,
    BASKET,
    '  @ayme.action({\n    description: "Clear',
    '  @ayme.action()\n  async say(item: string) {\n    return `said ${item}`;\n  }\n\n  @ayme.action({\n    description: "Clear'
  );
  expect((await call("Basket.say")).stdout).toContain('result: "said Milk"');
});

test("a failed build keeps the Page Objects, and listings say the build is failing until it builds again", async ({
  ayme,
  project,
  baseURL,
}) => {
  await ayme("open", `${baseURL}/shop.html`);
  const tabLine = `Tab t1: Shop (${baseURL}/shop.html)`;

  await edit(project, BASKET, "async clear() {", "async clear( {");

  const tools = await ayme("tools");
  const [tab, building] = tools.stdout.split("\n");
  expect(tab).toBe(tabLine);
  expect(building).toMatch(
    /^Page Object rebuild failed\. Keeping the current Page Objects\. ayme\/pom\/Basket\.ts:\d+:\d+: \S.*$/
  );
  expect(tools.stdout).toContain("Basket.clear");
  const listed = (await ayme("page-objects")).stdout.split("\n");
  expect(listed.slice(0, 3)).toEqual([tabLine, building, "ShopPage"]);

  await edit(project, BASKET, "async clear( {", "async clear() {");

  expect((await ayme("tools")).stdout.split("\n")[1]).toMatch(
    /^ShopPage\.readHeading/
  );
});

/** A file that declares Shelf above ShelfBasket, which Shelf reaches, so
 * the compiler registers Shelf first: ShelfBasket declares a root when
 * `rooted`, and Shelf's tool says `look`. */
const shelf = (
  rooted: boolean,
  look: string
) => `import { ayme } from "@ayme-dev/ayme";
import type { Locator, Page } from "@playwright/test";

@ayme
export class Shelf {
  constructor(private readonly page: Page) {}

  @ayme.child
  get basket() {
    return new ShelfBasket(this.page);
  }

  @ayme.action({ description: "${look}" })
  async look() {}
}

@ayme${rooted ? "({ root: (self: ShelfBasket) => self.root })" : ""}
export class ShelfBasket {
  constructor(private readonly page: Page) {}

  get root(): Locator {
    return this.page.getByRole("region", { name: "Basket" });
  }

  @ayme.action({ description: "Count the items in the basket." })
  async count() {
    return this.root.getByRole("listitem").count();
  }
}
`;

/** Adds Shelf, `rooted` as {@link shelf} says, to the project's Page
 * Objects. */
async function addShelf(project: string, rooted: boolean) {
  await writeFile(
    join(project, "ayme", "pom", "Shelf.ts"),
    shelf(rooted, "Look at the shelf.")
  );
  await edit(
    project,
    "page-objects.ts",
    'import { ShopPage } from "./pom/ShopPage";',
    'import { Shelf } from "./pom/Shelf";\nimport { ShopPage } from "./pom/ShopPage";'
  );
  await edit(
    project,
    "page-objects.ts",
    "  ShopPage,",
    "  ShopPage,\n  Shelf,"
  );
}

for (const rooted of [true, false])
  test(`a rebuild that ${rooted ? "gives" : "takes from"} a class declared below the class that reaches it ${rooted ? "a root makes its tool take" : "its root makes its tool take no"} Page Object Id at once`, async ({
    ayme,
    project,
    baseURL,
  }) => {
    await addShelf(project, !rooted);
    await ayme("open", `${baseURL}/shop.html`);
    const countInput = (listed: string) => {
      const lines = listed.split("\n");
      return JSON.parse(
        lines[
          lines.findIndex((line) => line.startsWith("ShelfBasket.count")) + 1
        ]!.replace(/^ {2}parameters: /, "")
      ) as { properties: Record<string, unknown>; required?: string[] };
    };
    const takesId = (listed: string) =>
      countInput(listed).required?.includes("id") ?? false;
    expect(takesId((await ayme("tools")).stdout)).toBe(!rooted);

    await writeFile(
      join(project, "ayme", "pom", "Shelf.ts"),
      shelf(rooted, "Look at the rebuilt shelf.")
    );

    // The first listing after the edit, so the first after the Swap.
    const listed = (await ayme("tools")).stdout;
    expect(listed).toContain("Shelf.look: Look at the rebuilt shelf.");
    expect(takesId(listed)).toBe(rooted);
    const tree = (await ayme("page-objects")).stdout;
    const id = /basket: ShelfBasket (po\d+)/.exec(tree)?.[1];
    expect(id !== undefined, tree).toBe(rooted);
    const refused = (stderr: string) => ({ code: 1, stdout: "", stderr });
    if (rooted) {
      expect(
        await ayme("call", "ShelfBasket.count", "--params", `{"id":"${id}"}`)
      ).toMatchObject({ code: 0 });
      expect(
        await ayme("call", "ShelfBasket.count", "--params", '{"id":"po99"}')
      ).toEqual(
        refused(
          'RefResolutionError: Cannot call ShelfBasket.count on Page Object "po99": it is not on the page.\n'
        )
      );
    } else {
      expect(await ayme("call", "ShelfBasket.count")).toMatchObject({
        code: 0,
      });
      expect(
        await ayme("call", "ShelfBasket.count", "--params", '{"id":"po1"}')
      ).toMatchObject({ code: 1, stdout: "" });
    }
  });
