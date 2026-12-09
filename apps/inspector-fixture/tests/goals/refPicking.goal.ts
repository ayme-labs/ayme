import { expect } from "e2e";

import { testIn, confirmGoalRecordings, INSPECTOR } from "../e2e/fixtures";
import { panelAttributes } from "../e2e/panel";

// The goal suite's tests of picking a ref: each action on the panel is an
// agent goal, and each check reads the panel with locators.
//
// E2E: picking a ref by pointing at the fixture page, with the real ListPage
// Page Object and the ayme runtime. The run card is the single-element
// Browser Tools' own view.

const test = testIn();

test("a ref picked by clicking the page is the element the tool acts on", async ({
  browser,
  appView,
  agent,
  page,
}) => {
  // The fixture page's New item field: the one in main, not fill_form's.
  const newItemInput = page.on((screen) =>
    screen.getByRole("main").getByRole("textbox", "New item")
  );
  await agent.act("open the {tool} tool in the Tools lens", {
    params: { tool: "fill" },
  });
  // The ref chosen, as the target field's chooser in the run card shows it.
  const chooser = page.on((screen) =>
    screen
      .getByRole("complementary", "ayme")
      .getByRole("region", "Selected")
      .getByRole("form")
      .getByRole("button", "target")
  );

  await agent.act("start picking the {field} element on the page", {
    params: { field: "target" },
  });
  // The page picks too once the request reaches it, after the panel shows
  // picking: the field's crosshair cursor, as the page computes it.
  await expect
    .poll(async () => {
      await page.front();
      return page.browser.evaluate(
        () =>
          getComputedStyle(document.querySelector("main label input")!).cursor
      );
    })
    .toBe("crosshair");
  await newItemInput.click();
  await expect
    .poll(async () => {
      const text = await chooser.textContent();
      return text === "Choose an element" ? undefined : (text ?? undefined);
    })
    .toMatch(/textbox "New item"$/);
  await agent.act("run it with the text {text}", {
    params: { text: "Milk" },
  });

  await expect(await newItemInput.front()).toHaveValue("Milk");

  // The panel's own run, on the element picked: who started the newest fill
  // run in Runs, by the caller mark of its own card.
  const callerMark =
    '[aria-label="Runs timeline"] > li:nth-child(1 of [aria-label="fill"]) > * > [data-run-card] [title^="Run by "]';
  await expect
    .poll(
      async () =>
        (await panelAttributes(page, callerMark, ["role", "aria-label"]))[0]
    )
    .toEqual({ role: "img", "aria-label": INSPECTOR.icon });
  const { tool, input } = (await appView.runs()).at(-1)!;
  expect(tool).toBe("fill");
  expect(input).toEqual({
    target: await appView.ref('textbox "New item"'),
    text: "Milk",
  });

  await confirmGoalRecordings(browser);
});
