import { describe } from "@e2e-dev/web";
import { expect } from "e2e";

import { callAsAgent, INSPECTOR, testIn } from "./e2e/fixtures";

// E2E: the panel shows the page's live tools as the runtime lists them, and a
// Page Object Tool as an agent gets it through WebMCP. The expected values
// come from the page's runtime and the agent, never from the panel.

const test = testIn();
const connected = testIn("/", { connected: true });
const unpublished = testIn("/unpublished.html");
// The session's inspector option turns the page's Peeks on; the other
// fixture pages mount the panel themselves.
const withInspectorOption = testIn("/session.html");

test("the Tools lens lists every live tool of the page", async ({
  appView,
  inspector,
}) => {
  const liveTools = await appView.tools();

  await inspector.navigator.showLens("Tools");

  await expect
    .poll(async () =>
      Object.values(await inspector.navigator.tools.listed())
        .flat()
        .sort()
    )
    .toEqual(liveTools.map(({ name }) => name).sort());
});

describe("connected to an agent", () => {
  connected(
    "each tool's page shows the description, schema and destructive mark an agent gets",
    async ({ appView, inspector, webMcp }) => {
      const liveTools = await appView.tools();
      // The Page Object Tools reach the agent as the runtime lists them; WebMCP
      // needs a description, so a tool without one is named by its action.
      const pageObjectTools = liveTools.filter(({ name }) =>
        name.startsWith("ListPage.")
      );
      for (const {
        name,
        agentDescription,
        inputSchema,
        destructive,
      } of pageObjectTools)
        expect(await webMcp!.tool(name)).toEqual({
          name,
          description: agentDescription ?? `Run ${name.split(".").at(-1)}.`,
          inputSchema,
          ...(destructive && { annotations: { consequentialHint: true } }),
        });
      const { toolPage } = inspector.detail;
      await inspector.navigator.showLens("Tools");

      for (const tool of liveTools) {
        await inspector.navigator.tools.tool(tool.name).click();
        await expect(await toolPage.title.front()).toHaveText(tool.name);
        await toolPage.modelSees.open();

        await expect
          .poll(() => toolPage.descriptionText())
          .toBe(tool.agentDescription ?? "");
        expect(await toolPage.modelSees.schemaValue(tool.name)).toEqual(
          tool.inputSchema
        );
        const destructive = tool.destructive === true;
        expect(await toolPage.destructiveMark.count()).toBe(
          destructive ? 1 : 0
        );
      }
      // The fixture's ListPage.clear is the one marked.
      expect(
        liveTools
          .filter(({ destructive }) => destructive)
          .map(({ name }) => name)
      ).toEqual(["ListPage.clear"]);
    }
  );

  connected(
    "reading What the model sees leaves the agent's view of the page alone",
    async ({ browser, page, inspector, webMcp }) => {
      const { modelSees } = inspector.detail.toolPage;
      await inspector.tool("ListPage.addItem");
      await modelSees.open();
      await expect(await modelSees.definitions.front()).toHaveText(
        /^ListPage\b/
      );

      // A toast appears, then the agent's first action changes nothing.
      // Had the panel's read been recorded as a page observation, it
      // would be the agent's "before" and the toast would count as the
      // action's change.
      await page.front();
      await browser.evaluate(() => {
        const toast = document.createElement("p");
        toast.setAttribute("role", "status");
        toast.textContent = "Saved";
        document.body.append(toast);
        return null;
      });
      const result = await callAsAgent(webMcp!, "ListPage.countItems");

      expect(result).not.toHaveProperty("changes");
    }
  );
});

test("a Page Object tool's page shows its model's definition as snapshot returns it", async ({
  appView,
  inspector,
}) => {
  const definition = await appView.pomDefinitions("ListPage");
  const { toolPage } = inspector.detail;

  await inspector.tool("ListPage.addItem");
  await toolPage.modelSees.open();

  await expect
    .poll(() => toolPage.modelSees.definitionsText())
    .toBe(definition);
});

describe("with WebMCP publication off", () => {
  unpublished(
    "the Tools lens lists the live tools, but not the Custom and Browser Tools",
    async ({ appView, inspector }) => {
      // With WebMCP off the panel leaves out the Custom and Browser Tools.
      // The runtime's Agent tools list with them, but for page_objects, which
      // lists with the Page Object Tools.
      const shown = (await appView.tools())
        .filter(
          ({ group, name }) =>
            group === "pageObject" ||
            group === "peek" ||
            name === "page_objects"
        )
        .map(({ name }) => name);

      await inspector.navigator.showLens("Tools");

      await expect
        .poll(async () =>
          Object.values(await inspector.navigator.tools.listed())
            .flat()
            .sort()
        )
        .toEqual(shown.sort());
    }
  );
});

test("a tool that can't run now shows dimmed with its reason, and Run gives the refusal", async ({
  appView,
  inspector,
}) => {
  const clear = (await appView.tools()).find(
    ({ name }) => name === "ListPage.clear"
  )!;
  // The fixture's list starts empty, so its ListPage.clear has nothing to
  // clear.
  expect(clear.available).toBe(false);
  // Asked before the panel runs it: the app's own run is a Run too.
  const refusal = await appView.refusal("ListPage.clear");

  const card = await inspector.tool("ListPage.clear");

  // The tool's run card is dimmed and gives the reason; its row in the
  // Tools lens's list shows neither.
  await expect.poll(() => inspector.detail.cardOpacity()).toBe("0.6");
  await expect(await card.reason.front()).toHaveText(clear.reason!);
  await expect(await card.runButton.front()).toBeEnabled();
  await card.runButton.click();
  // The newest run of the tool is the app's until the panel's arrives.
  const run = inspector.runs.latest("ListPage.clear");
  await expect.poll(() => run.caller()).toEqual(INSPECTOR);
  await expect.poll(() => run.status()).toBe("Failed");
  await expect.poll(async () => (await run.read())?.error).toBe(refusal);
});

describe("with the inspector option on", () => {
  withInspectorOption(
    "the page's own Peek lists under Peek Tools, and its tool page reads it",
    async ({ appView, inspector, listPage }) => {
      const peeks = (await appView.tools())
        .filter(({ group }) => group === "peek")
        .map(({ name }) => name);
      // Only /session.html's runtime registers a Peek: its list's.
      expect(peeks).toEqual(["peek.list"]);
      await listPage.addItem("Milk");

      await inspector.navigator.showLens("Tools");
      await expect
        .poll(
          async () => (await inspector.navigator.tools.listed())["Peek Tools"]
        )
        .toEqual(peeks);
      await (await inspector.tool("peek.list")).runButton.click();

      const run = inspector.runs.latest("peek.list");
      await expect.poll(() => run.status()).toBe("Succeeded");
      expect(JSON.parse((await run.resultText()) ?? "")).toEqual(
        await appView.run("peek.list")
      );
    }
  );
});
