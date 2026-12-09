import { describe } from "@e2e-dev/web";
import { expect } from "e2e";

import {
  callAsAgent,
  INSPECTOR,
  testIn,
  confirmGoalRecordings,
} from "../e2e/fixtures";
import { panelAttributes, panelLook, panelTexts } from "../e2e/panel";
import type { Tab } from "../e2e/tab";

// The goal suite's tests of the Tools lens: each action on the panel is an
// agent goal, and each check reads the panel with locators.
//
// E2E: the panel shows the page's live tools as the runtime lists them, and a
// Page Object Tool as an agent gets it through WebMCP. The expected values
// come from the page's runtime and the agent, never from the panel.

const test = testIn();
const connected = testIn("/", { connected: true });
// The session's inspector option turns the page's Peeks on; the other
// fixture pages mount the panel themselves.
const withInspectorOption = testIn("/session.html");

/** How the Tools lens labels its groups. */
const toolGroupLabels = [
  "Page Object Tools",
  "Peek Tools",
  "Custom Tools",
  "Browser Tools",
];
/** The buttons of one of the Tools lens's groups, each named by its tool. */
const groupButtons = (page: Tab, label: string) =>
  page.on((screen) =>
    screen
      .getByRole("complementary", "ayme")
      .getByRole("navigation", "Navigator")
      .getByRole("list", label)
      .getByRole("button")
  );
/** A tool's page in the detail pane: an article named after the tool, not a Structure node's. */
const toolPage = (page: Tab) =>
  page.on((screen) =>
    screen
      .getByRole("complementary", "ayme")
      .getByRole("region", "Selected")
      .getByRole("article", { name: /^(?!Structure node$)/ })
  );
/** What the model sees of the selected detail, as CSS for `panelTexts`. */
const inModelSees =
  'section[aria-label="Selected"] section[aria-label="What the model sees"]';
/** The newest top-level run of a tool in Runs, as CSS. */
const latestRun = (tool: string) =>
  `[aria-label="Runs timeline"] > li:nth-child(1 of [aria-label=${JSON.stringify(tool)}])`;
/**
 * A run's status mark, under the CSS of its run, on a run that shows its own
 * card: the Page Object read no run without one.
 */
const statusOf = (run: string) =>
  `${run}:has(> * > [data-run-card]) [role="img"]:is([aria-label="Running"], [aria-label="Succeeded"], [aria-label="Failed"])`;

test("the Tools lens lists every live tool of the page", async ({
  browser,
  agent,
  appView,
  page,
}) => {
  const liveTools = await appView.tools();

  await agent.act("show the {lens} lens", { params: { lens: "Tools" } });

  // The tools every group lists, by the names of their buttons.
  await expect
    .poll(async () => {
      const listed: string[] = [];
      for (const label of toolGroupLabels) {
        const buttons = groupButtons(page, label);
        for (let index = 0; index < (await buttons.count()); index += 1)
          listed.push(
            (await buttons
              .within((all) => all.nth(index))
              .getAttribute("aria-label")) ?? ""
          );
      }
      return listed.sort();
    })
    .toEqual(liveTools.map(({ name }) => name).sort());

  await confirmGoalRecordings(browser);
});

