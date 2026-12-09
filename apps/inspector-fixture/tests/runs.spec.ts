import { AppView } from "./appView";
import { expect, INSPECTOR, outline, test, type Agent } from "./fixtures";

// E2E: running tools from the panel, on the fixture page with the real
// ListPage Page Object and the ayme runtime. The app runs tools through its
// runtime, and an agent calls Page Object Tools through WebMCP.

test("a Page Object Tool run from the panel shows in Runs as the Inspector's, with its Interactions", async ({
  inspector,
}) => {
  await (await inspector.tool("ListPage.addItem")).run({ text: "Milk" });

  const run = inspector.runs.latest("ListPage.addItem");
  await expect.poll(() => run.status()).toBe("Succeeded");
  expect(await run.caller()).toEqual(INSPECTOR);
  // ListPage.addItem fills the new item's text, then presses Add item.
  await expect
    .poll(() => run.interactionList())
    .toEqual([
      { operation: "fill", target: "ListPage.newItemInput", value: '"Milk"' },
      { operation: "click", target: "ListPage.addItemButton" },
    ]);
});

test("hovering a run's Interaction highlights its element on the page", async ({
  inspector,
  listPage,
}) => {
  await (await inspector.tool("ListPage.addItem")).run({ text: "Milk" });
  const run = inspector.runs.latest("ListPage.addItem");
  await expect.poll(() => run.status()).toBe("Succeeded");

  await expect
    .poll(() => run.interactionTarget(1).textContent())
    .toBe("ListPage.addItemButton");

  await run.interactionTarget(1).hover();

  // The dashed hover highlight.
  await expect.poll(outline(listPage.addItemButton)).toBe("dashed");
});

test.describe("connected to an agent", () => {
  test.use({ connected: true });

  test("an agent's call through WebMCP shows in Runs as the agent's", async ({
    agent,
    inspector,
  }) => {
    await agent!.call("ListPage.addItem", { text: "Milk" });

    const run = inspector.runs.latest("ListPage.addItem");
    await expect.poll(() => run.status()).toBe("Succeeded");
    expect(await run.caller()).toEqual({
      icon: "Run by an agent through WebMCP",
    });
    expect(await run.arguments.textContent()).toBe('{"text":"Milk"}');
    await expect
      .poll(() => run.interactionList())
      .toEqual([
        { operation: "fill", target: "ListPage.newItemInput", value: '"Milk"' },
        { operation: "click", target: "ListPage.addItemButton" },
      ]);
  });

  test("a tool that fails on the page shows its error", async ({
    agent,
    inspector,
    listPage,
  }) => {
    // The tool's target is gone: the page no longer has its Add item button.
    await listPage.addItemButton.evaluate((button) => button.remove());
    const agentError = await agentFailure(agent!, "ListPage.addItem", {
      text: "Milk",
    });

    const addItem = await inspector.tool("ListPage.addItem");
    await addItem.run({ text: "Milk" });

    const run = inspector.runs.latest("ListPage.addItem");
    // The newest run of the tool is the agent's until the panel's arrives.
    await expect.poll(() => run.caller()).toEqual(INSPECTOR);
    await expect.poll(() => run.earlierPage.count()).toBe(0);
    await expect.poll(() => run.status()).toBe("Failed");
    // The panel shows the error an agent gets for the same call. Its call
    // log varies with timing, so the first line is compared.
    expect(firstLine(await run.error.textContent())).toBe(
      firstLine(agentError)
    );
  });
});

// The run card's and Runs' own choices, made with the mouse in the closed
// shadow root the Inspector mounts in. None of them is a popup that could
// close before the press lands.
test("a collection action runs on the item and choice picked with the mouse", async ({
  inspector,
  listPage,
}) => {
  await listPage.addItem("Milk");
  await listPage.addItem("Eggs");
  const mark = await inspector.tool("ListItem.mark");

  await mark.pickItem("Eggs");
  await mark.jsonSwitch.click();
  await mark.formSwitch.click();
  // "done" is the field's first choice, which it shows before any pick.
  await mark.field("state").selectOption({ label: "todo" });
  await mark.runButton.click();

  await expect(listPage.items.filter({ hasText: "Eggs" })).toHaveAttribute(
    "data-state",
    "todo"
  );
  await expect(listPage.items.filter({ hasText: "Milk" })).not.toHaveAttribute(
    "data-state"
  );
});

test("Runs switches between the selection's runs and all runs with the mouse", async ({
  inspector,
}) => {
  await (await inspector.tool("ListPage.countItems")).runButton.click();
  await inspector.navigator.item("ListPage.addItem").click();
  await expect(inspector.runs.runs).toHaveCount(0);

  await inspector.runs.showAll();
  await expect
    .poll(() => inspector.runs.latest("ListPage.countItems").caller())
    .toEqual(INSPECTOR);

  await inspector.runs.showSelection();
  await expect(inspector.runs.runs).toHaveCount(0);
});

