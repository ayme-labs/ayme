import { expect } from "e2e";

import { outline, testIn } from "./e2e/fixtures";

// E2E: the Model and Page lenses in a Session's Inspector window, on a
// fixture page whose Page Object has child Page Objects, a collection, and a
// child that is not on the page.

const test = testIn("/models.html");

test("the model list shows every Page Object Model the Session runs, including those not on the page", async ({
  page,
  inspector,
}) => {
  // The fixture's point: ArchiveDialog is described but not on the page.
  expect(await page.locator("#todo-archive").count()).toBe(0);

  await inspector.navigator.showLens("Model");

  // The models of the fixture's `ayme/page-objects.ts`, and the models their
  // members reach.
  await expect
    .poll(() => inspector.navigator.model.modelNames())
    .toEqual(["ListPage", "TodoItem", "TodoPage", "ArchiveDialog", "ListItem"]);
});

test("hovering a Page Object highlights it dashed on the page, and selecting it highlights it solid", async ({
  browser,
  page,
  inspector,
}) => {
  const secondItem = outline(
    page.locator("#todo-items > li").within((rows) => rows.nth(1)),
    browser
  );
  const object = inspector.navigator.page.object("TodoPage.items[1]");

  // The list can still be settling under a resting pointer, which then
  // hovers another row: hover again until it is this one.
  // Until the test's own timeout, as Playwright's `toPass()` without one.
  await expect
    .poll(
      async () => {
        await object.hover();
        return secondItem();
      },
      { timeout: 30_000 }
    )
    .toBe("dashed");
  await inspector.header.title.hover();
  await expect.poll(secondItem).toBe("none");

  await object.click();
  await inspector.header.title.hover();

  await expect.poll(secondItem).toBe("solid");
});

test("hovering a member highlights it dashed, beside the selected Page Object's solid highlight", async ({
  browser,
  page,
  inspector,
}) => {
  const item = outline(page.locator("#todo-items > li >> nth=1"), browser);
  const archiveButton = outline(
    page.locator("#todo-items > li >> nth=1 >> .todo-archive"),
    browser
  );
  await inspector.navigator.page.object("TodoPage.items[1]").click();

  await inspector.detail.model.member("archiveButton").hover();

  await expect.poll(archiveButton).toBe("dashed");
  await expect.poll(item).toBe("solid");
  await inspector.header.title.hover();
  await expect.poll(archiveButton).toBe("none");
  await expect.poll(item).toBe("solid");
});

test("clicking a simple child pins it: the page highlights it solid and the panel stays on its Page Object", async ({
  browser,
  page,
  inspector,
}) => {
  const input = outline(page.locator("#todo-new"), browser);
  const { model: detail } = inspector.detail;
  await inspector.navigator.page.object("TodoPage").click();

  await detail.member("newItemInput").click();
  await inspector.header.title.hover();

  await expect.poll(input).toBe("solid");
  await expect(await detail.title.front()).toHaveText("TodoPage: TodoPage");
  await expect.poll(() => detail.memberPinned("newItemInput")).toBe(true);
});

const broken = testIn("/models.html?broken");

broken(
  "the window says where each failure threw, with the sentence the Session's commands give",
  async ({ inspector }) => {
    const { page: tree } = inspector.navigator;
    const { model: detail } = inspector.detail;

    // A present predicate that threw: the row's "Not present" says why.
    await expect
      .poll(() =>
        tree.object("TodoPage.archiveDialog").getAttribute("aria-description")
      )
      .toBe(
        "Not present. ArchiveDialog at TodoPage.archiveDialog: its present predicate threw the dialog is broken on purpose."
      );

    // A getter that threw: the child says why, in place of its state.
    await tree.object("TodoPage").click();
    await expect
      .poll(() =>
        detail.member("addItemButton").getAttribute("aria-description")
      )
      .toBe(
        "locator · Not present. TodoPage.addItemButton: its getter threw the add button is broken on purpose."
      );

    // An available predicate that threw: its action says why it won't run.
    await tree.object("TodoPage.items[0]").click();
    await expect(
      await inspector.detail.runCard("archive").reason.front()
    ).toHaveText(
      "TodoPage.items[0].archive: its available predicate threw archiving is broken on purpose."
    );
  }
);