describe("connected to an agent", () => {
  connected(
    "each tool's page shows the description, schema and destructive mark an agent gets",
    async ({ browser, agent, appView, page, webMcp }) => {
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
      // The paragraph directly in the tool's page: the cards hold paragraphs
      // too.
      const description = page.css("article[data-tool-page] > p");
      // The mark beside the tool's name; the run card has a mark of its own.
      const destructiveMark = page.css(
        "article[data-tool-page] > div:first-child > [data-destructive-mark]"
      );
      await agent.act("show the {lens} lens", {
        params: { lens: "Tools" },
      });

      for (const tool of liveTools) {
        await agent.act("select {tool} in the Tools lens", {
          params: { tool: tool.name },
        });
        await expect(
          await toolPage(page)
            .within((article) => article.getByRole("heading", { level: 2 }))
            .front()
        ).toHaveText(tool.name);
        // The section stays open from one tool to the next: the page keeps
        // its state when the tool changes.
        if (tool === liveTools[0]) await agent.act("open What the model sees");

        await expect
          .poll(async () =>
            (await description.count())
              ? ((await description.textContent()) ?? "")
              : ""
          )
          .toBe(tool.agentDescription ?? "");
        // The input schema block, waited for as Playwright's `textContent()`
        // waits, then parsed.
        const schema = `${inModelSees} pre[aria-label=${JSON.stringify(`${tool.name} input schema`)}]`;
        await expect
          .poll(async () => (await panelTexts(page, schema))[0] ?? null)
          .not.toBeNull();
        expect(JSON.parse((await panelTexts(page, schema))[0] ?? "")).toEqual(
          tool.inputSchema
        );
        const destructive = tool.destructive === true;
        expect(await destructiveMark.count()).toBe(destructive ? 1 : 0);
        // The tool's row in the Tools lens is described as Destructive: its
        // accessible description, which Chromium reads from `aria-description`.
        const row = page.on((screen) =>
          screen
            .getByRole("complementary", "ayme")
            .getByRole("navigation", "Navigator")
            .getByRole("button", tool.name)
        );
        if (destructive)
          await expect(await row.front()).toHaveAttribute(
            "aria-description",
            "Destructive"
          );
        else
          await expect(await row.front()).not.toHaveAttribute(
            "aria-description"
          );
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
    async ({ agent, browser, page, webMcp }) => {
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
      await expect(
        await toolPage(page)
          .within((article) =>
            article
              .getByRole("region", "What the model sees")
              .getByLabel("Page object definitions")
          )
          .front()
      ).toHaveText(/^ListPage\b/);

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
  page,
}) => {
  const definition = await appView.pomDefinitions("ListPage");

  await agent.act("open the {tool} tool in the Tools lens", {
    params: { tool: "ListPage.addItem" },
  });
  await agent.act("open What the model sees");

  // The definitions' text, line by line as the panel shows it.
  await expect
    .poll(
      async () =>
        (
          await panelTexts(
            page,
            `${inModelSees} pre[aria-label="Page object definitions"]`
          )
        )[0] ?? null
    )
    .toBe(definition);

  await confirmGoalRecordings(browser);
});

test("a tool that can't run now shows dimmed with its reason, and Run gives the refusal", async ({
  browser,
  agent,
  appView,
  page,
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
  // The detail view's only run card.
  const card = page.on((screen) =>
    screen
      .getByRole("complementary", "ayme")
      .getByRole("region", "Selected")
      .getByRole("form")
  );

  // The tool's run card is dimmed and gives the reason; its row in the
  // Tools lens's list shows neither. e2e has no CSS matcher, so the card's
  // opacity is read in the panel.
  await expect
    .poll(
      async () =>
        (
          await panelLook(page, 'section[aria-label="Selected"] form', [
            "opacity",
          ])
        )?.opacity
    )
    .toBe("0.6");
  await expect(
    await card
      // e2e's Role type leaves out `note`, which its engine matches.
      .within((form) =>
        form.getByRole("note" as never, "Why it is unavailable")
      )
      .front()
  ).toHaveText(clear.reason!);
  await expect(
    await card.within((form) => form.getByRole("button", "Run")).front()
  ).toBeEnabled();
  await agent.act("run it");
  // The newest run of the tool is the app's until the panel's arrives.
  const run = latestRun("ListPage.clear");
  await expect
    .poll(
      async () =>
        (
          await panelAttributes(
            page,
            `${run} > * > [data-run-card] [title^="Run by "]`,
            ["role", "aria-label"]
          )
        )[0]
    )
    .toEqual({ role: "img", "aria-label": INSPECTOR.icon });
  await expect
    .poll(
      async () =>
        (await panelAttributes(page, statusOf(run), ["aria-label"]))[0]?.[
          "aria-label"
        ]
    )
    .toBe("Failed");
  // Its error, in its own card.
  await expect
    .poll(
      async () =>
        (
          await panelTexts(
            page,
            `${run} > * > [data-run-card] [role="note"][aria-label="Error"]`
          )
        )[0]
    )
    .toBe(refusal);

  await confirmGoalRecordings(browser);
});

describe("with the inspector option on", () => {
  withInspectorOption(
    "the page's own Peek lists under Peek tools, and its tool page reads it",
    async ({ browser, agent, appView, page }) => {
      const peeks = (await appView.tools())
        .filter(({ group }) => group === "peek")
        .map(({ name }) => name);
      // The fixture's Peek of its list.
      expect(peeks).toEqual(["peek.list"]);
      // The page's own New item field, the one in main, and Add item.
      await page
        .on((screen) =>
          screen.getByRole("main").getByRole("textbox", "New item")
        )
        .fill("Milk");
      await page.on((screen) => screen.getByRole("button", "Add item")).click();

      await agent.act("show the {lens} lens", {
        params: { lens: "Tools" },
      });
      // The tools the Peek group lists, by the names of its buttons.
      const peekButtons = groupButtons(page, "Peek Tools");
      await expect
        .poll(async () => {
          const names: string[] = [];
          for (let index = 0; index < (await peekButtons.count()); index += 1)
            names.push(
              (await peekButtons
                .within((all) => all.nth(index))
                .getAttribute("aria-label")) ?? ""
            );
          return names.length > 0 ? names : undefined;
        })
        .toEqual(peeks);
      await agent.act("open the {tool} tool in the Tools lens", {
        params: { tool: "peek.list" },
      });
      await agent.act("run it");

      const run = latestRun("peek.list");
      await expect
        .poll(
          async () =>
            (await panelAttributes(page, statusOf(run), ["aria-label"]))[0]?.[
              "aria-label"
            ]
        )
        .toBe("Succeeded");
      await agent.act("open the Result of the latest {tool} run in Runs", {
        params: { tool: "peek.list" },
      });
      // Its result as Runs shows it, in its own card.
      const [result] = await panelTexts(
        page,
        `${run} > * > [data-run-card] figure[aria-label="Result"]`
      );
      expect(JSON.parse(result ?? "")).toEqual(await appView.run("peek.list"));

      await confirmGoalRecordings(browser);
    }
  );
});
