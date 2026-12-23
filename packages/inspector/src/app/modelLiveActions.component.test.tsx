import { afterEach, expect, it } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";

import type { RegisteredPomTool, ToolInfo } from "@ayme-dev/ayme";
import type {
  InspectorPageObject,
  PomManifest,
} from "@ayme-dev/ayme/inspector";

import { startedAyme } from "../../testing/tools/startedAyme";
import { renderInspector } from "./renderInspector";
import { Inspector } from "../../testing";

// Component tests through the whole panel and its runtime wiring: whether a Model
// lens action runs from the panel follows the live tools. The runtime is
// mocked with an editor page whose toolbar has a "save" action. As the
// runtime does, the mock lists a tool only while its Page Object is on the
// page, available or not.

const noArguments = {
  type: "object" as const,
  properties: {},
  required: [],
  additionalProperties: false,
};

const manifest: PomManifest = {
  className: "Editor",
  members: [
    {
      memberName: "toolbar",
      kind: "component",
      access: "field",
      componentClassName: "Toolbar",
      collection: false,
    },
  ],
  components: [
    {
      className: "Toolbar",
      members: [
        {
          memberName: "root",
          kind: "locator",
          access: "field",
          collection: false,
        },
      ],
      tools: [
        {
          methodName: "save",
          toolName: "Toolbar.save",
          description: "Save the document.",
          parameters: [],
        },
      ],
    },
  ],
  tools: [],
};

const save: RegisteredPomTool = {
  rooted: false,
  className: "Toolbar",
  name: "Toolbar.save",
  methodName: "save",
  authorDescription: "Save the document.",
  agentDescription: "Save the document.",
  inputSchema: noArguments,
  parameters: [],
};

function editor(toolbarOnPage: boolean): InspectorPageObject {
  return {
    id: "Editor",
    manifest,
    memberObservations: [
      {
        memberName: "toolbar.root",
        kind: "component-root",
        count: toolbarOnPage ? 1 : 0,
      },
    ],
    presentPaths: toolbarOnPage ? ["", "toolbar"] : [""],
    rootMemberPaths: [],
    tools: [save],
  };
}

const saveTool = (available: boolean): ToolInfo[] => [
  {
    name: save.name,
    authorDescription: save.authorDescription,
    agentDescription: save.agentDescription,
    inputSchema: noArguments,
    group: "pageObject",
    available,
    ...(available ? {} : { reason: "Nothing to save." }),
  },
];

const page = createPage();
const inspector = new Inspector(
  page,
  page.locator("[data-ayme-inspector-root]")
);
const unmounts: (() => void)[] = [];

function renderApp({
  toolbarOnPage,
  live,
  registrations,
}: {
  toolbarOnPage: boolean;
  live: ToolInfo[];
  registrations?: InspectorPageObject[];
}) {
  startedAyme.tools.list.mockReturnValue(live);
  startedAyme.setRegistry({
    pageObjects: registrations ?? [editor(toolbarOnPage)],
  });
  const host = document.createElement("div");
  document.body.append(host);
  const unmount = renderInspector(host.attachShadow({ mode: "open" }));
  unmounts.push(() => {
    unmount();
    host.remove();
  });
}

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
  startedAyme.reset();
  localStorage.clear();
  sessionStorage.clear();
});

it("runs a live action from the panel", async () => {
  renderApp({ toolbarOnPage: true, live: saveTool(true) });

  await inspector.navigator.page.object("Editor.toolbar").click();

  await expect
    .poll(() => inspector.detail.runCard("save").root.count())
    .toBe(1);
  expect(await inspector.detail.model.offPageAction("save").count()).toBe(0);
});

it("shows an unavailable action of a Page Object on the page with its reason, as the Tools lens does", async () => {
  renderApp({ toolbarOnPage: true, live: saveTool(false) });

  await inspector.navigator.page.object("Editor.toolbar").click();

  await expect
    .poll(() => inspector.detail.runCard("save").reason.textContent())
    .toBe("Nothing to save.");
  expect(await inspector.detail.model.offPageAction("save").count()).toBe(0);
  expect(await inspector.detail.model.notPresentMark.count()).toBe(0);
});

it("dims an action when its Page Object isn't on the page, which the head says once", async () => {
  renderApp({ toolbarOnPage: false, live: [] });

  await inspector.navigator.page.object("Editor.toolbar").click();
  const action = inspector.detail.model.offPageAction("save");

  await expect.poll(() => action.getAttribute("aria-disabled")).toBe("true");
  expect(await inspector.detail.model.notPresentMark.count()).toBe(1);
  expect(await inspector.detail.runCard("save").root.count()).toBe(0);
});

