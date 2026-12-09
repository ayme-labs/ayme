import { describe } from "@e2e-dev/web";
import { expect } from "e2e";

import {
  INSPECTOR,
  reloadFixture,
  testIn,
  confirmGoalRecordings,
} from "../e2e/fixtures";
import { panelAttributes, panelTexts } from "../e2e/panel";
import type { Tab } from "../e2e/tab";

// The goal suite's tests of running tools: each action on the panel is an
// agent goal, and each check reads the panel with locators.
//
// E2E: running tools from the panel, on the fixture page with the real
// ListPage Page Object and the ayme runtime. The app runs Browser Tools
// through its runtime, and an agent calls Page Object Tools through WebMCP.

const test = testIn();

// Runs reads its runs through the Inspector's test hook, by CSS: the parts
// that tell runs apart (a list's own items, a run's own card) have no role
// or name.

/** The newest top-level run of a tool in Runs, as CSS. */
const latestRun = (tool: string) =>
  `[aria-label="Runs timeline"] > li:nth-child(1 of [aria-label=${JSON.stringify(tool)}])`;
/** A run's own card, under the CSS of its run: a child run's card sits deeper, in the Child runs list. */
const cardOf = (run: string) => `${run} > * > [data-run-card]`;
/** A run's status mark, under the CSS of its run. */
const status =
  '[role="img"]:is([aria-label="Running"], [aria-label="Succeeded"], [aria-label="Failed"])';
/** The runs Runs shows, newest first. */
const timeline = (page: Tab) => page.css('[aria-label="Runs timeline"] > li');
/** The fixture page's list items. */
const items = (page: Tab) =>
  page.on((screen) => screen.getByRole("list", "Items").getByRole("listitem"));
/** The fixture page's New item field: the one in main, not fill_form's. */
const newItemInput = (page: Tab) =>
  page.on((screen) =>
    screen.getByRole("main").getByRole("textbox", "New item")
  );
const addItemButton = (page: Tab) =>
  page.on((screen) => screen.getByRole("button", "Add item"));

test("a non-POM target keeps its accessible name after clicking removes it and after reload", async ({
  agent,
  appView,
  browser,
  page,
}) => {
  await page.front();
  await browser.evaluate(() => {
    const button = document.createElement("button");
    button.textContent = "Dismiss notice";
    button.addEventListener("click", () => button.remove());
    document.querySelector("main")!.append(button);
    return null;
  });
  const ref = await appView.ref('button "Dismiss notice"');
  await agent.act("show all runs in Runs");
  await appView.run("click", { target: ref });
  const card = cardOf(latestRun("click"));
  // Its card's toggle: what the run ran, on what.
  const toggle = `${card} button[aria-expanded]`;
  await expect
    .poll(async () => (await panelTexts(page, toggle))[0])
    .toContain('button "Dismiss notice"');
  // Its card shows no arguments and no Interactions.
  expect(await panelTexts(page, card)).toHaveLength(1);
  expect(
    (await panelTexts(page, `${card} figure[aria-label="Arguments"]`))[0] ??
      null
  ).toBeNull();
  expect(
    await panelTexts(page, `${card} ol[aria-label="Interactions"] > li`)
  ).toEqual([]);
  // The toggle marks its target gone from the page.
  await expect
    .poll(
      async () =>
        (
          await panelAttributes(
            page,
            `${card} > button[aria-expanded] [title^="Not available to highlight:"]`,
            ["data-gone"]
          )
        )[0]?.["data-gone"] === "true"
    )
    .toBe(true);
  await reloadFixture(page, "/");
  await expect
    .poll(async () => (await panelTexts(page, toggle))[0])
    .toContain('button "Dismiss notice"');

  await confirmGoalRecordings(browser);
});

