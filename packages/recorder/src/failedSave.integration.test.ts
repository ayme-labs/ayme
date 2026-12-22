import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { startScriptedRecorder } from "../testing";

// A recording that cannot be saved: the window the recorder's browser opened
// stays open to say why, as long as a person can read it there.

const idle = [`- generic [ref=e1]:`, `  - button "Save" [ref=e2]`].join("\n");

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "ayme-recorder-failed-save-"));
  await writeFile(join(folder, "index.html"), "<!doctype html><p>window");
  // No folder can be made in a file, so no recording can be saved there.
  await writeFile(join(folder, "a-file"), "");
});
afterEach(() => rm(folder, { recursive: true }));

/** A recorder with one click recorded, in a project it cannot save to, or
 * in one it can. */
async function recorded({
  windowSeen = true,
  saves = false,
  window = true,
} = {}) {
  const scripted = await startScriptedRecorder({
    projectDir: saves ? folder : join(folder, "a-file"),
    ...(window ? { window: { folder } } : {}),
    windowSeen,
  });
  const { recorder, browser } = scripted;
  browser.showPage(idle);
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
  const state = { ended: false };
  void recorder.done.then(() => (state.ended = true));
  return { ...scripted, state };
}

const failed = {
  kind: "failed",
  reason: expect.stringContaining("ENOTDIR"),
};

describe("a recording that cannot be saved", () => {
  it("leaves the browser and its window open, and tells why, until the person closes the window", async () => {
    const { recorder, browser, state } = await recorded();

    await recorder.send({ type: "finish" });

    expect(await recorder.windowStays).toEqual(failed);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(state.ended).toBe(false);
    expect(browser.released).toBe(false);
    // It is served still: a reload shows it again.
    expect((await fetch(recorder.windowUrl!)).status).toBe(200);
    expect(await recorder.send({ type: "finish" })).toBe("ignored");

    browser.closeWindow();

    expect(await recorder.done).toEqual(failed);
    expect(browser.released).toBe(true);
  });

  it("ends at once when nobody sees the window", async () => {
    const { recorder } = await recorded({ windowSeen: false });

    await recorder.send({ type: "finish" });

    expect(await recorder.windowStays).toBeNull();
    expect(await recorder.done).toEqual(failed);
  });

  it("ends at once when the browser opened no window", async () => {
    const { recorder } = await recorded({ window: false });

    await recorder.send({ type: "finish" });

    expect(await recorder.windowStays).toBeNull();
    expect(await recorder.done).toEqual(failed);
  });

  it("ends at once when the person has closed the window before", async () => {
    const { recorder, browser } = await recorded();
    browser.closeWindow();

    await recorder.send({ type: "finish" });

    expect(await recorder.windowStays).toBeNull();
    expect(await recorder.done).toEqual(failed);
  });

  it("ends at once when it was ended from outside, where the reason is told", async () => {
    const { recorder } = await recorded();

    recorder.end();

    expect(await recorder.windowStays).toBeNull();
    expect(await recorder.done).toEqual(failed);
  });
});

it("closes the window of a recording that is saved", async () => {
  const { recorder, browser } = await recorded({ saves: true });

  await recorder.send({ type: "finish" });

  expect(await recorder.windowStays).toBeNull();
  expect(await recorder.done).toMatchObject({ kind: "saved" });
  expect(browser.released).toBe(true);
});
