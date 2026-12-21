import { expect, it } from "vitest";

import { recorderLoaded } from "./session";

it("a Session whose ayme was replaced says so, and how to end it, when it cannot load the Recorder", async () => {
  await expect(
    recorderLoaded(
      () => Promise.reject(new Error("Cannot find module chunks/old.mjs")),
      "shop"
    )
  ).rejects.toThrow(
    "This Session cannot load the Recorder: the ayme it was started with was replaced or removed since (Cannot find module chunks/old.mjs). ayme -s=shop close ends it; the next one records."
  );
  await expect(
    recorderLoaded(() => Promise.reject(new Error("gone")), undefined)
  ).rejects.toThrow("ayme -s=default close ends it");
  expect(await recorderLoaded(() => Promise.resolve("loaded"), "shop")).toBe(
    "loaded"
  );
});
