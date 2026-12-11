import type { Page } from "@playwright/test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerCompiledPom } from "../page-objects/application";
import {
  callers,
  createAyme,
  createPage,
  RuntimeStateError,
  type Ayme,
} from "../index";

/** A Page Object whose action presses the page's Save button. */
class Saver {
  constructor(readonly page: Page) {}
  async save() {
    await this.page.getByRole("button", { name: "Save" }).click();
  }
}
registerCompiledPom(Saver, {
  className: "Saver",
  members: [],
  tools: [{ methodName: "save", toolName: "Saver.save", parameters: [] }],
  components: [],
});

describe("Callers of ayme.tools.run in Chromium", () => {
  let ayme: Ayme;
  let stop: () => void;

  beforeEach(async () => {
    document.body.innerHTML = "<main><button>Save</button></main>";
    let saves = 0;
    document.querySelector("button")!.addEventListener("click", () => {
      saves += 1;
      document
        .querySelector("main")!
        .insertAdjacentHTML("beforeend", `<p>Saved ${saves}</p>`);
    });
    ayme = createAyme({
      pageFactory: () => createPage(),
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
    expect(document.body.textContent).not.toContain("Saved");
  });

  it("runs as the app by default, and as the Caller a Run names", async () => {
    await ayme.tools.run("Saver.save", {});
    await ayme.tools.run("Saver.save", {}, { by: "support-assistant" });

    expect(ayme.runs.list().slice(-2)).toEqual([
      expect.objectContaining({ tool: "Saver.save", by: callers.app }),
      expect.objectContaining({ tool: "Saver.save", by: "support-assistant" }),
    ]);
    expect(document.body.textContent).toContain("Saved 2");
  });

  it("runs as a built-in Caller named by its constant", async () => {
    await expect(
      ayme.tools.run("Saver.save", {}, { by: callers.inspector })
    ).resolves.toMatchObject({ settled: true });
    expect(document.body.textContent).toContain("Saved 1");
  });
});