test("a Page Object Tool run from the panel shows in Runs as the Inspector's, with its Interactions", async ({
  browser,
  agent,
  page,
}) => {
  await agent.act("open the {tool} tool in the Tools lens", {
    params: { tool: "ListPage.addItem" },
  });
  await agent.act("run it with the text {text}", {
    params: { text: "Milk" },
  });

  const run = latestRun("ListPage.addItem");
  await expect
    .poll(
      async () =>
        (await panelAttributes(page, `${run} ${status}`, ["aria-label"]))[0]?.[
          "aria-label"
        ]
    )
    .toBe("Succeeded");
  expect(
    (
      await panelAttributes(page, `${cardOf(run)} [title^="Run by "]`, [
        "role",
        "aria-label",
      ])
    )[0]
  ).toEqual({ role: "img", "aria-label": INSPECTOR.icon });
  // ListPage.addItem fills the new item's text, then presses Add item.
  // Its own Interactions, each its operation, its target and its value, if
  // any.
  const interaction = `${cardOf(run)} ol[aria-label="Interactions"] > li`;
  await expect
    .poll(async () => {
      const interactions = [];
      const count = (await panelTexts(page, interaction)).length;
      for (let nth = 1; nth <= count; nth += 1) {
        const [operation = "", value] = await panelTexts(
          page,
          `${interaction}:nth-child(${nth}) > span`
        );
        const [target = ""] = await panelTexts(
          page,
          `${interaction}:nth-child(${nth}) button`
        );
        interactions.push({
          operation,
          target,
          ...(value === undefined ? {} : { value }),
        });
      }
      return interactions;
    })
    .toEqual([
      {
        operation: "fill",
        target: "ListPage.newItemInput",
        value: '"Milk"',
      },
      { operation: "click", target: "ListPage.addItemButton" },
    ]);
  // The tool acted on the page.
  await expect(
    await items(page)
      .within((items) => items.filter({ hasText: "Milk" }))
      .front()
  ).toHaveCount(1);

  await confirmGoalRecordings(browser);
});

test("a Custom Tool runs from the panel and shows in Runs", async ({
  browser,
  agent,
  appView,
  page,
}) => {
  // The Add item button's ref, as snapshot gives it.
  const ref = await appView.ref('button "Add item"');

  await agent.act("open the {tool} tool in the Tools lens", {
    params: { tool: "mark_element" },
  });
  await agent.act("choose {ref} as its ref element and run it", {
    params: { ref },
  });

  await expect(await addItemButton(page).front()).toHaveAttribute(
    "data-marked"
  );
  const run = latestRun("mark_element");
  await expect
    .poll(
      async () =>
        (await panelAttributes(page, `${run} ${status}`, ["aria-label"]))[0]?.[
          "aria-label"
        ]
    )
    .toBe("Succeeded");
  expect(
    (
      await panelAttributes(page, `${cardOf(run)} [title^="Run by "]`, [
        "role",
        "aria-label",
      ])
    )[0]
  ).toEqual({ role: "img", "aria-label": INSPECTOR.icon });

  await confirmGoalRecordings(browser);
});

// The run card's and Runs' own choices, made with the mouse in the closed
// shadow root the Inspector mounts in. None of them is a popup that could
// close before the press lands.
test("a collection action runs on the item and choice picked with the mouse", async ({
  browser,
  agent,
  page,
}) => {
  for (const text of ["Milk", "Eggs"]) {
    await newItemInput(page).fill(text);
    await addItemButton(page).click();
  }
  await agent.act("open the {tool} tool in the Tools lens", {
    params: { tool: "ListItem.mark" },
  });

  await agent.act("select the {item} item with the mouse", {
    params: { item: "Eggs" },
  });
  // "done" is the field's first choice, which it shows before any pick.
  await agent.act("set the state to {state} with the mouse", {
    params: { state: "todo" },
  });
  await agent.act("run it");

  const item = (text: string) =>
    items(page).within((items) => items.filter({ hasText: text }));
  await expect(await item("Eggs").front()).toHaveAttribute(
    "data-state",
    "todo"
  );
  await expect(await item("Milk").front()).not.toHaveAttribute("data-state");

  await confirmGoalRecordings(browser);
});

