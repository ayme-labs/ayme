import { startScriptedRecorder } from "@ayme-dev/recorder/testing";
import { RecorderToolbar } from "@ayme-dev/recorder-window/testing";
import { selectors } from "@playwright/test";

import { expect, test, toolbarScript } from "./fixtures";

// The toolbar on a recorder whose browser the test plays: the scripted
// browser keeps the recorder wrapping up for as long as the test likes.

test.describe("the in-page toolbar on a scripted recorder", () => {
  // The engine's scripted browser keeps the recorder wrapping up for as long
  // as the test likes. The toolbar is put in the test's own page the way the
  // engine puts it in a recorded one: its script before the page's own, and
  // the engine's page function beside it.
  test("shows the wrapping-up state for as long as it lasts", async ({
    page,
    fixturePages,
  }) => {
    const {
      recorder,
      browser,
      toolbar: pageFunction,
    } = await startScriptedRecorder();
    await page.exposeFunction("__aymeRecorderToolbar", pageFunction);
    await page.addInitScript({ path: toolbarScript });
    await page.goto(fixturePages.url("/cart.html"));
    const toolbar = await RecorderToolbar.on(page, selectors);
    await expect(recorder.send({ type: "record" })).resolves.toBe("applied");
    browser.holdConfirmations();

    // Trusted input, from the test's own connection, as a person's is.
    const stop = (await toolbar.stopButton.boundingBox())!;
    await page.mouse.click(stop.x + stop.width / 2, stop.y + stop.height / 2);

    await expect.poll(() => toolbar.busy()).toBe("Wrapping up, then pausing");
    expect(await toolbar.offered()).toEqual([]);
    await page.waitForTimeout(500);
    expect(await toolbar.busy()).toBe("Wrapping up, then pausing");
    browser.releaseConfirmations();
    await expect(toolbar.continueButton).toBeEnabled();
    expect(await toolbar.busy()).toBeNull();
    recorder.end();
    await recorder.done;
  });
});
