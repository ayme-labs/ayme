import type { Page } from "@playwright/test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { registerCompiledPom } from "../../page-objects/application";
import { callers, createAyme, createPage, type Ayme } from "../../index";

// Runtime object seam: Runs start through `ayme.tools.run`; their order shows
// on the page.

/** Within the Settled Page's quiet window, so an action's settle waits for it. */
const SAVE_DELAY_MS = 100;

/** A Page Object whose actions press the page's Save button. */
class Saver {
  constructor(readonly page: Page) {}
  async save() {
    await this.page.getByRole("button", { name: "Save" }).click();
  }
  async missing() {
    await this.page.getByRole("button", { name: "Missing" }).click();
  }
  async saveThenFail() {
    await this.save();
    throw new Error("Failed after clicking.");
  }
}
registerCompiledPom(Saver, {
  className: "Saver",
  members: [],
  tools: ["save", "missing", "saveThenFail"].map((methodName) => ({
    methodName,
    toolName: `Saver.${methodName}`,
    description: `Run ${methodName}.`,
    parameters: [],
  })),
  components: [],
});

describe("one Run at a time per page, in Chromium", () => {
  let ayme: Ayme;
  let stop: () => void;

  beforeEach(async () => {
    // Each click saves a moment later. A click while a save is still pending
    // leaves "Overlap" on the page: a Run acted before the one before it had
    // settled.
    document.body.innerHTML = "<main><button>Save</button></main>";
    let pending = 0;
    let saves = 0;
    const main = document.querySelector("main")!;
    main.querySelector("button")!.addEventListener("click", () => {
      if (pending) main.insertAdjacentHTML("beforeend", "<p>Overlap</p>");
      pending += 1;
      setTimeout(() => {
        pending -= 1;
        saves += 1;
        main.insertAdjacentHTML("beforeend", `<p>Saved ${saves}</p>`);
      }, SAVE_DELAY_MS);
    });
    ayme = createAyme({
      pageFactory: () => createPage({ actionTimeout: 500 }),
      pageObjects: [Saver],
    });
    stop = ayme.start();
    await expect
      .poll(() => ayme.tools.list().map(({ name }) => name))
      .toContain("Saver.save");
  });

  afterEach(() => {
    stop();
    document.body.innerHTML = "";
  });

  /** The page's text once `read` has answered. */
  const textAfter = (read: Promise<unknown>) =>
    read.then(() => document.body.textContent);

  it("runs two Runs started at once by different Callers one after the other", async () => {
    await Promise.all([
      ayme.tools.run("Saver.save", {}, { by: callers.inspector }),
      ayme.tools.run("Saver.save", {}, { by: "support-assistant" }),
    ]);

    expect(document.body.textContent).not.toContain("Overlap");
    expect(document.body.textContent).toContain("Saved 2");
  });

  it("has a read started during an action wait for it, with no settle wait of its own", async () => {
    let actionDoneAt = 0;
    const action = ayme.tools.run("Saver.save", {}).then(() => {
      actionDoneAt = performance.now();
    });
    const text = await textAfter(ayme.tools.run("page_objects", {}));
    const readDoneAt = performance.now();
    await action;

    expect(text).toContain("Saved 1");
    // A settle wait lasts at least the quiet window (250 ms).
    expect(readDoneAt - actionDoneAt).toBeLessThan(200);
  });

  it("releases the queue after a failing Run", async () => {
    const [failed, next] = await Promise.allSettled([
      ayme.tools.run("Saver.missing", {}),
      ayme.tools.run("Saver.save", {}),
    ]);

    expect(failed.status).toBe("rejected");
    expect(next.status).toBe("fulfilled");
    expect(document.body.textContent).toContain("Saved 1");
  });

  it("has a Run started during a failing action wait for the page to settle", async () => {
    const [failed, text] = await Promise.allSettled([
      ayme.tools.run("Saver.saveThenFail", {}),
      textAfter(ayme.tools.run("page_objects", {})),
    ]);

    expect(failed.status).toBe("rejected");
    expect(text).toMatchObject({
      status: "fulfilled",
      value: expect.stringContaining("Saved 1"),
    });
  });
});