// The fixture stubs the Goal Loop's decision (clear the list, then judge
// the goal met), so this covers the panel's run, not the model's
// judgement.
test("goal runs from the panel and shows in Runs with the Runs its steps executed and its Handover result", async ({
  browser,
  agent,
  page,
}) => {
  await newItemInput(page).fill("Milk");
  await addItemButton(page).click();

  await agent.act("open the {tool} tool in the Tools lens", {
    params: { tool: "goal" },
  });
  await agent.act("run it with the goal {goal} and at most {maxSteps} steps", {
    params: { goal: "Empty the list", maxSteps: 3 },
  });

  const run = latestRun("goal");
  await expect
    .poll(
      async () =>
        (await panelAttributes(page, `${run} ${status}`, ["aria-label"]))[0]?.[
          "aria-label"
        ]
    )
    .toBe("Succeeded");
  expect(
    (
      await panelAttributes(page, `${cardOf(run)} [title^="Run by "]`, [
        "role",
        "aria-label",
      ])
    )[0]
  ).toEqual({ role: "img", "aria-label": INSPECTOR.icon });
  // Its one step cleared the list: a child Run, whose click is its own. Its
  // own Child runs list sits in the run's content, beside its card.
  expect(
    (
      await panelAttributes(
        page,
        `${run} > * > ol[aria-label="Child runs"] > li`,
        ["aria-label"]
      )
    ).map((child) => child["aria-label"])
  ).toEqual(["ListPage.clear"]);
  // The newest child run of ListPage.clear among the runs this one started.
  const child = `${run} > * > ol[aria-label="Child runs"] > li:nth-last-child(1 of [aria-label="ListPage.clear"])`;
  // Its own Interactions, each its operation, its target and its value, if
  // any.
  const interaction = `${cardOf(child)} ol[aria-label="Interactions"] > li`;
  await expect
    .poll(async () => {
      const interactions = [];
      const count = (await panelTexts(page, interaction)).length;
      for (let nth = 1; nth <= count; nth += 1) {
        const [operation = "", value] = await panelTexts(
          page,
          `${interaction}:nth-child(${nth}) > span`
        );
        const [target = ""] = await panelTexts(
          page,
          `${interaction}:nth-child(${nth}) button`
        );
        interactions.push({
          operation,
          target,
          ...(value === undefined ? {} : { value }),
        });
      }
      return interactions;
    })
    .toEqual([{ operation: "click", target: "ListPage.clearButton" }]);
  await expect(await items(page).front()).toHaveCount(0);
  await agent.act("open the Result of the latest {tool} run in Runs", {
    params: { tool: "goal" },
  });
  // Its result as Runs shows it.
  expect(
    (await panelTexts(page, `${cardOf(run)} figure[aria-label="Result"]`))[0] ??
      null
  ).toContain('"reason": "done"');

  await confirmGoalRecordings(browser);
});

test("Clear empties Runs, and the run after it is the only one shown", async ({
  browser,
  agent,
  appView,
  page,
}) => {
  await agent.act("open the {tool} tool in the Tools lens", {
    params: { tool: "ListPage.countItems" },
  });
  await agent.act("run it");
  await agent.act("show all runs in Runs");
  await expect(await timeline(page).front()).toHaveCount(1);

  await agent.act("clear Runs");
  await expect(await timeline(page).front()).toHaveCount(0);
  // Another tool, so the run Runs shows next is told apart from the
  // cleared one.
  await agent.act("open the {tool} tool in the Tools lens", {
    params: { tool: "page_objects" },
  });
  await agent.act("run it");

  await expect
    .poll(async () => (await appView.runs()).map(({ tool }) => tool))
    .toEqual(["ListPage.countItems", "page_objects"]);
  const newest = (await appView.runs()).at(-1)!;
  await expect(await timeline(page).front()).toHaveCount(1);
  await expect(await timeline(page).front()).toHaveAttribute(
    "aria-label",
    newest.tool
  );
  await expect
    .poll(
      async () =>
        (
          await panelAttributes(page, `${latestRun(newest.tool)} ${status}`, [
            "aria-label",
          ])
        )[0]?.["aria-label"]
    )
    .toBe("Succeeded");

  await confirmGoalRecordings(browser);
});

