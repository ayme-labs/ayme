import { expect, it } from "vitest";

import type {
  InspectorPageObject,
  ToolParameter,
} from "@ayme-dev/ayme/inspector";

import { listRunnableTools } from "./runnableTools";

// Unit tests: the tools the run card runs, from the registry and the tools
// the runtime lists as live. The registration and the live list are
// hand-written.

const addItem: InspectorPageObject["tools"][number] = {
  className: "ListPage",
  rooted: false,
  methodName: "addItem",
  name: "ListPage.addItem",
  authorDescription: "Add an item to the list.",
  agentDescription: "Add an item to the list.",
  inputSchema: { type: "object" },
  parameters: [{ name: "text", optional: false, schema: { type: "string" } }],
};
const rename: InspectorPageObject["tools"][number] = {
  className: "ListItem",
  rooted: true,
  methodName: "rename",
  name: "ListItem.rename",
  authorDescription: "Rename this item.",
  agentDescription: "Rename this item.",
  inputSchema: { type: "object" },
  parameters: [
    { name: "ref", optional: false, schema: { type: "string" } },
    {
      name: "args",
      optional: false,
      schema: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
      },
    },
  ],
};
const listPage: InspectorPageObject = {
  id: "ListPage",
  manifest: { className: "ListPage", members: [], components: [], tools: [] },
  memberObservations: [],
  presentPaths: [""],
  rootMemberPaths: [],
  tools: [addItem, rename],
};
const markElement = {
  name: "mark_element",
  agentDescription: "Mark one element on the page.",
  inputSchema: {
    type: "object",
    properties: { ref: { type: "string" } },
    required: ["ref"],
  },
} as const;

it("runs a Page Object action with its parameters", () => {
  const tools = listRunnableTools(
    [listPage],
    [{ ...addItem, inputSchema: addItem.inputSchema, available: true }]
  );

  expect(tools.get("ListPage.addItem")).toEqual({
    name: "ListPage.addItem",
    action: "addItem",
    description: "Add an item to the list.",
    argumentsSchema: {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
    },
    present: true,
    available: true,
  });
});

it("gives a Page Object action the parameters its manifest declares, a Child's too", () => {
  const credentials: ToolParameter = {
    destructured: "object",
    optional: false,
    fields: [
      { name: "email", optional: false, schema: { type: "string" } },
      { name: "password", optional: false, schema: { type: "string" } },
    ],
  };
  const point: ToolParameter = {
    destructured: "array",
    optional: false,
    fields: [
      { name: "x", optional: false, schema: { type: "number" } },
      { name: "y", optional: false, schema: { type: "number" } },
    ],
  };
  const loginPage: InspectorPageObject = {
    ...listPage,
    id: "LoginPage",
    manifest: {
      className: "LoginPage",
      members: [],
      components: [
        {
          className: "ListItem",
          members: [],
          tools: [
            {
              methodName: "rename",
              toolName: "ListItem.rename",
              parameters: [point],
            },
          ],
        },
      ],
      tools: [
        {
          methodName: "addItem",
          toolName: "ListPage.addItem",
          parameters: [credentials],
        },
      ],
    },
  };

  const tools = listRunnableTools([loginPage], []);

  expect(tools.get("ListPage.addItem")?.parameters).toEqual([credentials]);
  expect(tools.get("ListItem.rename")?.parameters).toEqual([point]);
});

it("runs a rooted action on an item, with the action's own arguments", () => {
  const tools = listRunnableTools(
    [listPage],
    [{ ...rename, inputSchema: rename.inputSchema, available: true }]
  );

  expect(tools.get("ListItem.rename")).toMatchObject({
    action: "rename",
    rooted: true,
    argumentsSchema: { properties: { text: { type: "string" } } },
    present: true,
    available: true,
  });
});

it("can't run an action whose Page Object isn't on the page", () => {
  const tools = listRunnableTools([listPage], []);

  expect(tools.get("ListPage.addItem")).toMatchObject({
    present: false,
    available: false,
  });
  expect(tools.get("ListPage.addItem")?.reason).toBeUndefined();
});

it("describes a Page Object action the same on the page and off it", () => {
  const openSettings: InspectorPageObject["tools"][number] = {
    ...addItem,
    name: "ListPage.openSettings",
    methodName: "openSettings",
    returnPoms: ["SettingsPage"],
    agentDescription: "Shows SettingsPage.",
    parameters: [],
  };
  delete openSettings.authorDescription;
  const registered = [{ ...listPage, tools: [openSettings] }];
  const listed = { ...openSettings, available: true };

  const onPage = listRunnableTools(registered, [listed]);
  const offPage = listRunnableTools(registered, []);

  expect(onPage.get("ListPage.openSettings")).toMatchObject({
    present: true,
    description: "Shows SettingsPage.",
  });
  expect(offPage.get("ListPage.openSettings")).toMatchObject({
    present: false,
    description: "Shows SettingsPage.",
  });
});

it("describes a Page Object action by its registration, not the session's listing", () => {
  const tools = listRunnableTools(
    [listPage],
    [
      {
        ...addItem,
        agentDescription: "Listed text.",
        inputSchema: addItem.inputSchema,
        available: true,
      },
    ]
  );

  expect(tools.get("ListPage.addItem")?.description).toBe(
    "Add an item to the list."
  );
});

it("keeps a present action that is unavailable, with the reason the session gives", () => {
  const tools = listRunnableTools(
    [listPage],
    [
      {
        ...addItem,
        inputSchema: addItem.inputSchema,
        available: false,
        reason: "Nothing to add",
      },
    ]
  );

  expect(tools.get("ListPage.addItem")).toMatchObject({
    present: true,
    available: false,
    reason: "Nothing to add",
  });
});

it("keeps the destructive mark of a Page Object action's registration and of another live tool, on the page and off it", () => {
  const removeItem = {
    ...addItem,
    name: "ListPage.removeItem",
    destructive: true as const,
  };
  const registered = [{ ...listPage, tools: [addItem, removeItem] }];
  const deleteRecord = {
    ...markElement,
    name: "delete_record",
    destructive: true as const,
  };

  const onPage = listRunnableTools(registered, [
    { ...removeItem, available: true },
    { ...deleteRecord, available: true },
    { ...markElement, available: true },
  ]);
  const offPage = listRunnableTools(registered, []);

  expect(onPage.get("ListPage.removeItem")?.destructive).toBe(true);
  expect(offPage.get("ListPage.removeItem")?.destructive).toBe(true);
  expect(onPage.get("delete_record")?.destructive).toBe(true);
  expect(onPage.get("ListPage.addItem")).not.toHaveProperty("destructive");
  expect(onPage.get("mark_element")).not.toHaveProperty("destructive");
});

it("runs every other live tool with its schema", () => {
  const tools = listRunnableTools(
    [listPage],
    [{ ...markElement, available: true }]
  );

  expect(tools.get("mark_element")).toEqual({
    name: "mark_element",
    action: "mark_element",
    description: "Mark one element on the page.",
    argumentsSchema: markElement.inputSchema,
    present: true,
    available: true,
  });
});
