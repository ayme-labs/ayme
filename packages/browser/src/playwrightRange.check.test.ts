import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// @boundaries-ignore The supported Playwright range is repo-wide data (playwright-range.json).
import playwrightRange from "../../../playwright-range.json";

// The repo root's playwright-range.json is the one source of the supported
// @playwright/test range for @ayme-dev/ayme and the config loader. This test checks
// the places that spell out its bounds because they can drift from the data.
const { aymeFloor, configLoaderFloor, lastSupported } = playwrightRange;
// eslint-disable-next-line package-folder/paths -- the places that state the range are spread over the repository, outside any one package.
const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const read = (file: string) => readFileSync(repoRoot + file, "utf8");
// Read through the repo root, not imported: Stryker's sandbox resolves a path
// that climbs to the root, but not one into a sibling package.
const { floor: sessionFloor } = JSON.parse(
  read("packages/browser/playwright-range.json")
) as { floor: string };
const minorOf = (version: string) => Number(version.split(".")[1]);
const upperBound = `1.${minorOf(lastSupported) + 1}`;
const peerRange = `>=${aymeFloor} <${upperBound}`;

/** Every "X.Y to X.Z" a file states after one of the given lead-ins. */
function statedRanges(file: string, leadIn: string): string[] {
  const found = [
    ...read(file).matchAll(
      new RegExp(`(?:${leadIn})[\\s|]*(\\d+\\.\\d+) to (\\d+\\.\\d+)`, "g")
    ),
  ].map(([, from, to]) => `${from} to ${to}`);
  if (found.length === 0)
    throw new Error(`${file} states no range after ${leadIn}`);
  return found;
}

describe(`the supported @playwright/test range (${peerRange})`, () => {
  // ayme's types name Playwright's. The other published packages name
  // Playwright only in their test support, which is not published.
  it("is the peer range of packages/ayme", () => {
    const file = "packages/ayme/package.json";
    const manifest = JSON.parse(read(file)) as {
      peerDependencies?: Record<string, string>;
    };
    expect(manifest.peerDependencies?.["@playwright/test"], file).toBe(
      peerRange
    );
  });

  it("is spelled out in docs/guide/start/install.md", () => {
    const file = "docs/guide/start/install.md";
    for (const stated of statedRanges(file, "`@playwright/test`"))
      expect.soft(stated, file).toBe(`${aymeFloor} to ${lastSupported}`);
  });

  it("bounds the config loader in docs/guide/reference/errors.md", () => {
    const file = "docs/guide/reference/errors.md";
    for (const stated of statedRanges(file, "Playwright|`@playwright/test`"))
      expect
        .soft(stated, file)
        .toBe(`${configLoaderFloor} to ${lastSupported}`);
  });

  it.each([
    "docs/guide/guides/connect-an-agent.md",
    "skills/shared/project-setup.md",
  ])("states the Session's supported range in %s", (file) => {
    for (const stated of statedRanges(file, "supports Playwright"))
      expect.soft(stated, file).toBe(`${sessionFloor} to ${lastSupported}`);
  });

  it.each(["skills/shared/project-setup.md", "packages/cli/README.md"])(
    "bounds the Session's install command in %s",
    (file) => {
      expect(read(file), file).toContain(
        `npm install -D @ayme-dev/cli "@playwright/test@>=${sessionFloor} <${upperBound}"`
      );
    }
  );

  it("bounds the Session's upgrade command in its start error", () => {
    const file =
      "packages/session/src/playwright/infrastructure/startErrors.ts";
    expect(read(file), file).toContain(
      `npm install -D "@playwright/test@>=\${SUPPORTED_PLAYWRIGHT.floor} <${upperBound}"`
    );
  });

  it("is what every CI Playwright image runs", () => {
    const workflows = readdirSync(repoRoot + ".github/workflows")
      .filter((name) => /\.ya?ml$/.test(name))
      .map((name) => `.github/workflows/${name}`);
    const images = workflows.flatMap((file) =>
      [
        ...read(file).matchAll(
          /mcr\.microsoft\.com\/playwright:v(\d+\.\d+)\.\d+/g
        ),
      ].map(([image, version]) => ({ file, image, version }))
    );
    expect(images.length).toBeGreaterThan(0);
    for (const { file, image, version } of images)
      expect.soft(version, `${file}: ${image}`).toBe(lastSupported);
  });
});