test("press_key presses the key the page receives", async ({
  browser,
  agent,
  page,
}) => {
  await agent.act("open the {tool} tool in the Tools lens", {
    params: { tool: "press_key" },
  });

  // The fixture writes the function key it receives into the New item
  // field; two keys, so a run that always presses the same one fails.
  for (const key of ["F4", "F7"]) {
    await agent.act("set the key to {key}", { params: { key } });
    await agent.act("run it");
    await expect(await newItemInput(page).front()).toHaveValue(key);
  }

  await confirmGoalRecordings(browser);
});

test("the fill_form editor fills only the fields still changed after an undo", async ({
  browser,
  agent,
  appView,
  page,
}) => {
  await agent.act("open the {tool} tool in the Tools lens", {
    params: { tool: "fill_form" },
  });

  await agent.act("set {field} to {value} in the form", {
    params: { field: "New item", value: "Milk" },
  });
  await agent.act("check {field} in the form", {
    params: { field: "Urgent" },
  });
  await agent.act("undo the change to {field}", {
    params: { field: "New item" },
  });
  await agent.act("run it");

  const run = latestRun("fill_form");
  await expect
    .poll(
      async () =>
        (await panelAttributes(page, `${run} ${status}`, ["aria-label"]))[0]?.[
          "aria-label"
        ]
    )
    .toBe("Succeeded");
  const { input } = (await appView.runs()).at(-1)!;
  expect(
    (input as { fields: { name: string }[] }).fields.map(({ name }) => name)
  ).toEqual(["Urgent"]);
  await expect(
    await page
      .on((screen) => screen.getByRole("main").getByRole("checkbox", "Urgent"))
      .front()
  ).toBeChecked();
  await expect(await newItemInput(page).front()).toHaveValue("");

  await confirmGoalRecordings(browser);
});

test("generate_locator offers the locator of each target in each group", async ({
  browser,
  agent,
  appView,
  page,
}) => {
  const groups = [
    [
      await appView.ref('button "Add item"'),
      await appView.ref('textbox "New item"'),
    ],
    [await appView.ref('button "Clear"')],
  ];
  await agent.act("open the {tool} tool in the Tools lens", {
    params: { tool: "generate_locator" },
  });
  // The locator a run gave a target, in one group of the run card's groups.
  const groupLocator = (group: number, ref: string) =>
    page.on((screen) =>
      screen
        .getByRole("complementary", "ayme")
        .getByRole("region", "Selected")
        .getByRole("form")
        .getByRole("list", "Locator groups")
        .getByRole("listitem", `Group ${group}`)
        .getByLabel(`Locator for ${ref}`)
    );

  await agent.act("add {targets} to group {group} from its tree", {
    params: { targets: groups[0]!, group: 1 },
  });
  await agent.act("add a group");
  await agent.act("add {targets} to group {group} from its tree", {
    params: { targets: groups[1]!, group: 2 },
  });
  await agent.act("run it");

  // The panel submitted these groups and no others.
  await expect
    .poll(
      async () =>
        (
          await panelAttributes(
            page,
            `${latestRun("generate_locator")} ${status}`,
            ["aria-label"]
          )
        )[0]?.["aria-label"]
    )
    .toBe("Succeeded");
  const submitted = (await appView.runs()).at(-1)!;
  expect(submitted.tool).toBe("generate_locator");
  expect(submitted.input).toEqual({
    groups: groups.map((targets) => ({ targets })),
  });
  // The result of the panel's own run: a second run would replace what the card shows.
  const expected = submitted.result as {
    groups: { locators: { target: string; locator: string }[] }[];
  };
  for (const [index, group] of expected.groups.entries())
    for (const { target, locator } of group.locators)
      await expect(await groupLocator(index + 1, target).front()).toHaveText(
        locator
      );

  await confirmGoalRecordings(browser);
});

