import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, test } from "./aymeCommand";

// Types imported as a Playwright test may import them, without the word
// `type`: the compiler, the bundle and Node each see the import, and either
// of the last two refuses a name no module exports at run time.

const ITEM = `import { ayme } from "@ayme-dev/ayme";
import { Locator } from "@playwright/test";

export interface ItemData {
  name: string;
}

@ayme({ root: (self: Item) => self.root })
export class Item {
  constructor(readonly root: Locator) {}

  async read(): Promise<ItemData> {
    return { name: (await this.root.textContent()) ?? "" };
  }
}
`;

const PAGE = `import { ayme } from "@ayme-dev/ayme";
import { Page } from "@playwright/test";
import { Item, ItemData } from "./Item";

@ayme
export class HeadingPage {
  constructor(private readonly page: Page) {}

  @ayme.child
  get heading(): Item {
    return new Item(this.page.getByRole("heading", { level: 1 }));
  }

  @ayme.action({ description: "Read the heading." })
  async read(): Promise<ItemData> {
    return this.heading.read();
  }
}
`;

test("ayme open runs Page Objects that import types without the word type", async ({
  ayme,
  project,
  baseURL,
}) => {
  await writeFile(join(project, "ayme", "pom", "Item.ts"), ITEM);
  await writeFile(join(project, "ayme", "pom", "HeadingPage.ts"), PAGE);
  await writeFile(
    join(project, "ayme", "page-objects.ts"),
    'import { HeadingPage } from "./pom/HeadingPage";\nexport default [HeadingPage];\n'
  );

  expect(await ayme("open", `${baseURL}/shop.html`)).toMatchObject({
    code: 0,
    stderr: "",
  });

  expect((await ayme("call", "HeadingPage.read")).stdout).toContain("Shop");
});
