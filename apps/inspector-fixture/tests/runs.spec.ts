import { AYME_COMMAND, expect, INSPECTOR, outline, test } from "./fixtures";
import { RUN_LIMIT } from "./session";
import { Inspector } from "@ayme-dev/inspector/testing";

// E2E: running tools from the panel in a Session's Inspector window, on the
// Session's Tab with the real ListPage Page Object. `ayme call` runs tools
// on the same Session, as its own Caller.

test("a Page Object Tool run from the panel shows in Runs as the Inspector's, with its Interactions", async ({
  inspector,
  listPage,
}) => {
  await (await inspector.tool("ListPage.addItem")).run({ text: "Milk" });

  const run = inspector.runs.latest("ListPage.addItem");
  await expect
    .poll(() => run.status(), { timeout: RUN_LIMIT })
    .toBe("Succeeded");
  await expect(listPage.items).toHaveText(["Milk"]);
  expect(await run.caller()).toEqual(INSPECTOR);
  // ListPage.addItem fills the new item's text, then presses Add item.
  await expect
    .poll(() => run.interactionList())
    .toEqual([
      { operation: "fill", target: "ListPage.newItemInput", value: '"Milk"' },
      { operation: "click", target: "ListPage.addItemButton" },
    ]);
});

test("hovering a run's Interaction highlights its element on the Session's page", async ({
  inspector,
  listPage,
}) => {
  await (await inspector.tool("ListPage.addItem")).run({ text: "Milk" });
  const run = inspector.runs.latest("ListPage.addItem");
  await expect
    .poll(() => run.status(), { timeout: RUN_LIMIT })
    .toBe("Succeeded");

  await expect
    .poll(() => run.interactionTarget(1).textContent())
    .toBe("ListPage.addItemButton");

  await run.interactionTarget(1).hover();

  // The dashed hover highlight.
  await expect.poll(outline(listPage.addItemButton)).toBe("dashed");
});

test("a call of ayme call shows in Runs under its Caller's name", async ({
  session,
  inspector,
  listPage,
}) => {
  await session.call("ListPage.addItem", { text: "Milk" });

  const run = inspector.runs.latest("ListPage.addItem");
  await expect
    .poll(() => run.status(), { timeout: RUN_LIMIT })
    .toBe("Succeeded");
  await expect(listPage.items).toHaveText(["Milk"]);
  expect(await run.caller()).toEqual({ text: AYME_COMMAND });
  expect(await run.arguments.textContent()).toBe('{"text":"Milk"}');
  await expect
    .poll(() => run.interactionList())
    .toEqual([
      { operation: "fill", target: "ListPage.newItemInput", value: '"Milk"' },
      { operation: "click", target: "ListPage.addItemButton" },
    ]);
});

test("a tool that fails on the page shows its error", async ({
  session,
  inspector,
  listPage,
}) => {
  // The tool's target is gone: the page no longer has its Add item button.
  await listPage.addItemButton.evaluate((button) => button.remove());
  const commandError = await session.failure("ListPage.addItem", {
    text: "Milk",
  });

  const addItem = await inspector.tool("ListPage.addItem");
  await addItem.run({ text: "Milk" });

  const run = inspector.runs.latest("ListPage.addItem");
  // The newest run of the tool is the command's until the panel's arrives.
  await expect.poll(() => run.caller()).toEqual(INSPECTOR);
  await expect.poll(() => run.earlierPage.count()).toBe(0);
  await expect.poll(() => run.status(), { timeout: RUN_LIMIT }).toBe("Failed");
  // The panel shows the error ayme call prints for the same call, below the
  // line ayme call starts with on why Playwright could not act. Its call log
  // varies with timing, so the error's first line is compared.
  expect(firstLine(await run.error.textContent())).toBe(
    timeoutLine(commandError)
  );
});

// The run card's and Runs' own choices, made with the mouse in the closed
// shadow root the window mounts in. None of them is a popup that could close
// before the press lands.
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

test("a rooted single instance is preselected and runs from the panel", async ({
  inspector,
  listPage,
}) => {
  await listPage.addItem("Milk");
  const card = await inspector.tool("ListItem.mark");

  await card.openArguments();
  await expect(card.items).toHaveCount(1);
  await expect(card.items).toHaveAttribute("aria-checked", "true");
  await card.run({ state: "todo" });

  await expect(listPage.items).toHaveAttribute("data-state", "todo");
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

/** The line of `text` that starts Playwright's TimeoutError. */
function timeoutLine(text: string) {
  return (
    text.split("\n").find((line) => line.startsWith("TimeoutError: ")) ?? ""
  );
}

function firstLine(text: string | null) {
  return (text ?? "").split("\n")[0]!;
}

test("Clear empties Runs in its window, the run after it is the only one shown, and the Session keeps both", async ({
  context,
  session,
  inspector,
}) => {
  await (await inspector.tool("ListPage.countItems")).runButton.click();
  await inspector.runs.showAll();
  await expect(inspector.runs.runs).toHaveCount(1);

  await inspector.runs.clear();
  await expect(inspector.runs.runs).toHaveCount(0);
  // Another tool, so the run Runs shows next is told apart from the cleared one.
  await (await inspector.tool("ListPage.addItem")).run({ text: "Milk" });

  await expect(inspector.runs.runs).toHaveCount(1);
  await expect(inspector.runs.runs).toHaveAttribute(
    "aria-label",
    "ListPage.addItem"
  );
  await expect
    .poll(() => inspector.runs.latest("ListPage.addItem").status(), {
      timeout: RUN_LIMIT,
    })
    .toBe("Succeeded");

  // Clear hides Runs from its own window only: a window opened afresh shows
  // the Session's Runs, newest first, the cleared one among them.
  const fresh = await context.newPage();
  await fresh.goto(session.inspectorAddress);
  const another = new Inspector(fresh);
  await another.open();
  await another.runs.showAll();
  await expect(another.runs.runs.nth(0)).toHaveAttribute(
    "aria-label",
    "ListPage.addItem"
  );
  await expect(another.runs.runs.nth(1)).toHaveAttribute(
    "aria-label",
    "ListPage.countItems"
  );
});

test("a run's result copies as ayme call answers it", async ({
  page,
  context,
  session,
  inspector,
  listPage,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await listPage.addItem("Milk");
  const answer = await session.call("ListPage.countItems");
  // Something else first, so a copy that never lands is told apart.
  await page.evaluate(() => navigator.clipboard.writeText("not copied"));
  await (await inspector.tool("ListPage.countItems")).runButton.click();
  const run = inspector.runs.latest("ListPage.countItems");
  await expect.poll(() => run.caller()).toEqual(INSPECTOR);
  await expect
    .poll(() => run.status(), { timeout: RUN_LIMIT })
    .toBe("Succeeded");

  await run.copyResultButton.click();

  // The write is asynchronous, so the clipboard is read until it lands. The
  // panel's "Copied" status clears again, so it is not waited for.
  await expect
    .poll(async () => {
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      try {
        return JSON.parse(copied) as unknown;
      } catch {
        return copied;
      }
    })
    .toEqual(answer);
});
