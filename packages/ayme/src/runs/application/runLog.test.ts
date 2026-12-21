import type { Page } from "@playwright/test";
import { expect, it } from "vitest";

import type { Caller } from "../../shared";
import { runLogOf } from "./runLog";

const by = "ayme-command" as Caller;

it("records a Run its Host stopped as failed with why at once, and not what it answers later", async () => {
  const log = runLogOf({} as Page);
  let stop: (why: Error) => void = () => {};
  const stopped = new Promise<never>((_, reject) => (stop = reject));
  let answer: (value: string) => void = () => {};
  const answered = new Promise<string>((resolve) => (answer = resolve));

  const run = log.record("Cart.add", {}, { by }, () => answered, { stopped });
  stop(new Error("A dialog is open."));
  await Promise.resolve();

  expect(log.list()).toMatchObject([
    { tool: "Cart.add", status: "failed", error: "A dialog is open." },
  ]);

  answer("added");
  await run;

  expect(log.list()).toMatchObject([
    { status: "failed", error: "A dialog is open." },
  ]);
  expect(log.list()[0]).not.toHaveProperty("result");
});

it("records an ended Run failed with what its Host told its Caller after it ended, beside the error it failed with", async () => {
  const log = runLogOf({} as Page);
  let tell: (why: Error) => void = () => {};
  const stopped = new Promise<never>((_, reject) => (tell = reject));

  await log
    .record(
      "Cart.add",
      {},
      { by },
      () => Promise.reject(new Error("Add was not clicked.")),
      { stopped }
    )
    .catch(() => {});
  tell(new Error("The page started loading."));
  await Promise.resolve();

  expect(log.list()).toMatchObject([
    {
      status: "failed",
      error: "The page started loading.",
      cause: "Add was not clicked.",
    },
  ]);
});

it("records a succeeded Run failed, without its result, when its Host told its Caller an error after it returned", async () => {
  const log = runLogOf({} as Page);
  let tell: (why: Error) => void = () => {};
  const stopped = new Promise<never>((_, reject) => (tell = reject));

  await log.record("Cart.add", {}, { by }, async () => "added", { stopped });
  tell(new Error("The page threw: boom"));
  await Promise.resolve();

  expect(log.list()).toMatchObject([
    { status: "failed", error: "The page threw: boom" },
  ]);
  expect(log.list()[0]).not.toHaveProperty("result");
  expect(log.list()[0]).not.toHaveProperty("cause");
});

it("keeps a child Run that returned as it ended when its parent's Caller is told an error", async () => {
  const log = runLogOf({} as Page);
  let tell: (why: Error) => void = () => {};
  const stopped = new Promise<never>((_, reject) => (tell = reject));

  await log
    .record(
      "Cart.checkout",
      {},
      { by },
      (id) =>
        log
          .record("Cart.add", {}, { parent: id }, async () => "added", {
            stopped,
          })
          .then(() => Promise.reject(new Error("Checkout failed."))),
      { stopped }
    )
    .catch(() => {});
  tell(new Error("Checkout failed."));
  await Promise.resolve();

  expect(log.list()).toMatchObject([
    { tool: "Cart.checkout", status: "failed", error: "Checkout failed." },
    { tool: "Cart.add", status: "succeeded", result: "added" },
  ]);
});

it("keeps the newest 200 Runs", async () => {
  const log = runLogOf({} as Page);
  for (let index = 0; index < 201; index++)
    await log.record(`Tool.${index}`, {}, { by }, async () => index);

  const runs = log.list();
  expect(runs).toHaveLength(200);
  expect(runs[0]).toMatchObject({ tool: "Tool.1" });
  expect(runs.at(-1)).toMatchObject({ tool: "Tool.200" });
});

it("gives a Run whose code runs in the page no Interaction, and leaves those of a Run it overlaps to that Run", async () => {
  const log = runLogOf({} as Page);
  let answer: (value: string) => void = () => {};
  const answered = new Promise<string>((resolve) => (answer = resolve));
  let act: () => void = () => {};
  const acting = new Promise<void>((resolve) => (act = resolve));

  const pageObjectRun = log.record("Cart.add", {}, { by }, async () => {
    await acting;
    log.interact({ operation: "click", locator: "button" });
  });
  const inPageRun = log.record(
    "add_stop",
    {},
    { by: "webmcp" as Caller },
    () => answered,
    { inPage: true }
  );
  act();
  await pageObjectRun;
  log.interact({ operation: "click", locator: "a" });
  answer("Added.");
  await inPageRun;

  expect(
    log.list().map(({ tool, interactions }) => [tool, interactions.length])
  ).toEqual([
    ["Cart.add", 1],
    ["add_stop", 0],
  ]);
});