// The fixture stubs the Goal Loop's decision (clear the list, then judge the
// goal met), so this covers the panel's run, not the model's judgement.
test("goal runs from the panel and shows in Runs with the Runs its steps executed and its Handover result", async ({
  inspector,
  listPage,
}) => {
  await listPage.addItem("Milk");

  const pursueGoal = await inspector.tool("goal");
  await pursueGoal.run({ goal: "Empty the list", maxSteps: 3 });

  const run = inspector.runs.latest("goal");
  await expect.poll(() => run.status()).toBe("Succeeded");
  expect(await run.caller()).toEqual(INSPECTOR);
  // Its one step cleared the list: a child Run, whose click is its own.
  expect(await run.childTools()).toEqual(["ListPage.clear"]);
  await expect
    .poll(() => run.child("ListPage.clear").interactionList())
    .toEqual([{ operation: "click", target: "ListPage.clearButton" }]);
  await expect(listPage.items).toHaveCount(0);
  expect(await run.resultText()).toContain('"reason": "done"');
});

test.describe("with WebMCP publication off", () => {
  test.use({ fixturePath: "/unpublished.html" });

  test("a Page Object tool runs from the panel", async ({
    inspector,
    listPage,
  }) => {
    await (await inspector.tool("ListPage.addItem")).run({ text: "Milk" });

    await expect(listPage.items.filter({ hasText: "Milk" })).toHaveCount(1);
    await expect
      .poll(() => inspector.runs.latest("ListPage.addItem").status())
      .toBe("Succeeded");
  });
});

test("page_objects runs from the panel and shows its result", async ({
  inspector,
}) => {
  const pageObjects = await inspector.tool("page_objects");
  await pageObjects.runButton.click();

  const run = inspector.runs.latest("page_objects");
  await expect.poll(() => run.status()).toBe("Succeeded");
  await run.resultToggle.click();
  await expect(run.result).toContainText("ListPage");
});

/** The failure text an agent gets calling a tool through WebMCP. */
async function agentFailure(agent: Agent, name: string, input: object) {
  const { text, isError } = await agent.call(name, { ...input });
  if (!isError)
    throw new Error(`Expected ${name} to fail through WebMCP: ${text}`);
  return text;
}

function firstLine(text: string | null) {
  return (text ?? "").split("\n")[0]!;
}

test("Clear empties Runs, and the run after it is the only one shown", async ({
  page,
  inspector,
}) => {
  await (await inspector.tool("ListPage.countItems")).runButton.click();
  await inspector.runs.showAll();
  await expect(inspector.runs.runs).toHaveCount(1);

  await inspector.runs.clear();
  await expect(inspector.runs.runs).toHaveCount(0);
  // Another tool, so the run Runs shows next is told apart from the cleared one.
  await (await inspector.tool("page_objects")).runButton.click();

  const app = new AppView(page);
  await expect
    .poll(async () => (await app.runs()).map(({ tool }) => tool))
    .toEqual(["ListPage.countItems", "page_objects"]);
  const newest = (await app.runs()).at(-1)!;
  await expect(inspector.runs.runs).toHaveCount(1);
  await expect(inspector.runs.runs).toHaveAttribute("aria-label", newest.tool);
  await expect
    .poll(() => inspector.runs.latest(newest.tool).status())
    .toBe("Succeeded");
});

test("a run's result copies as the page's Run log has it", async ({
  page,
  context,
  inspector,
  listPage,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await listPage.addItem("Milk");
  // The clipboard is the focused document's: the Inspector's, in front from
  // here on, which is the app's own page in the inline placement.
  const panelPage = inspector.panel.page();
  await panelPage.bringToFront();
  // Something else first, so a copy that never lands is told apart.
  await panelPage.evaluate(() => navigator.clipboard.writeText("not copied"));
  await (await inspector.tool("ListPage.countItems")).runButton.click();
  const run = inspector.runs.latest("ListPage.countItems");
  await expect.poll(() => run.status()).toBe("Succeeded");
  const logged = (await new AppView(page).runs()).at(-1)!;

  await run.copyResultButton.click();

  // The write is asynchronous, so the clipboard is read until it lands. The
  // panel's "Copied" status clears again, so it is not waited for.
  await expect
    .poll(async () => {
      const copied = await panelPage.evaluate(() =>
        navigator.clipboard.readText()
      );
      try {
        return JSON.parse(copied) as unknown;
      } catch {
        return copied;
      }
    })
    .toEqual(logged.result);
});
