import type { Page } from "@playwright/test";
import { beforeEach, describe, expect, it } from "vitest";

import { observePageObjects } from "../internal";
import { callers, RuntimeStateError } from ".";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../testing/nodeHost.testSupport";

useChromium();

/** A Page Object whose action presses the page's Save button. */
class Saver {
  constructor(readonly page: Page) {}
  async save() {
    await this.page.getByRole("button", { name: "Save" }).click();
  }
}
compiled(Saver, {
  className: "Saver",
  members: [],
  tools: [{ methodName: "save", toolName: "Saver.save", parameters: [] }],
  components: [],
});

describe("Callers of a Node Host's ayme.tools.run", () => {
  let page: Page;
  let ayme: NodeHost;
  const text = () => page.locator("main").textContent();

  beforeEach(async () => {
    page = await pageShowing(`<main><button>Save</button></main><script>
      let saves = 0;
      document.querySelector("button").addEventListener("click", () => {
        saves += 1;
        document.querySelector("main").insertAdjacentHTML("beforeend", "<p>Saved " + saves + "</p>");
      });
    </script>`);
    ayme = await hostOn(page, [Saver]);
    await observePageObjects(ayme);
  });

  it("exports the built-in Caller names", () => {
    expect(callers).toEqual({
      app: "app",
      webmcp: "webmcp",
      inspector: "inspector",
    });
  });

  it("rejects an empty Caller name with an ayme error and runs nothing", async () => {
    await expect(ayme.tools.run("Saver.save", {}, { by: "" })).rejects.toThrow(
      RuntimeStateError
    );
    expect(await text()).not.toContain("Saved");
  });

  it("runs as the app by default, and as the Caller a Run names", async () => {
    await ayme.tools.run("Saver.save", {});
    await ayme.tools.run("Saver.save", {}, { by: "support-assistant" });

    expect(ayme.runs.list().slice(-2)).toEqual([
      expect.objectContaining({ tool: "Saver.save", by: callers.app }),
      expect.objectContaining({ tool: "Saver.save", by: "support-assistant" }),
    ]);
    expect(await text()).toContain("Saved 2");
  });

  it("runs as a built-in Caller named by its constant", async () => {
    await expect(
      ayme.tools.run("Saver.save", {}, { by: callers.inspector })
    ).resolves.toMatchObject({ settled: true });
    expect(await text()).toContain("Saved 1");
  });
});
