import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { startScriptedRecorder } from "../testing";

// A recorder that fails: the window its browser opened stays open to say why,
// as long as a person can read it there, and the recorded pages are closed.

const idle = [`- generic [ref=e1]:`, `  - button "Save" [ref=e2]`].join("\n");

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "ayme-recorder-failed-save-"));
  await writeFile(join(folder, "index.html"), "<!doctype html><p>window");
  // No folder can be made in a file, so no recording can be saved there.
  await writeFile(join(folder, "a-file"), "");
});
afterEach(() => rm(folder, { recursive: true }));

/** A recorder that has not recorded yet, in a project it cannot save to, or
 * in one it can. */
async function start({
  windowSeen = true,
  saves = false,
  window = true,
  url = "http://shop.test/",
} = {}) {
  const scripted = await startScriptedRecorder({
    projectDir: saves ? folder : join(folder, "a-file"),
    ...(window ? { window: { folder } } : {}),
    windowSeen,
    url,
  });
  scripted.browser.showPage(idle);
  const state = { ended: false };
  void scripted.recorder.done.then(() => (state.ended = true));
  return { ...scripted, state };
}
type Started = Awaited<ReturnType<typeof start>>;

/** A recorder with one click recorded. */
async function recorded(options?: Parameters<typeof start>[0]) {
  const scripted = await start(options);
  const { recorder, browser } = scripted;
  await recorder.send({ type: "record" });
  browser.holdClick();
  await browser.asks({
    kind: "waitForSettled",
    page: "page_1",
    input: "input_1",
  });
  browser.settle();
  browser.report({
    type: "click",
    selector: 'internal:role=button[name="Save"i]',
    target: { ref: "e2", tree: idle },
    values: { button: "left" },
  });
  return scripted;
}

/** Only the window is left, and it stays until the person closes it: the
 * recorded pages are closed, the browser is not. */
async function leavesOnlyItsWindow({ recorder, browser, state }: Started) {
  expect(browser.asked.at(-1)).toEqual({ kind: "closePages" });
  // The recorder heard that its last page is closed: that ends nothing.
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(state.ended).toBe(false);
  expect(browser.released).toBe(false);
  // It is served still: a reload shows it again.
  expect((await fetch(recorder.windowUrl!)).status).toBe(200);
}

const closed = { kind: "closePages" };
const failed = {
  kind: "failed",
  reason: expect.stringContaining("ENOTDIR"),
};

describe("a recording that cannot be saved", () => {
  it("closes the recorded pages, and leaves the browser and its window open, and tells why, until the person closes the window", async () => {
    const scripted = await recorded();
    const { recorder, browser } = scripted;

    await recorder.send({ type: "finish" });

    expect(await recorder.windowStays).toEqual(failed);
    await leavesOnlyItsWindow(scripted);
    expect(await recorder.send({ type: "finish" })).toBe("ignored");

    browser.closeWindow();

    expect(await recorder.done).toEqual(failed);
    expect(browser.released).toBe(true);
  });

  it("keeps the window open when the browser cannot close the recorded pages", async () => {
    const scripted = await recorded();
    scripted.browser.breakOn("closePages", "The browser is busy.");

    await scripted.recorder.send({ type: "finish" });

    expect(await scripted.recorder.windowStays).toEqual(failed);
    await leavesOnlyItsWindow(scripted);
    scripted.browser.closeWindow();
    expect(await scripted.recorder.done).toEqual(failed);
  });

  it("ends at once when nobody sees the window", async () => {
    const { recorder, browser } = await recorded({ windowSeen: false });

    await recorder.send({ type: "finish" });

    expect(await recorder.windowStays).toBeNull();
    expect(await recorder.done).toEqual(failed);
    expect(browser.asked).not.toContainEqual(closed);
  });

  it("ends at once when the browser opened no window", async () => {
    const { recorder, browser } = await recorded({ window: false });

    await recorder.send({ type: "finish" });

    expect(await recorder.windowStays).toBeNull();
    expect(await recorder.done).toEqual(failed);
    expect(browser.asked).not.toContainEqual(closed);
  });

  it("ends at once when the person has closed the window before", async () => {
    const { recorder, browser } = await recorded();
    browser.closeWindow();

    await recorder.send({ type: "finish" });

    expect(await recorder.windowStays).toBeNull();
    expect(await recorder.done).toEqual(failed);
    expect(browser.asked).not.toContainEqual(closed);
  });

  it("ends at once when it was ended from outside, where the reason is told", async () => {
    const { recorder, browser } = await recorded();

    recorder.end();

    expect(await recorder.windowStays).toBeNull();
    expect(await recorder.done).toEqual(failed);
    expect(browser.asked).not.toContainEqual(closed);
  });
});

describe("a Record that cannot start", () => {
  it.each([
    { name: "on the page it was opened on", url: "http://shop.test/" },
    // Record comes first then, and the page goes to its address after it.
    { name: "with --start-recording, on a blank page", url: "about:blank" },
  ])(
    "closes the recorded pages, and leaves the window open to say why, $name",
    async ({ url }) => {
      const scripted = await start({ url });
      const { recorder, browser } = scripted;
      browser.breakOn("holdInputs", "The page is gone.");

      expect(await recorder.send({ type: "record" })).toBe("ignored");

      const outcome = {
        kind: "failed",
        reason: "Recording could not start. The page is gone.",
      };
      expect(await recorder.windowStays).toEqual(outcome);
      await leavesOnlyItsWindow(scripted);
      browser.closeWindow();
      expect(await recorder.done).toEqual(outcome);
    }
  );
});

describe("a recorder that breaks down in the middle of a recording", () => {
  /** Breaks the lifecycle's own step, with a report no adapter tells, since
   * every real cause is a bug that is fixed where it is found. */
  const breakDown = ({ browser }: Started) => browser.report(null as never);

  it("closes the pages, which would hold every input back for good, and leaves the window open to say why", async () => {
    const scripted = await recorded({ saves: true });
    const { recorder, browser } = scripted;

    breakDown(scripted);

    const outcome = { kind: "failed", reason: expect.any(String) };
    expect(await recorder.windowStays).toEqual(outcome);
    // The pages were never asked to let inputs through again.
    expect(browser.asked).not.toContainEqual({ kind: "holdInputs", on: false });
    await leavesOnlyItsWindow(scripted);
    browser.closeWindow();
    expect(await recorder.done).toEqual(outcome);
  });

  it("ends at once, with no page closed on its own, when nobody sees the window", async () => {
    const scripted = await recorded({ saves: true, windowSeen: false });

    breakDown(scripted);

    expect(await scripted.recorder.windowStays).toBeNull();
    expect((await scripted.recorder.done).kind).toBe("failed");
    expect(scripted.browser.asked).not.toContainEqual(closed);
  });
});

it("closes the window of a recording that is saved", async () => {
  const { recorder, browser } = await recorded({ saves: true });

  await recorder.send({ type: "finish" });

  expect(await recorder.windowStays).toBeNull();
  expect(await recorder.done).toMatchObject({ kind: "saved" });
  expect(browser.released).toBe(true);
  expect(browser.asked).not.toContainEqual(closed);
});