const connected = testIn("/", { connected: true });

describe("connected to an agent", () => {
  connected(
    "an agent's call through WebMCP shows in Runs as the agent's",
    async ({ webMcp, page }) => {
      await webMcp!.call("ListPage.addItem", { text: "Milk" });

      const run = latestRun("ListPage.addItem");
      await expect
        .poll(
          async () =>
            (
              await panelAttributes(page, `${run} ${status}`, ["aria-label"])
            )[0]?.["aria-label"]
        )
        .toBe("Succeeded");
      expect(
        (
          await panelAttributes(page, `${cardOf(run)} [title^="Run by "]`, [
            "role",
            "aria-label",
          ])
        )[0]
      ).toEqual({
        role: "img",
        "aria-label": "Run by an agent through WebMCP",
      });
      expect(
        (
          await panelTexts(
            page,
            `${cardOf(run)} figure[aria-label="Arguments"]`
          )
        )[0]
      ).toBe('{"text":"Milk"}');
      // Its own Interactions, each its operation, its target and its value, if
      // any.
      const interaction = `${cardOf(run)} ol[aria-label="Interactions"] > li`;
      await expect
        .poll(async () => {
          const interactions = [];
          const count = (await panelTexts(page, interaction)).length;
          for (let nth = 1; nth <= count; nth += 1) {
            const [operation = "", value] = await panelTexts(
              page,
              `${interaction}:nth-child(${nth}) > span`
            );
            const [target = ""] = await panelTexts(
              page,
              `${interaction}:nth-child(${nth}) button`
            );
            interactions.push({
              operation,
              target,
              ...(value === undefined ? {} : { value }),
            });
          }
          return interactions;
        })
        .toEqual([
          {
            operation: "fill",
            target: "ListPage.newItemInput",
            value: '"Milk"',
          },
          { operation: "click", target: "ListPage.addItemButton" },
        ]);
    }
  );

  connected(
    "a tool that fails on the page shows its error",
    async ({ browser, agent, webMcp, page }) => {
      // The tool's target is gone: the page no longer has its Add item button.
      await page.front();
      await page.browser.evaluate(() => {
        [...document.querySelectorAll("main button")]
          .find((button) => button.textContent?.trim() === "Add item")
          ?.remove();
        return null;
      });
      // The failure text an agent gets calling the tool through WebMCP.
      const { text: agentError, isError } = await webMcp!.call(
        "ListPage.addItem",
        { text: "Milk" }
      );
      if (!isError)
        throw new Error(
          `Expected ListPage.addItem to fail through WebMCP: ${agentError}`
        );

      await agent.act("open the {tool} tool in the Tools lens", {
        params: { tool: "ListPage.addItem" },
      });
      await agent.act("run it with the text {text}", {
        params: { text: "Milk" },
      });

      const run = latestRun("ListPage.addItem");
      // The newest run of the tool is the agent's until the panel's arrives.
      await expect
        .poll(
          async () =>
            (
              await panelAttributes(page, `${cardOf(run)} [title^="Run by "]`, [
                "role",
                "aria-label",
              ])
            )[0]
        )
        .toEqual({ role: "img", "aria-label": INSPECTOR.icon });
      // Whether its card says it ran before the page last loaded; nothing
      // while the card is not there.
      await expect
        .poll(async () => {
          const texts = await panelTexts(page, `${cardOf(run)} *`);
          return texts.length === 0
            ? undefined
            : texts.some((text) => text === "Earlier page");
        })
        .toBe(false);
      await expect
        .poll(
          async () =>
            (
              await panelAttributes(page, `${run} ${status}`, ["aria-label"])
            )[0]?.["aria-label"]
        )
        .toBe("Failed");
      // The panel shows the error an agent gets for the same call. Its call
      // log varies with timing, so the first line is compared.
      // The error shows just after the status: wait for it, as Playwright's
      // `textContent()` waits for the element.
      await expect
        .poll(
          async () =>
            (
              (
                await panelTexts(
                  page,
                  `${cardOf(run)} [role="note"][aria-label="Error"]`
                )
              )[0] ?? ""
            ).split("\n")[0]
        )
        .toBe(agentError.split("\n")[0]);

      await confirmGoalRecordings(browser);
    }
  );
});

