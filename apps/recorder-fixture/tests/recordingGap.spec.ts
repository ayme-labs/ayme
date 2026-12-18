import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { startScriptedRecorder } from "@ayme-dev/recorder/testing";
import { RecorderWindow } from "@ayme-dev/recorder-window/testing";

import { expect, test } from "./fixtures";

// Ticket #1844: an input the Recorder gives up on is a Recording Gap at its
// place, in the recorder window and in the Recording Package. Ticket #1850:
// the person can discard it, and the package keeps it as a stub. The real
// server of a recorder on a scripted browser, whose Playwright never
// reports the second click, driven through the window's page objects as a
// person would.

const windowFolder = dirname(
  createRequire(import.meta.url).resolve(
    "@ayme-dev/recorder-window/window/index.html"
  )
);

const idle = [`- generic [ref=e1]:`, `  - button "Add item" [ref=e2]`].join(
  "\n"
);
const added = [
  `- generic [ref=e1]:`,
  `  - button "Add item" [ref=e2]`,
  `  - list "Cart" [ref=e3]:`,
  `    - listitem [ref=e4]: Milk`,
].join("\n");

test("a click whose report never comes is a Recording Gap after the step before it, in the window and in the package", async ({
  page,
}, testInfo) => {
  const projectDir = testInfo.outputPath("project");
  await mkdir(projectDir, { recursive: true });
  const { recorder, browser, endWithin } = await startScriptedRecorder({
    projectDir,
    url: "http://shop.test/",
    window: { folder: windowFolder },
  });
  try {
    const window = new RecorderWindow(page);
    await window.open(recorder.windowUrl!);
    browser.showPage(idle);
    await window.controls.recordButton.click();
    await expect(window.controls.stopButton).toBeEnabled();

    // A click Playwright reports.
    browser.holdClick();
    await browser.asks({
      kind: "waitForSettled",
      page: "page_1",
      input: "input_1",
    });
    browser.showPage(added);
    browser.settle();
    browser.report({
      type: "click",
      selector: 'internal:role=button[name="Add item"i]',
      target: { ref: "e2", tree: idle },
      values: { button: "left", modifiers: 0, clickCount: 1 },
    });
    // A click it never reports: the page has it all the same.
    browser.holdClick();
    await browser.asks({
      kind: "waitForSettled",
      page: "page_1",
      input: "input_2",
    });
    browser.settle();
    await window.controls.stopButton.click();
    await expect(window.controls.stopButton).toBeDisabled();
    // The wrap-up gives up waiting for its report.
    await browser.advanceTime(10_000);
    await expect(window.controls.continueButton).toBeEnabled();

    await expect(window.timeline.visitSections).toHaveCount(1);
    const [visit] = await window.timeline.visits();
    await expect(visit!.gapRows).toHaveCount(1);
    expect(await visit!.order()).toEqual(["interaction", "gap"]);
    const [gap] = await visit!.gaps();
    expect(await gap!.read()).toBe(
      "Something you did here may not be recorded. If it matters, do it again."
    );

    await window.controls.finishButton.click();
    const outcome = await recorder.done;
    expect(outcome.kind).toBe("saved");
    if (outcome.kind !== "saved") return;
    const text = await readFile(join(outcome.folder, "package.yaml"), "utf8");
    // In order after the click, with what the Recorder knows of it: a click,
    // with no selector, as Playwright never reported it.
    expect(text).toMatch(
      /\n {6}- kind: interaction\n[\s\S]*\n {6}- kind: gap\n {8}timestamp: [\d.]+\n {8}missed:\n {10}type: click\ntraceActionPoints:/
    );
  } finally {
    await endWithin(600_000);
  }
});

test("a person who does the missed click again after Stop discards its Recording Gap, and the package keeps a stub where it was and the click after it", async ({
  page,
}, testInfo) => {
  const projectDir = testInfo.outputPath("project");
  await mkdir(projectDir, { recursive: true });
  const { recorder, browser, endWithin } = await startScriptedRecorder({
    projectDir,
    url: "http://shop.test/",
    window: { folder: windowFolder },
  });
  try {
    const window = new RecorderWindow(page);
    await window.open(recorder.windowUrl!);
    browser.showPage(idle);
    await window.controls.recordButton.click();
    await expect(window.controls.stopButton).toBeEnabled();

    // A click Playwright never reports, though the page has it.
    browser.holdClick();
    await browser.asks({
      kind: "waitForSettled",
      page: "page_1",
      input: "input_1",
    });
    browser.showPage(added);
    browser.settle();
    await window.controls.stopButton.click();
    await expect(window.controls.stopButton).toBeDisabled();
    // The wrap-up gives up waiting for its report.
    await browser.advanceTime(10_000);
    await expect(window.controls.continueButton).toBeEnabled();
    const [visit] = await window.timeline.visits();
    await expect(visit!.gapRows).toHaveCount(1);

    // The person puts the page back, records again, and does the click again.
    browser.showPage(idle);
    await window.controls.continueButton.click();
    await expect(window.controls.stopButton).toBeEnabled();
    browser.holdClick();
    await browser.asks({
      kind: "waitForSettled",
      page: "page_1",
      input: "input_2",
    });
    browser.showPage(added);
    browser.settle();
    browser.report({
      type: "click",
      selector: 'internal:role=button[name="Add item"i]',
      target: { ref: "e2", tree: idle },
      values: { button: "left", modifiers: 0, clickCount: 1 },
    });
    await expect
      .poll(async () => (await window.timeline.visits()).length)
      .toBeGreaterThan(0);
    const rows = async () =>
      (
        await Promise.all(
          (await window.timeline.visits()).map((shown) => shown.order())
        )
      ).flat();
    // The click done again is recorded where it happened: after the gap.
    await expect.poll(rows).toEqual(["gap", "interaction"]);

    // Then they dismiss the gap.
    const [gap] = await (await window.timeline.visits())[0]!.gaps();
    await gap!.discard();
    expect(await gap!.looksDiscarded()).toBe(true);

    await window.controls.finishButton.click();
    const outcome = await recorder.done;
    expect(outcome.kind).toBe("saved");
    if (outcome.kind !== "saved") return;
    const text = await readFile(join(outcome.folder, "package.yaml"), "utf8");
    // A stub, with no `missed`, in order before the click done again.
    expect(text).toMatch(
      /\n {4}timelineEntries:\n {6}- kind: gap\n {8}timestamp: [\d.]+\n {8}discarded: true\n {6}- kind: interaction\n[\s\S]*\ntraceActionPoints:/
    );
    expect(text).not.toContain("missed:");
  } finally {
    await endWithin(600_000);
  }
});
