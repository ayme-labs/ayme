import type { Page } from "@playwright/test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerCompiledPom } from "../page-objects/application";
import { callers, createAyme, createPage, type Ayme } from "../index";
import { errorText } from "./errors";
import { agentTools } from "../../testing/publication.testSupport";

// Runtime object seam: an agent's call through WebMCP is a `webmcp` Run,
// made here through the publication harness.

/** A Page Object whose actions press the page's buttons. */
class Form {
  constructor(readonly page: Page) {}
  async save() {
    await this.page.getByRole("button", { name: "Save" }).click();
  }
  async remove() {
    await this.page.getByRole("button", { name: "Delete" }).click();
  }
}
registerCompiledPom(Form, {
  className: "Form",
  members: [],
  tools: [
    { methodName: "save", toolName: "Form.save", parameters: [] },
    { methodName: "remove", toolName: "Form.remove", parameters: [] },
  ],
  components: [],
});

describe("WebMCP's Caller in Chromium", () => {
  let ayme: Ayme;
  let stop: () => void;

  beforeEach(async () => {
    document.body.innerHTML = "<main><button>Save</button></main>";
    ayme = createAyme({
      pageFactory: () => createPage({ actionTimeout: 500 }),
      pageObjects: [Form],
    });
    stop = ayme.start();
    await expect.poll(() => agentTools().names()).toContain("Form.save");
  });

  afterEach(() => {
    stop();
    document.body.innerHTML = "";
  });

  it("records an agent's WebMCP call as a webmcp Run, and a failed one as failed", async () => {
    const earlier = new Set(ayme.runs.list().map((run) => run.id));

    const saved = await agentTools().call("Form.save", {});
    const failure: unknown = await agentTools()
      .call("Form.remove", {})
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect(ayme.runs.list().filter((run) => !earlier.has(run.id))).toEqual([
      expect.objectContaining({
        tool: "Form.save",
        input: {},
        by: callers.webmcp,
        status: "succeeded",
        result: saved,
      }),
      expect.objectContaining({
        tool: "Form.remove",
        input: {},
        by: callers.webmcp,
        status: "failed",
        error: errorText(failure),
      }),
    ]);
  });
});
