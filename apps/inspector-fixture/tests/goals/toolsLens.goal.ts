import { describe } from "@e2e-dev/web";
import { expect } from "e2e";

import {
  callAsAgent,
  INSPECTOR,
  testIn,
  confirmGoalRecordings,
} from "../e2e/fixtures";

// The goal-driven twin of ../toolsLens.e2e.ts: the same tests, with each
// action on the panel an agent goal.
//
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
  browser,
  agent,
  appView,
  inspector,
}) => {
  const liveTools = await appView.tools();

  await agent.act("show the {lens} lens", { params: { lens: "Tools" } });

  await expect
    .poll(async () =>
      Object.values(await inspector.navigator.tools.listed())
        .flat()
        .sort()
    )
    .toEqual(liveTools.map(({ name }) => name).sort());

  await confirmGoalRecordings(browser);
});

describe("connected to an agent", () => {
  connected(
    "each tool's page shows the description, schema and destructive mark an agent gets",
    async ({ browser, agent, appView, inspector, webMcp }) => {
      const liveTools = await appView.tools();
      // The Page Object Tools reach the agent as the runtime lists them; WebMCP
      // needs a description, so a tool without one is named by its action.
      const pageObjectTools = liveTools.filter(({ name }) =>
        name.startsWith("ListPage.")
      );
      expect(
        (await webMcp!.toolNames()).filter((name) =>
          name.startsWith("ListPage.")
        )
      ).toEqual(pageObjectTools.map(({ name }) => name));
      // WebMCP publishes every tool the runtime lists; this page has no Peek.
      await expect
        .poll(async () => (await webMcp!.toolNames()).sort())
        .toEqual(
          liveTools
            .filter(({ group }) => group !== "peek")
            .map(({ name }) => name)
            .sort()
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
      await agent.act("show the {lens} lens", {
        params: { lens: "Tools" },
      });

      for (const tool of liveTools) {
        await agent.act("select {tool} in the Tools lens", {
          params: { tool: tool.name },
        });
        await expect(await toolPage.title.front()).toHaveText(tool.name);
        // The section stays open from one tool to the next: the page keeps
        // its state when the tool changes.
        if (tool === liveTools[0]) await agent.act("open What the model sees");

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
        expect(
          await inspector.navigator.tools.markedDestructive(tool.name)
        ).toBe(destructive);
      }
      // The fixture's ListPage.clear is the one marked.
      expect(
        liveTools
          .filter(({ destructive }) => destructive)
          .map(({ name }) => name)
      ).toEqual(["ListPage.clear"]);

      await confirmGoalRecordings(browser);
    }
  );

  connected(
    "reading What the model sees leaves the agent's view of the page alone",
    async ({ agent, browser, page, inspector, webMcp }) => {
      const { modelSees } = inspector.detail.toolPage;
      // The agent receives the page.
      expect(await callAsAgent(webMcp!, "snapshot")).not.toHaveProperty(
        "isError"
      );

      // A toast appears, and then the panel reads What the model sees.
      await page.front();
      await browser.evaluate(() => {
        const toast = document.createElement("p");
        toast.setAttribute("role", "status");
        toast.textContent = "Saved";
        document.body.append(toast);
        return null;
      });
      await agent.act("open the {tool} tool in the Tools lens", {
        params: { tool: "ListPage.addItem" },
      });
      await agent.act("open What the model sees");
      await expect(await modelSees.definitions.front()).toHaveText(
        /^ListPage\b/
      );

      // The agent's next action changes nothing, and reports the toast as what
      // changed since it last received the page. Had the panel's read become
      // the agent's view, the toast would be missing from it.
      const result = await callAsAgent(webMcp!, "press_key", { key: "Shift" });
      expect(result).not.toHaveProperty("isError");
      expect(result).toHaveProperty(
        "changes_before",
        expect.stringContaining("Saved")
      );
      expect(result).not.toHaveProperty("changes");

      await confirmGoalRecordings(browser);
    }
  );
});

test("a Page Object tool's page shows its model's definition as snapshot returns it", async ({
  browser,
  agent,
  appView,
  inspector,
}) => {
  const definition = await appView.pomDefinitions("ListPage");
  const { toolPage } = inspector.detail;

  await agent.act("open the {tool} tool in the Tools lens", {
    params: { tool: "ListPage.addItem" },
  });
  await agent.act("open What the model sees");

  await expect
    .poll(() => toolPage.modelSees.definitionsText())
    .toBe(definition);

  await confirmGoalRecordings(browser);
});

describe("with WebMCP publication off", () => {
  unpublished(
    "the Tools lens still lists the live tools",
    async ({ browser, agent, appView, inspector }) => {
      const liveTools = await appView.tools();

      await agent.act("show the {lens} lens", {
        params: { lens: "Tools" },
      });

      await expect
        .poll(async () =>
          Object.values(await inspector.navigator.tools.listed())
            .flat()
            .sort()
        )
        .toEqual(liveTools.map(({ name }) => name).sort());

      await confirmGoalRecordings(browser);
    }
  );
});

test("a tool that can't run now shows dimmed with its reason, and Run gives the refusal", async ({
  browser,
  agent,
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

  await agent.act("open the {tool} tool in the Tools lens", {
    params: { tool: "ListPage.clear" },
  });
  const card = inspector.detail.runCard();

  // The tool's run card is dimmed and gives the reason; its row in the
  // Tools lens's list shows neither.
  await expect.poll(() => inspector.detail.cardOpacity()).toBe("0.6");
  await expect(await card.reason.front()).toHaveText(clear.reason!);
  await expect(await card.runButton.front()).toBeEnabled();
  await agent.act("run it");
  // The newest run of the tool is the app's until the panel's arrives.
  const run = inspector.runs.latest("ListPage.clear");
  await expect.poll(() => run.caller()).toEqual(INSPECTOR);
  await expect.poll(() => run.status()).toBe("Failed");
  await expect.poll(async () => (await run.read())?.error).toBe(refusal);

  await confirmGoalRecordings(browser);
});

describe("with the inspector option on", () => {
  withInspectorOption(
    "the page's own Peek lists under Peek tools, and its tool page reads it",
    async ({ browser, agent, appView, inspector, listPage }) => {
      const peeks = (await appView.tools())
        .filter(({ group }) => group === "peek")
        .map(({ name }) => name);
      // The fixture's Peek of its list.
      expect(peeks).toEqual(["peek.list"]);
      await listPage.addItem("Milk");

      await agent.act("show the {lens} lens", {
        params: { lens: "Tools" },
      });
      await expect
        .poll(
          async () => (await inspector.navigator.tools.listed())["Peek tools"]
        )
        .toEqual(peeks);
      await agent.act("open the {tool} tool in the Tools lens", {
        params: { tool: "peek.list" },
      });
      await agent.act("run it");

      const run = inspector.runs.latest("peek.list");
      await expect.poll(() => run.status()).toBe("Succeeded");
      await agent.act("open the Result of the latest {tool} run in Runs", {
        params: { tool: "peek.list" },
      });
      expect(JSON.parse((await run.resultText()) ?? "")).toEqual(
        await appView.run("peek.list")
      );

      await confirmGoalRecordings(browser);
    }
  );
});
