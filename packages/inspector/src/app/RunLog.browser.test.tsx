import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";

import type { RegisteredPomTool } from "@ayme-dev/ayme";
import type { InspectorPageObject } from "@ayme-dev/ayme/inspector";

import { forest, node } from "../../testing/structure/projected";
import { startedAyme, type PageFixture } from "../../testing/tools/startedAyme";
import { renderInspector } from "./renderInspector";
import { Inspector } from "../../testing";

// Component tests: Runs reading the page's Run log, with fixture Runs by
// several Callers, driven through the Inspector POM on playwright-lite. The
// runtime is replaced by a stand-in session whose Run log the test fills,
// and which records the panel's own runs there for the Caller they name.
const save: RegisteredPomTool = {
  rooted: false,
  className: "Editor",
  methodName: "save",
  name: "Editor.save",
  authorDescription: "Save the editor.",
  agentDescription: "Save the editor.",
  inputSchema: { type: "object" },
  parameters: [],
};
const editor: InspectorPageObject = {
  id: "Editor",
  manifest: {
    className: "Editor",
    members: [{ memberName: "saveButton", kind: "locator", access: "field" }],
    components: [],
    tools: [
      {
        methodName: save.methodName,
        toolName: save.name,
        description: save.authorDescription,
        parameters: save.parameters,
      },
    ],
  },
  memberObservations: [],
  presentPaths: [""],
  rootMemberPaths: [],
  tools: [save],
};

function registerEditor() {
  startedAyme.setRegistry({ pageObjects: [editor] });
  startedAyme.tools.list.mockReturnValue([
    {
      name: save.name,
      authorDescription: save.authorDescription,
      agentDescription: save.agentDescription,
      inputSchema: save.inputSchema,
      group: "pageObject",
      className: save.className,
      available: true,
    },
  ]);
}

const page = createPage();
const inspector = new Inspector(
  page,
  page.locator("[data-ayme-inspector-root]")
);
const unmounts: (() => void)[] = [];
// The page as the look gives it, which a test may change.
let pageFixture: PageFixture;
const setTargets = (targets: PageFixture["targets"]) => {
  pageFixture = { ...pageFixture, targets };
  startedAyme.setPage(pageFixture);
};

beforeEach(() => {
  pageFixture = {
    projected: forest(
      node(
        { ref: "e1", role: "main" },
        node({ ref: "e2", role: "button", name: "Save" })
      )
    ),
    elementsByRef: new Map(),
  };
  startedAyme.setPage(pageFixture);
});

function renderApp() {
  const host = document.createElement("div");
  document.body.append(host);
  const unmount = renderInspector(host.attachShadow({ mode: "open" }));
  unmounts.push(() => {
    unmount();
    host.remove();
  });
}

/** Unmounts the panel, as a reload does. */
function unmountApp() {
  for (const unmount of unmounts.splice(0)) unmount();
}

afterEach(() => {
  unmountApp();
  vi.clearAllMocks();
  startedAyme.reset();
  localStorage.clear();
  sessionStorage.clear();
});

const callersShown = async () => {
  const count = await inspector.runs.runs.count();
  const callers = [];
  for (let index = 0; index < count; index++)
    callers.push(await inspector.runs.run(index).caller());
  return callers;
};

it("lists every Caller's Runs from the page's Run log, newest first, as they start and end", async () => {
  const byApp = startedAyme.runs.start("page_objects", {}, "support-assistant");
  byApp.succeed("Editor");
  renderApp();
  await expect.poll(() => inspector.runs.runs.count()).toBe(1);

  const byAgent = startedAyme.runs.start("Editor.save", {}, "webmcp");

  const save = inspector.runs.latest("Editor.save");
  await expect.poll(() => save.status()).toBe("Running");
  expect(await callersShown()).toEqual([
    { icon: "Run by an agent through WebMCP" },
    { text: "support-assistant" },
  ]);

  byAgent.fail("The editor is read-only.");

  await expect.poll(() => save.status()).toBe("Failed");
  expect(await save.error.textContent()).toBe("The editor is read-only.");
});

it("nests a Run's child Runs under it, each with its own Interactions", async () => {
  const parent = startedAyme.runs.start("save_draft", { ref: "e1" }, "webmcp");
  const fill = startedAyme.runs.start(
    "Editor.fill",
    { text: "Draft" },
    { parent: parent.id }
  );
  fill.interact({
    operation: "fill",
    locator: "getByRole('textbox', { name: 'Body' })",
    value: "Draft",
  });
  fill.succeed();
  const click = startedAyme.runs.start(
    "Editor.save",
    {},
    { parent: parent.id }
  );
  click.interact({
    operation: "click",
    locator: "getByRole('button', { name: 'Save' })",
  });
  click.succeed();
  parent.succeed();
  renderApp();

  await expect.poll(() => inspector.runs.runs.count()).toBe(1);
  const run = inspector.runs.latest("save_draft");
  expect(await run.caller()).toEqual({
    icon: "Run by an agent through WebMCP",
  });
  expect(await run.interactions.count()).toBe(0);
  expect(await run.childTools()).toEqual(["Editor.fill", "Editor.save"]);
  expect(await run.child("Editor.save").status()).toBe("Succeeded");
});