it("keeps a child that is not on the page selected once the page has been read", async () => {
  renderApp({ toolbarOnPage: false, live: [] });
  const detail = inspector.detail.model;

  await inspector.navigator.page.object("Editor.toolbar").click();
  await detail.member("root").click();
  await expect.poll(() => detail.memberPinned("root")).toBe(true);
  // The app sends a stale selection back to the page right after it
  // renders: give it the time to, and read the page again.
  startedAyme.announce();
  await new Promise((resolve) => setTimeout(resolve, 300));

  expect(await detail.memberPinned("root")).toBe(true);
  expect(await detail.title.textContent()).toMatch(/^Editor\.toolbar: /);
});

it.each([true, false])(
  "offers a recursive class action at its concrete path when the middle root is present: %s",
  async (parentPresent) => {
    const child = (memberName: string) => ({
      memberName,
      kind: "component" as const,
      access: "field" as const,
      componentClassName: "Node",
      collection: false,
    });
    const tool = {
      ...save,
      className: "Node",
      name: "Node.open",
      methodName: "open",
    };
    const registration: InspectorPageObject = {
      id: "Tree",
      manifest: {
        className: "Tree",
        tools: [],
        members: [child("node")],
        components: [
          {
            className: "Node",
            members: [child("child")],
            tools: [
              { methodName: "open", toolName: "Node.open", parameters: [] },
            ],
          },
        ],
      },
      memberObservations: [
        { memberName: "node.root", kind: "component-root", count: 1 },
        {
          memberName: "node.child.root",
          kind: "component-root",
          count: parentPresent ? 1 : 0,
        },
        {
          memberName: "node.child.child.root",
          kind: "component-root",
          count: 1,
        },
      ],
      presentPaths: [
        "",
        "node",
        "node.child.child",
        ...(parentPresent ? ["node.child"] : []),
      ],
      rootMemberPaths: [],
      tools: [tool],
    };
    renderApp({
      toolbarOnPage: false,
      live: [
        {
          name: "Node.open",
          inputSchema: noArguments,
          group: "pageObject",
          available: true,
        },
      ],
      registrations: [registration],
    });
    await inspector.navigator.page.pressOnObject("Tree.node", "ArrowRight");
    await inspector.navigator.page.pressOnObject(
      "Tree.node.child",
      "ArrowRight"
    );
    await inspector.navigator.page.object("Tree.node.child.child").click();
    await expect
      .poll(() => inspector.detail.runCard("open").root.count())
      .toBe(1);
    await inspector.navigator.page.pressOnObject(
      "Tree.node.child.child",
      "ArrowRight"
    );
    await inspector.navigator.page
      .object("Tree.node.child.child.child")
      .click();
    // Not on the page at its own path: its action shows, but not runnable,
    // though the Node above it keeps the class's tool listed.
    await expect
      .poll(() => inspector.detail.model.offPageAction("open").count())
      .toBe(1);
    expect(await inspector.detail.runCard("open").root.count()).toBe(0);
    expect(await inspector.detail.model.section("Children").count()).toBe(0);
    expect(
      await inspector.navigator.page
        .object("Tree.node.child.child.child.child")
        .count()
    ).toBe(0);
  }
);

it("keeps unobserved model members visible before a child's first observation", async () => {
  renderApp({
    toolbarOnPage: false,
    live: [],
    registrations: [
      {
        ...editor(false),
        memberObservations: [],
      },
    ],
  });
  await inspector.navigator.page.object("Editor.toolbar").click();
  await expect
    .poll(() => inspector.detail.model.member("root").count())
    .toBe(1);
  expect(await inspector.detail.model.memberDescription("root")).toContain(
    "pending"
  );
});

it.each([true, false])(
  "describes a model action as agents read it, on the page or off it: %s",
  async (toolbarOnPage) => {
    const shown = {
      returnPoms: ["ConfirmDialog"],
      agentDescription: "Save the document. Then shows ConfirmDialog.",
    };
    const opener = { ...save, ...shown };
    const [toolbar] = manifest.components;
    const { returnPoms } = shown;
    const opening: PomManifest = {
      ...manifest,
      components: [
        {
          ...toolbar!,
          tools: toolbar!.tools.map((tool) => ({ ...tool, returnPoms })),
        },
      ],
    };
    renderApp({
      toolbarOnPage,
      live: toolbarOnPage ? [{ ...saveTool(true)[0]!, ...shown }] : [],
      registrations: [
        { ...editor(toolbarOnPage), manifest: opening, tools: [opener] },
      ],
    });
    await inspector.navigator.page.object("Editor.toolbar").click();
    const action = toolbarOnPage
      ? inspector.detail.runCard("save").root
      : inspector.detail.model.offPageAction("save");

    await expect
      .poll(() => action.textContent())
      .toContain("Save the document. Then shows ConfirmDialog.");
  }
);
