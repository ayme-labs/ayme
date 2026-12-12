import { describe, expect, it } from "vitest";

import { codeLocation } from "./pageObjectCodeLocation";

const PROJECT = "/work/shop";
const HEADER = "ReferenceError: URLPattern is not defined";

/** A stack that starts with the error's own line and holds `frames`. */
const stack = (...frames: string[]) =>
  [HEADER, ...frames.map((frame) => `    at ${frame}`)].join("\n");

describe("the file and line of the code that threw", () => {
  it("is the first frame in the project's own source, relative to the project folder", () => {
    expect(
      codeLocation(
        stack(
          "AppPage.present (/work/shop/ayme/pom/AppPage.ts:12:11)",
          "LoginPage.present (/work/shop/ayme/pom/LoginPage.ts:4:5)"
        ),
        PROJECT
      )
    ).toBe("ayme/pom/AppPage.ts:12");
  });

  it("reads a frame that names a file and no function", () => {
    expect(
      codeLocation(stack("/work/shop/ayme/pom/AppPage.ts:12:11"), PROJECT)
    ).toBe("ayme/pom/AppPage.ts:12");
  });

  it("skips the frames of ayme, Playwright and node_modules, which sit outside the project's own source", () => {
    expect(
      codeLocation(
        stack(
          "run (/work/shop/node_modules/@ayme-dev/ayme/dist/internal.mjs:90:9)",
          "check (/work/shop/node_modules/.pnpm/playwright-core@1.55.0/node_modules/playwright-core/lib/x.js:1:1)",
          "walk (/elsewhere/packages/ayme/dist/internal.mjs:7:7)",
          "AppPage.present (/work/shop/ayme/pom/AppPage.ts:12:11)"
        ),
        PROJECT
      )
    ).toBe("ayme/pom/AppPage.ts:12");
  });

  it("skips a frame in the project's own source that sits in a node_modules folder of its own", () => {
    expect(
      codeLocation(
        stack(
          "helper (/work/shop/packages/ui/node_modules/lib/index.js:3:3)",
          "AppPage.present (/work/shop/ayme/pom/AppPage.ts:12:11)"
        ),
        PROJECT
      )
    ).toBe("ayme/pom/AppPage.ts:12");
  });

  it("is none when no frame is in the project's own source", () => {
    expect(
      codeLocation(
        stack(
          "run (/work/shop/node_modules/@ayme-dev/ayme/dist/internal.mjs:90:9)",
          "node:internal/process/task_queues:105:5",
          "Object.<anonymous> (node:internal/main/run_main:1:1)",
          "elsewhere (/other/place/Helper.ts:1:1)"
        ),
        PROJECT
      )
    ).toBeUndefined();
  });

  it("is none for a stack with no frame, or no stack at all", () => {
    expect(codeLocation(HEADER, PROJECT)).toBeUndefined();
    expect(codeLocation(undefined, PROJECT)).toBeUndefined();
  });

  it("is none for the frames of a browser, whose console already maps its stack", () => {
    expect(
      codeLocation(
        stack(
          "AppPage.present (http://localhost:5173/ayme/pom/AppPage.ts:12:11)"
        ),
        PROJECT
      )
    ).toBeUndefined();
  });

  it("does not take a folder that only starts with the project's name for the project", () => {
    expect(
      codeLocation(
        stack("AppPage.present (/work/shop-two/ayme/pom/AppPage.ts:12:11)"),
        PROJECT
      )
    ).toBeUndefined();
  });

  it("reads a project folder that ends in a slash", () => {
    expect(
      codeLocation(
        stack("AppPage.present (/work/shop/ayme/pom/AppPage.ts:12:11)"),
        "/work/shop/"
      )
    ).toBe("ayme/pom/AppPage.ts:12");
  });

  it("does not take a line that only mentions a file for a frame", () => {
    expect(
      codeLocation(
        [
          "Error: it failed at /work/shop/ayme/pom/Fake.ts:9:9",
          "    at AppPage.present (/work/shop/ayme/pom/AppPage.ts:12:11)",
        ].join("\n"),
        PROJECT
      )
    ).toBe("ayme/pom/AppPage.ts:12");
  });

  it("does not take a line that only mentions a function and a file for a frame", () => {
    expect(
      codeLocation(
        [
          "Error: it failed at fake (/work/shop/ayme/pom/Fake.ts:9:9)",
          "    at AppPage.present (/work/shop/ayme/pom/AppPage.ts:12:11)",
        ].join("\n"),
        PROJECT
      )
    ).toBe("ayme/pom/AppPage.ts:12");
  });

  it("does not take a line with something after its closing parenthesis for a frame", () => {
    expect(
      codeLocation(
        stack(
          "odd (/work/shop/ayme/pom/Odd.ts:9:9) and more",
          "AppPage.present (/work/shop/ayme/pom/AppPage.ts:12:11)"
        ),
        PROJECT
      )
    ).toBe("ayme/pom/AppPage.ts:12");
  });

  it("is none for a stack that is no string, or without a project folder", () => {
    const frame = "/work/shop/ayme/pom/AppPage.ts:12:11";

    expect(codeLocation(null, PROJECT)).toBeUndefined();
    expect(codeLocation({ frames: [frame] }, PROJECT)).toBeUndefined();
    expect(codeLocation(stack(frame), undefined)).toBeUndefined();
  });

  it("does not take the file an eval frame names for its own, since the frame is in generated code", () => {
    expect(
      codeLocation(
        stack(
          "eval (eval at run (/work/shop/ayme/pom/AppPage.ts:3:3), <anonymous>:1:1)"
        ),
        PROJECT
      )
    ).toBeUndefined();
  });

  it("reads a Windows path as a project-relative path with slashes", () => {
    expect(
      codeLocation(
        stack("AppPage.present (C:\\work\\shop\\ayme\\pom\\AppPage.ts:12:11)"),
        "C:\\work\\shop"
      )
    ).toBe("ayme/pom/AppPage.ts:12");
  });

  it("reads a frame that names no function, whose path has a parenthesis in it", () => {
    expect(
      codeLocation(
        stack("/work/my shop (v2)/ayme/pom/AppPage.ts:12:11"),
        "/work/my shop (v2)"
      )
    ).toBe("ayme/pom/AppPage.ts:12");
  });

  it("reads a path with a space, a parenthesis or a colon in it", () => {
    expect(
      codeLocation(
        stack(
          "AppPage.present (/work/my shop (v2)/ayme/pom/App:Page.ts:12:11)"
        ),
        "/work/my shop (v2)"
      )
    ).toBe("ayme/pom/App:Page.ts:12");
  });
});
