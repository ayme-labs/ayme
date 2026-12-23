import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, test } from "./aymeCommand";

// Page Objects another one imports through an index file, each exported under
// another name than its class has, beside a file that uses Playwright at run
// time. The compiler, the bundle and Node each see that import, and the
// compiler once changed it to names those files do not export.

const model = (className: string, exported: string) => `
import { ayme } from "@ayme-dev/ayme";
import type { Locator } from "@playwright/test";

@ayme({ root: (self: ${className}) => self.root })
class ${className} {
  constructor(readonly root: Locator) {}

  @ayme.action({ description: "Read its text." })
  async read() {
    return this.root.textContent();
  }
}
${exported}
`;

const FILES = {
  "pom/Heading.ts": model("Heading", "export default Heading;"),
  "pom/BasketRegion.ts": model(
    "BasketRegion",
    "export { BasketRegion as Region };"
  ),
  "pom/fixtures.ts": `import { test as base } from "@playwright/test";
export const test = base.extend<{ shop: string }>({
  shop: async ({}, use) => use("shop"),
});
`,
  "pom/index.ts": `export { default as Heading } from "./Heading";
export { Region } from "./BasketRegion";
export * from "./fixtures";
`,
  "pom/IndexPage.ts": `import { ayme } from "@ayme-dev/ayme";
import type { Page } from "@playwright/test";
import { Heading, Region } from "./index";

@ayme
export class IndexPage {
  constructor(private readonly page: Page) {}

  @ayme.child
  get heading(): Heading {
    return new Heading(this.page.getByRole("heading", { level: 1 }));
  }

  @ayme.child
  get basket(): Region {
    return new Region(this.page.getByRole("region", { name: "Basket" }));
  }
}
`,
  "page-objects.ts": `import { IndexPage } from "./pom/IndexPage";
export default [IndexPage];
`,
};

test("ayme open runs Page Objects imported through an index file, exported under another name than their class's", async ({
  ayme,
  project,
  baseURL,
}) => {
  for (const [name, text] of Object.entries(FILES))
    await writeFile(join(project, "ayme", name), text);

  expect(await ayme("open", `${baseURL}/shop.html`)).toMatchObject({
    code: 0,
    stderr: "",
  });

  const { stdout } = await ayme("page-objects");
  expect(stdout).toContain("heading: Heading po1");
  expect(stdout).toContain("basket: BasketRegion po2");
});
