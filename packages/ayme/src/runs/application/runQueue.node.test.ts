import type { Page } from "@playwright/test";
import { SETTLED_PAGE_QUIET_MS } from "@ayme-dev/core/structural-observation";
import { describe, expect, it } from "vitest";

import { observePageObjects } from "../../internal";
import { callers } from "../../shared";
import {
  agentCall,
  callerOf,
  compiled,
  hostOn,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

// A Node Host's Runs start through `ayme.tools.run`; their order shows on the
// page.

useChromium();

/** Within the Settled Page's quiet window, so an action's settle waits for it. */
const SAVE_DELAY_MS = 100;

/** A Page Object whose actions press the page's Save button. */
const Saver = compiled(
  class Saver {
    constructor(readonly page: Page) {}
    async save() {
      await this.page.getByRole("button", { name: "Save" }).click();
    }
    async missing() {
      await this.page
        .getByRole("button", { name: "Missing" })
        .click({ timeout: 500 });
    }
    async saveThenFail() {
      await this.save();
      throw new Error("Failed after clicking.");
    }
  },
  {
    className: "Saver",
    members: [],
    tools: ["save", "missing", "saveThenFail"].map((methodName) => ({
      methodName,
      toolName: `Saver.${methodName}`,
      description: `Run ${methodName}.`,
      parameters: [],
    })),
    components: [],
  }
);

// Each click saves a moment later. A click while a save is still pending
// leaves "Overlap" on the page: a Run acted before the one before it had
// settled.
const savingPage = `<main><button>Save</button></main><script>
  let pending = 0;
  let saves = 0;
  const main = document.querySelector("main");
  main.querySelector("button").addEventListener("click", () => {
    if (pending) main.insertAdjacentHTML("beforeend", "<p>Overlap</p>");
    pending += 1;
    setTimeout(() => {
      pending -= 1;
      saves += 1;
      main.insertAdjacentHTML("beforeend", "<p>Saved " + saves + "</p>");
    }, ${SAVE_DELAY_MS});
  });
</script>`;

describe("one Run at a time per page", () => {
  async function saving(): Promise<{ page: Page; ayme: NodeHost }> {
    const page = await pageShowing(savingPage);
    const ayme = await hostOn(page, [Saver]);
    // Saver has no root: its tools are available once a read has seen it.
    await observePageObjects(ayme);
    return { page, ayme };
  }
  const text = (page: Page) => page.locator("main").textContent();

  it("runs two Runs started at once by different Callers one after the other", async () => {
    const { page, ayme } = await saving();

    await Promise.all([
      ayme.tools.run("Saver.save", {}, { by: callers.inspector }),
      ayme.tools.run("Saver.save", {}, { by: "support-assistant" }),
    ]);

    expect(await text(page)).not.toContain("Overlap");
    expect(await text(page)).toContain("Saved 2");
  });

  it("runs an agent's call and the Inspector window's Run started at once one after the other", async () => {
    const { page, ayme } = await saving();

    // Both read the page first, as a Session's callers do.
    await Promise.all([
      agentCall(ayme, "Saver.save", {}),
      callerOf(ayme, callers.inspector).run("Saver.save", {}),
    ]);

    expect(await text(page)).not.toContain("Overlap");
    expect(await text(page)).toContain("Saved 2");
  });

  it("runs an agent's call and the app's Run started at once one after the other", async () => {
    const { page, ayme } = await saving();

    await Promise.all([
      agentCall(ayme, "Saver.save", {}),
      ayme.tools.run("Saver.save", {}),
    ]);

    expect(await text(page)).not.toContain("Overlap");
    expect(await text(page)).toContain("Saved 2");
  });

  it("has a read started during an action wait for it, with no settle wait of its own", async () => {
    const { page: saverPage, ayme } = await saving();
    let actionDoneAt = 0;
    const action = ayme.tools.run("Saver.save", {}).then(() => {
      actionDoneAt = performance.now();
    });
    await ayme.tools.run("page_objects", {});
    const readDoneAt = performance.now();
    const actionDoneBeforeRead = actionDoneAt > 0;
    const after = await text(saverPage);
    await action;

    // The read waited for the action: it answered after it.
    expect(actionDoneBeforeRead).toBe(true);
    expect(after).toContain("Saved 1");
    // A settle wait of its own would last at least the quiet window.
    expect(readDoneAt - actionDoneAt).toBeLessThan(SETTLED_PAGE_QUIET_MS);
  });

  it("releases the queue after a failing Run", async () => {
    const { page, ayme } = await saving();

    const [failed, next] = await Promise.allSettled([
      ayme.tools.run("Saver.missing", {}),
      ayme.tools.run("Saver.save", {}),
    ]);

    expect(failed.status).toBe("rejected");
    expect(next.status).toBe("fulfilled");
    expect(await text(page)).toContain("Saved 1");
  });

  it("has a Run started during a failing action wait for the page to settle", async () => {
    const { page, ayme } = await saving();
    let readStarted = false;
    const failing = ayme.tools.run("Saver.saveThenFail", {});
    const read = ayme.tools.run("page_objects", {}).then(async () => {
      readStarted = true;
      return text(page);
    });

    const [failed, after] = await Promise.allSettled([failing, read]);

    expect(failed.status).toBe("rejected");
    expect(readStarted).toBe(true);
    expect(after).toMatchObject({
      status: "fulfilled",
      value: expect.stringContaining("Saved 1"),
    });
  });
});
