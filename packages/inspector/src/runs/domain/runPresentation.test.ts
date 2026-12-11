import { expect, it } from "vitest";

import { aRun, anItem } from "../../../testing/runs/runs";
import { runPresentation } from "./runPresentation";

it("removes an item's redundant id only when the displayed item actually identifies it", () => {
  const run = aRun({
    item: anItem("ListPage.items[1]", { id: "po7", ref: "e7", label: "Milk" }),
    arguments: { id: "po7", args: { done: true } },
  });
  expect(runPresentation(run).arguments).toEqual({ args: { done: true } });
  expect(run.arguments.id).toBe("po7");
  expect(
    runPresentation({ ...run, arguments: { id: "po8" } }).arguments
  ).toEqual({ id: "po8" });
});
