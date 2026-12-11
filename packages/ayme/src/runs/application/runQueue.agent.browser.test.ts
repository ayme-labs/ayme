import type { Page } from "@playwright/test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAyme, createPage, type Ayme } from "../../index";
import { pageObjectCallerOf } from "../../runtime";
import { registerCompiledPom } from "../../page-objects/application";

// Runtime object seam, with an agent calling through a Session's door, which
// starts its Runs without `ayme.tools.run`: they take their turn on the same
// queue as the app's.

/** What the actions did, in order. */
let happened: string[] = [];
/** Ends the held action. */
let release: () => void = () => {};

/** A Page Object whose `hold` lasts until the test releases it. */
class Gate {
  constructor(readonly page: Page) {}
  async hold() {
    happened.push("hold started");
    await new Promise<void>((resolve) => (release = resolve));
    happened.push("hold ended");
  }
  async mark() {
    happened.push("mark");
  }
}
registerCompiledPom(Gate, {
  className: "Gate",
  members: [],
  tools: [
    { methodName: "hold", toolName: "Gate.hold", parameters: [] },
    { methodName: "mark", toolName: "Gate.mark", parameters: [] },
  ],
  components: [],
});

describe("an agent's Runs on the page's queue, in Chromium", () => {
  let ayme: Ayme;
  let stop: () => void;

  beforeEach(async () => {
    happened = [];
    ayme = createAyme({
      pageFactory: () => createPage(),
      pageObjects: [Gate],
    });
    stop = ayme.start();
    await expect
      .poll(() => ayme.tools.list().map(({ name }) => name))
      .toContain("Gate.hold");
  });

  afterEach(() => {
    release();
    stop();
  });

  it("starts the app's Run only once the agent's Run it waits behind has ended", async () => {
    const agent = pageObjectCallerOf(ayme, "ayme-command").run("Gate.hold", {});
    await expect.poll(() => happened).toEqual(["hold started"]);
    const app = ayme.tools.run("Gate.mark", {});

    // However long the agent's Run lasts, the app's waits its turn.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(happened).toEqual(["hold started"]);

    release();
    await Promise.all([agent, app]);
    expect(happened).toEqual(["hold started", "hold ended", "mark"]);
  });
});