it("names each Interaction by the member whose locator it names, for any Caller", async () => {
  registerEditor();
  const saveButton = "getByRole('button', { name: 'Save' })";
  setTargets([
    { path: "Unknown.button", element: document.body, locator: saveButton },
    { path: "Editor.saveButton", element: document.body, locator: saveButton },
  ]);
  const save = startedAyme.runs.start("Editor.save", {}, "webmcp");
  save.interact({ operation: "click", locator: saveButton });
  save.interact({
    operation: "fill",
    locator: "getByRole('textbox', { name: 'Body' })",
    value: "Draft",
  });
  save.interact({ operation: "keyboard.press", value: "Enter" });
  save.succeed();
  renderApp();

  const run = inspector.runs.latest("Editor.save");
  await expect
    .poll(() => run.interactionList())
    .toEqual([
      { operation: "click", target: "Editor.saveButton" },
      {
        operation: "fill",
        target: "getByRole('textbox', { name: 'Body' })",
        value: '"Draft"',
      },
      { operation: "keyboard.press", target: "", value: '"Enter"' },
    ]);
  const shown = await run.interactionList();
  startedAyme.runs.start("snapshot", {}, "webmcp").succeed();
  await expect
    .poll(() => inspector.runs.latest("snapshot").status())
    .toBe("Succeeded");
  await expect.poll(() => run.interactionList()).toEqual(shown);
});

it("shows the locator of an Interaction on a Locator collection's element, which the Run may have moved", async () => {
  registerEditor();
  // The Run clicked the eleventh of thirteen buttons, then the last, and each
  // click removed its button: the page now holds eleven, and the one at each
  // place is not the one clicked there. The index has two digits, so the
  // whole index counts.
  startedAyme.setRegistry({
    pageObjects: [
      {
        ...editor,
        manifest: {
          ...editor.manifest,
          members: [
            ...editor.manifest.members,
            {
              memberName: "buttons",
              kind: "locator",
              access: "field",
              collection: true,
            },
          ],
        },
        memberObservations: [
          {
            memberName: "buttons",
            kind: "locator",
            access: "field",
            count: 11,
          },
        ],
      },
    ],
  });
  setTargets([
    {
      path: "Editor.saveButton",
      element: document.body,
      locator: "getByRole('button', { name: 'Save' })",
    },
    {
      path: "Editor.buttons[0]",
      element: document.body,
      locator: "locator('button').first()",
    },
    {
      path: "Editor.buttons[10]",
      element: document.body,
      locator: "locator('button').nth(10)",
    },
  ]);
  const save = startedAyme.runs.start("Editor.save", {}, "webmcp");
  save.interact({ operation: "click", locator: "locator('button').nth(10)" });
  save.interact({ operation: "click", locator: "locator('button').last()" });
  save.interact({
    operation: "click",
    locator: "getByRole('button', { name: 'Save' })",
  });
  save.succeed();
  renderApp();

  // Named once the members are resolved: the Save button's names it.
  await expect
    .poll(() => inspector.runs.latest("Editor.save").interactionList())
    .toEqual([
      { operation: "click", target: "locator('button').nth(10)" },
      { operation: "click", target: "locator('button').last()" },
      { operation: "click", target: "Editor.saveButton" },
    ]);
});

it("shows the locator of an Interaction whose locator two members share", async () => {
  registerEditor();
  startedAyme.setRegistry({
    pageObjects: [
      {
        ...editor,
        manifest: {
          ...editor.manifest,
          members: [
            ...editor.manifest.members,
            { memberName: "confirmButton", kind: "locator", access: "field" },
            { memberName: "closeButton", kind: "locator", access: "field" },
          ],
        },
      },
    ],
  });
  setTargets([
    {
      path: "Editor.saveButton",
      element: document.body,
      locator: "getByRole('button', { name: 'Save' })",
    },
    {
      path: "Editor.confirmButton",
      element: document.body,
      locator: "getByRole('button')",
    },
    {
      path: "Editor.closeButton",
      element: document.body,
      locator: "getByRole('button')",
    },
  ]);
  const save = startedAyme.runs.start("Editor.save", {}, "webmcp");
  save.interact({ operation: "click", locator: "getByRole('button')" });
  save.interact({
    operation: "click",
    locator: "getByRole('button', { name: 'Save' })",
  });
  save.succeed();
  renderApp();

  await expect
    .poll(() => inspector.runs.latest("Editor.save").interactionList())
    .toEqual([
      { operation: "click", target: "getByRole('button')" },
      { operation: "click", target: "Editor.saveButton" },
    ]);
});