const unpublished = testIn("/unpublished.html");
describe("with WebMCP publication off", () => {
  unpublished(
    "a Page Object tool runs from the panel",
    async ({ browser, agent, page }) => {
      await agent.act("open the {tool} tool in the Tools lens", {
        params: { tool: "ListPage.addItem" },
      });
      await agent.act("run it with the text {text}", {
        params: { text: "Milk" },
      });

      await expect(
        await items(page)
          .within((items) => items.filter({ hasText: "Milk" }))
          .front()
      ).toHaveCount(1);
      const run = latestRun("ListPage.addItem");
      await expect
        .poll(
          async () =>
            (
              await panelAttributes(page, `${run} ${status}`, ["aria-label"])
            )[0]?.["aria-label"]
        )
        .toBe("Succeeded");

      await confirmGoalRecordings(browser);
    }
  );

  unpublished(
    "a Custom Tool runs from the panel",
    async ({ browser, agent, page }) => {
      // The Add item button's ref, from snapshot run in the panel.
      await agent.act("open the {tool} tool in the Tools lens", {
        params: { tool: "snapshot" },
      });
      await agent.act("run it");
      const run = latestRun("snapshot");
      await expect
        .poll(
          async () =>
            (
              await panelAttributes(page, `${run} ${status}`, ["aria-label"])
            )[0]?.["aria-label"]
        )
        .toBe("Succeeded");
      await agent.act("open the Result of the latest {tool} run in Runs", {
        params: { tool: "snapshot" },
      });
      // Its result as Runs shows it.
      const structure =
        (
          await panelTexts(page, `${cardOf(run)} figure[aria-label="Result"]`)
        )[0] ?? "";
      const ref = /(e\d+) button "Add item"/.exec(structure)?.[1];
      if (!ref) throw new Error(`No Add item button in:\n${structure}`);

      await agent.act("open the {tool} tool in the Tools lens", {
        params: { tool: "mark_element" },
      });
      await agent.act("choose {ref} as its ref element and run it", {
        params: { ref },
      });

      await expect(await addItemButton(page).front()).toHaveAttribute(
        "data-marked"
      );
      await expect
        .poll(
          async () =>
            (
              await panelAttributes(
                page,
                `${latestRun("mark_element")} ${status}`,
                ["aria-label"]
              )
            )[0]?.["aria-label"]
        )
        .toBe("Succeeded");

      await confirmGoalRecordings(browser);
    }
  );

  unpublished(
    "snapshot runs from the panel and shows its result",
    async ({ browser, agent, page }) => {
      await agent.act("open the {tool} tool in the Tools lens", {
        params: { tool: "snapshot" },
      });
      await agent.act("run it");

      const run = latestRun("snapshot");
      await expect
        .poll(
          async () =>
            (
              await panelAttributes(page, `${run} ${status}`, ["aria-label"])
            )[0]?.["aria-label"]
        )
        .toBe("Succeeded");
      await agent.act("open the Result of the latest {tool} run in Runs", {
        params: { tool: "snapshot" },
      });
      // Its result as Runs shows it.
      await expect
        .poll(
          async () =>
            (
              await panelTexts(
                page,
                `${cardOf(run)} figure[aria-label="Result"]`
              )
            )[0]
        )
        .toContain('"structure"');

      await confirmGoalRecordings(browser);
    }
  );
});
