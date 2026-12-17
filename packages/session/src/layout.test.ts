import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { expect, it } from "vitest";

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const eslint = new ESLint({ cwd: packageRoot });

/** The lint messages for `code` as if it were the file at `path`. */
async function lint(path: string, code: string) {
  const [result] = await eslint.lintText(code, {
    filePath: join(packageRoot, path),
  });
  return result!.messages.map(({ message }) => message);
}

// ESLint loads the package config and its import resolver on first use.
const slow = { timeout: 60_000 };

it("lint keeps each slice to the slices it may use", slow, async () => {
  expect(
    await lint(
      "src/session/application/misplaced.ts",
      'export { stockBrowser } from "../../playwright/infrastructure";\n'
    )
  ).toContainEqual(expect.stringContaining("session may only use itself"));
  expect(
    await lint(
      "src/playwright/infrastructure/misplaced.ts",
      'export { askSession } from "../../process/infrastructure";\n'
    )
  ).toContainEqual(
    expect.stringContaining(
      "playwright may only use session, page-objects, itself"
    )
  );
  expect(
    await lint(
      "src/page-objects/infrastructure/misplaced.ts",
      'export { stockBrowser } from "../../playwright/infrastructure";\n'
    )
  ).toContainEqual(
    expect.stringContaining("page-objects may only use session, itself")
  );
  expect(
    await lint(
      "src/process/infrastructure/placed.ts",
      'export { stockBrowser } from "../../playwright/infrastructure";\n'
    )
  ).toEqual([]);
});

it("lint keeps the layer order inside a slice", slow, async () => {
  expect(
    await lint(
      "src/session/domain/misplaced.ts",
      'export { openSession } from "../application";\n'
    )
  ).toContainEqual(
    expect.stringContaining(
      "domain may only depend on the allowed horizontal layers"
    )
  );
});

it(
  "lint keeps Playwright and the browser package in the playwright slice, and Playwright to its types",
  slow,
  async () => {
    expect(
      await lint(
        "src/process/infrastructure/misplaced.ts",
        'export { browser } from "@ayme-dev/browser";\n'
      )
    ).toEqual([expect.stringContaining("Only the playwright slice")]);
    expect(
      await lint(
        "src/playwright/infrastructure/misplaced.ts",
        'import { chromium } from "playwright-core";\nexport { chromium };\n'
      )
    ).toEqual([expect.stringContaining("imports Playwright's types only")]);
    expect(
      await lint(
        "src/playwright/infrastructure/placed.ts",
        'import type { Browser } from "playwright-core";\nexport type B = Browser;\n'
      )
    ).toEqual([]);
  }
);

it(
  "lint keeps Effect out of the front door and the domain layers",
  slow,
  async () => {
    for (const path of ["src/index.ts", "src/session/domain/misplaced.ts"])
      expect(
        await lint(
          path,
          'import { Effect } from "effect";\nexport { Effect };\n'
        ),
        path
      ).toEqual([expect.stringContaining("No Effect here")]);
    expect(
      await lint(
        "src/process/infrastructure/misplaced.ts",
        'import * as M from "effect/unstable/http";\nexport { M };\n'
      )
    ).toEqual([expect.stringContaining("only the stable effect package")]);
  }
);

it('lint reads a type written as import("…") as an import', slow, async () => {
  expect(
    await lint(
      "src/session/domain/misplaced.ts",
      'export type E = import("effect").Effect.Effect<void>;\n'
    )
  ).toEqual([expect.stringContaining("No Effect here")]);
  expect(
    await lint(
      "src/process/infrastructure/misplaced.ts",
      'export type B = import("@ayme-dev/browser").ProjectPlaywright;\n'
    )
  ).toEqual([expect.stringContaining("Only the playwright slice")]);
  // Playwright's types are allowed, however they are written.
  expect(
    await lint(
      "src/playwright/infrastructure/placed.ts",
      'export type B = import("playwright-core").Browser;\n'
    )
  ).toEqual([]);
});

it(
  "lint lets only the layer's front door reach the code that drives a real browser",
  slow,
  async () => {
    expect(
      await lint(
        "src/playwright/infrastructure/misplaced.ts",
        'export { stockBrowser } from "./live/stockBrowser";\n'
      )
    ).toEqual([expect.stringContaining("reaches infrastructure/live")]);
    expect(
      await lint(
        "src/playwright/infrastructure/index.ts",
        'export { stockBrowser } from "./live/stockBrowser";\n'
      )
    ).toEqual([]);
  }
);

it(
  "lint lets one slice reach another only through the front door of a layer",
  slow,
  async () => {
    for (const [path, code] of [
      [
        "src/process/infrastructure/misplaced.ts",
        'export { stockBrowser } from "../../playwright/infrastructure/live/stockBrowser";\n',
      ],
      [
        "src/playwright/infrastructure/live/misplaced.ts",
        'export { openSession } from "../../../session/application/session";\n',
      ],
      [
        "src/index.ts",
        'export { askSession } from "./process/infrastructure/commands";\n',
      ],
      [
        "src/process/infrastructure/misplaced.ts",
        'export * from "../../session";\n',
      ],
      [
        "src/page-objects/infrastructure/misplaced.ts",
        'export { PageObjectsBuild } from "../../session/application/pageObjectsBuild";\n',
      ],
      [
        "src/page-objects/infrastructure/misplaced.ts",
        'export { SessionStartError } from "../../session/domain/startError";\n',
      ],
      [
        "src/playwright/infrastructure/live/misplaced.ts",
        'export { projectAyme } from "../../../page-objects/infrastructure/projectAyme";\n',
      ],
    ])
      expect(await lint(path, code), path).toContainEqual(
        expect.stringContaining("through the front door of the layer")
      );
  }
);

it("lint refuses a relative path out of the package", slow, async () => {
  expect(
    await lint(
      "src/session/domain/misplaced.ts",
      'export * from "../../../../browser/src";\n'
    )
  ).toEqual([
    expect.stringContaining("A relative path may not leave the package"),
  ]);
  expect(
    await lint(
      "src/session/domain/misplaced.ts",
      'export const data = new URL("../../../../browser/package.json", import.meta.url);\n'
    )
  ).toEqual([
    expect.stringContaining("A relative file path may not leave the package"),
  ]);
});
