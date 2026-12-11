import type { Page } from "@playwright/test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAyme, createPage, type Ayme } from "../../index";
import { registerCompiledPom } from "../../page-objects/application";
import { agentTools } from "../../../testing/publication.testSupport";

// Runtime object seam, with an agent calling through WebMCP (a `webmcp` Run,
// through the publication harness): its Runs take their turn on the same
// queue as the app's.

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

describe("WebMCP Runs on the page's queue, in Chromium", () => {
  let ayme: Ayme;
  let stop: () => void;

  beforeEach(async () => {
    // Each click saves a moment later, within the Settled Page's quiet
    // window. A click while a save is still pending leaves "Overlap".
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
      }, 100);
    });
    ayme = createAyme({
      pageFactory: () => createPage(),
      pageObjects: [Saver],
    });
    stop = ayme.start();
    await expect.poll(() => agentTools().names()).toContain("Saver.save");
  });

  afterEach(() => {
    stop();
    document.body.innerHTML = "";
  });

  it("runs an agent's WebMCP call and the app's Run started at once one after the other", async () => {
    await Promise.all([
      agentTools().call("Saver.save", {}),
      ayme.tools.run("Saver.save", {}),
    ]);

    expect(document.body.textContent).not.toContain("Overlap");
    expect(document.body.textContent).toContain("Saved 2");
  });
});
