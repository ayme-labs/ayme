import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { RecorderWindow } from "@ayme-dev/recorder-window/testing";

import { CartPage } from "#pom/CartPage";
import { LegacyPage } from "#pom/LegacyPage";
import { expect, test } from "./fixtures";

// Ticket #1845: a page that breaks Playwright's reports says so under its
// heading in the window and on its Visit in the package.

test("a page that breaks Playwright's reports says so under its heading, and its Visit in the package says that its inputs may not be recorded", async ({
  startRecording,
  page: windowPage,
}) => {
  const recording = await startRecording("/legacy.html", { window: true });
  const { page, person, recorder } = recording;
  const window = new RecorderWindow(windowPage);
  await window.open(recording.windowUrl!);
  await window.controls.recordButton.click();
  await expect(window.controls.stopButton).toBeEnabled();

  // The click reaches the page, and Playwright cannot report it.
  await person.click(new LegacyPage(page).cartLink);
  await page.waitForURL(/\/cart\.html$/);
  const cart = new CartPage(page);
  await person.click(cart.addItemButton);
  await expect(cart.itemCount).toHaveText("Items: 1");

  await expect(window.timeline.visitSections).toHaveCount(2);
  const [legacy, shop] = await window.timeline.visits();
  await expect
    .poll(() => legacy!.banner())
    .toBe(
      "What you do on this page may not be recorded. Tell your agent what you did here."
    );
  expect(await legacy!.bannerUnderHeading()).toBe(true);
  await expect(shop!.stepCards).toHaveCount(1);
  expect(await shop!.banner()).toBeNull();
  expect(await window.timeline.setupNoteText()).toBeNull();

  await window.controls.finishButton.click();
  const outcome = await recorder.done;
  if (outcome.kind !== "saved") throw new Error(`Not saved: ${outcome.kind}`);
  const text = await readFile(join(outcome.folder, "package.yaml"), "utf8");
  const [, first, second] = text
    .split("traceActionPoints:")[0]!
    .split("\n  - visitId: ");
  expect(first).toMatch(
    /^visit_1\n {4}url: http:\/\/[^\n]+\/legacy\.html\n {4}cause: initial\n {4}inputsNotRecorded: true\n/
  );
  expect(second).toMatch(/\/cart\.html\n/);
  expect(second).not.toContain("inputsNotRecorded");
});
