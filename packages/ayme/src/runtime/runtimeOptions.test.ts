import { describe, expect, it } from "vitest";
import type { AymeOptions } from "./runtime";
import { inspectorSetting } from "./runtimeOptions";

describe("the inspector option", () => {
  it.each<[string, AymeOptions["inspector"], boolean, boolean]>([
    ["unset", undefined, false, false],
    ["false", false, false, false],
    ["true", true, true, false],
    ["{ demo: true }", { demo: true }, true, true],
    ["{ demo: false }", { demo: false }, true, false],
  ])("%s reads as on %s, demo %s", (_, inspector, on, demo) => {
    expect(inspectorSetting({ inspector })).toEqual({ on, demo });
  });
});
