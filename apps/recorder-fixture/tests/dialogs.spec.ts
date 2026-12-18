import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { Dialog } from "@playwright/test";

import { ListPage } from "#pom/ListPage";
import { expect, test } from "./fixtures";

test("a dialog the recorded page opens stays open for the person, and the recording holds what their answer did", async ({
  startRecording,
}) => {
  const { page, person, recorder } = await startRecording("/list.html");
  const list = new ListPage(page);
  // The person's view of the browser: the test's own connection keeps a
  // dialog open, so only the recorder's could answer it.
  const dialogs: Dialog[] = [];
  page.on("dialog", (dialog) => dialogs.push(dialog));
  expect(await recorder.send({ type: "record" })).toBe("applied");

  await person.click(list.deleteButton);
  await expect.poll(() => dialogs.length).toBe(1);
  expect(dialogs[0]!.message()).toBe("Delete Milk?");
  // Still open a moment later: nothing but the person answers it.
  await person.pause();
  await dialogs[0]!.accept();
  await expect(list.itemCount).toHaveText("0 items");

  expect(await recorder.send({ type: "finish" })).toBe("applied");
  const outcome = await recorder.done;
  if (outcome.kind !== "saved") throw new Error("Nothing was saved.");
  const text = await readFile(join(outcome.folder, "package.yaml"), "utf8");
  // What the click on Delete changed: OK deleted Milk. The click carries
  // the dialog it opened, with the person's OK (#1765).
  const deleted = text.slice(text.indexOf('button[name="Delete"i]'));
  expect(deleted).toContain(
    [
      "          dialog:",
      "            type: confirm",
      "            message: Delete Milk?",
      "            answer: accept",
    ].join("\n")
  );
  expect(deleted).toMatch(/<removed> \[ref=e\d+\] listitem:/);
  expect(deleted).toMatch(/<changed> \[ref=e\d+\] paragraph: 0 items/);
});

// #1765: the recording waits neither for the person's answer nor for a read
// of the page the dialog keeps from being read.
test("Finish while a dialog is open saves at once, with the click that opened it and its dialog unanswered", async ({
  startRecording,
}) => {
  const { page, person, recorder } = await startRecording("/list.html");
  const list = new ListPage(page);
  const dialogs: Dialog[] = [];
  page.on("dialog", (dialog) => dialogs.push(dialog));
  expect(await recorder.send({ type: "record" })).toBe("applied");
  await person.click(list.deleteButton);
  await expect.poll(() => dialogs.length).toBe(1);

  const finished = Date.now();
  expect(await recorder.send({ type: "finish" })).toBe("applied");
  const outcome = await recorder.done;

  // Under the wrap-up's five seconds, which it waited for before.
  expect(Date.now() - finished).toBeLessThan(3_000);
  if (outcome.kind !== "saved") throw new Error("Nothing was saved.");
  const text = await readFile(join(outcome.folder, "package.yaml"), "utf8");
  const clicked = text.slice(text.indexOf('button[name="Delete"i]'));
  expect(clicked).toContain(
    [
      "          dialog:",
      "            type: confirm",
      "            message: Delete Milk?",
      "            answer: unanswered",
    ].join("\n")
  );
});