it("shows a tree of Runs in the selection's scope when a child Run is in it", async () => {
  registerEditor();
  const parent = startedAyme.runs.start("save_draft", { ref: "e1" }, "webmcp");
  startedAyme.runs.start("Editor.save", {}, { parent: parent.id }).succeed();
  parent.succeed();
  startedAyme.runs.start("click", { target: "e2" }, "webmcp").succeed();
  renderApp();
  await inspector.navigator.showObjects();

  await inspector.navigator.page.object("Editor").click();

  await expect.poll(() => inspector.runs.runs.count()).toBe(1);
  const shown = inspector.runs.run(0);
  expect(await shown.root.getAttribute("aria-label")).toBe("save_draft");
  expect(await shown.childTools()).toEqual(["Editor.save"]);
});

it("records a Tools panel run in the Run log as the Inspector's", async () => {
  registerEditor();
  startedAyme.tools.run.mockResolvedValue({ saved: true });
  renderApp();

  await (await inspector.tool("Editor.save")).run();

  const run = inspector.runs.latest("Editor.save");
  await expect.poll(() => run.status()).toBe("Succeeded");
  expect(await run.caller()).toEqual({ icon: "Run by you from the Inspector" });
  expect(startedAyme.runs.list()).toEqual([
    expect.objectContaining({ tool: "Editor.save", by: "inspector" }),
  ]);
});

it("keeps every Caller's rows it showed as earlier page rows after a reload", async () => {
  registerEditor();
  startedAyme.tools.run.mockResolvedValue({ saved: true });
  startedAyme.runs.start("click", { target: "e2" }, "webmcp").succeed();
  renderApp();
  await (await inspector.tool("Editor.save")).run();
  await expect
    .poll(() => inspector.runs.latest("Editor.save").status())
    .toBe("Succeeded");
  await inspector.runs.showAll();
  await expect.poll(() => inspector.runs.runs.count()).toBe(2);

  unmountApp();
  startedAyme.runs.newDocument();
  // The new document's first Run, whose id the log starts over with.
  startedAyme.runs.start("snapshot", {}, "ayme-command").succeed({});
  renderApp();

  await expect.poll(() => inspector.runs.runs.count()).toBe(3);
  expect(await callersShown()).toEqual([
    { text: "ayme-command" },
    { icon: "Run by you from the Inspector" },
    { icon: "Run by an agent through WebMCP" },
  ]);
  expect(await inspector.runs.run(0).earlierPage.count()).toBe(0);
  expect(await inspector.runs.run(1).earlierPage.count()).toBe(1);
  expect(await inspector.runs.run(2).earlierPage.count()).toBe(1);
});

it("scopes every Caller's Runs to the selection", async () => {
  registerEditor();
  startedAyme.runs.start("Editor.save", {}, "ayme-command").succeed();
  startedAyme.runs.start("click", { target: "e2" }, "webmcp").succeed();
  renderApp();
  await inspector.navigator.showObjects();

  await inspector.navigator.page.object("Editor").click();

  await expect.poll(() => inspector.runs.runs.count()).toBe(1);
  expect(await inspector.runs.run(0).caller()).toEqual({
    text: "ayme-command",
  });
  await inspector.runs.showAll();
  await expect.poll(() => inspector.runs.runs.count()).toBe(2);
});

it("scopes root-less class runs to their own Page Object", async () => {
  registerEditor();
  const other = { ...save, name: "Other.save", className: "Other" };
  startedAyme.tools.list.mockReturnValue([
    ...startedAyme.tools.list(),
    {
      name: other.name,
      inputSchema: other.inputSchema,
      group: "pageObject",
      className: other.className,
      available: true,
    },
  ]);
  startedAyme.setRegistry({
    pageObjects: [
      editor,
      {
        ...editor,
        id: "Other",
        manifest: {
          ...editor.manifest,
          className: "Other",
          tools: [
            { methodName: "save", toolName: "Other.save", parameters: [] },
          ],
        },
        tools: [other],
      },
    ],
  });
  startedAyme.runs.start("Editor.save", {}, "webmcp").succeed();
  startedAyme.runs.start("Other.save", {}, "webmcp").succeed();
  renderApp();
  await inspector.navigator.showObjects();
  await inspector.navigator.page.object("Editor").click();
  await expect.poll(() => inspector.runs.runs.count()).toBe(1);
  expect(await inspector.runs.run(0).root.getAttribute("aria-label")).toBe(
    "Editor.save"
  );
});

it("keeps a root-less run's class when remounting after its tool disappeared", async () => {
  registerEditor();
  startedAyme.runs.start("Editor.save", {}, "webmcp").succeed();
  renderApp();
  await inspector.navigator.showObjects();
  await inspector.navigator.page.object("Editor").click();
  await expect.poll(() => inspector.runs.runs.count()).toBe(1);
  unmountApp();
  startedAyme.tools.list.mockReturnValue([]);
  renderApp();
  await expect.poll(() => inspector.runs.runs.count()).toBe(1);
  expect(await inspector.runs.run(0).root.getAttribute("aria-label")).toBe(
    "Editor.save"
  );
});
