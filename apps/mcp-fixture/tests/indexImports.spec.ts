import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, test } from "./aymeCommand";

// A base page that takes its parts from an index file, as many projects have
// it. Each part has another name there than its class has, and the first index
// also lists the pages that extend the base page, which then load before it.
// Only the real compiler, bundle and Node together show that the parts are
// found, as written or past the index.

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

const page = (className: string) => `import { ayme } from "@ayme-dev/ayme";
import { AppPage } from "./AppPage";

@ayme
export class ${className} extends AppPage {}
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
  "pom/index.ts": `export * from "./AppPage";
export { default as Heading } from "./Heading";
export { Region } from "./BasketRegion";
export * from "./ShopPage";
export * from "./CartPage";
export * from "./fixtures";
`,
  "pom/AppPage.ts": `import { ayme } from "@ayme-dev/ayme";
import type { Page } from "@playwright/test";
import { Heading, Region } from "./index";

@ayme
export abstract class AppPage {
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
  "pom/ShopPage.ts": page("ShopPage"),
  "pom/CartPage.ts": page("CartPage"),
  "page-objects.ts": `import { ShopPage } from "./pom/ShopPage";
export default [ShopPage];
`,
};

const PARTS_ONLY = `export { default as Heading } from "./Heading";
export { Region } from "./BasketRegion";
export * from "./fixtures";
`;
const SKIPPED = "skipped the index files";

for (const [name, files, skipped] of [
  ["lists the page too, and says it skipped the index", FILES, true],
  [
    "also lists a fixture, without a word",
    { ...FILES, "pom/index.ts": PARTS_ONLY },
    false,
  ],
] as const)
  test(`ayme open runs a page whose base page takes its parts from an index file that ${name}`, async ({
    ayme,
    project,
    baseURL,
  }) => {
    for (const [file, text] of Object.entries(files))
      await writeFile(join(project, "ayme", file), text);

    const opened = await ayme("open", `${baseURL}/shop.html`);
    expect(opened).toMatchObject({ code: 0, stderr: "" });
    expect(opened.stdout.includes(SKIPPED)).toBe(skipped);

    const { stdout } = await ayme("page-objects");
    expect(stdout).not.toContain(SKIPPED);
    expect(stdout).toContain("heading: Heading po1");
    expect(stdout).toContain("basket: BasketRegion po2");
    expect(
      await ayme("call", "Heading.read", "--params", '{"id":"po1"}')
    ).toMatchObject({ code: 0, stdout: expect.stringContaining("Shop") });
  });
