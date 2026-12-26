import { describe, expect, it } from "vitest";

import type {
  PomDefinition,
  PomMemberObservation,
  RegisteredPomTool,
} from "@ayme-dev/ayme";
import type {
  PomManifest,
  InspectorPageObject,
} from "@ayme-dev/ayme/inspector";

import {
  buildPageModel,
  walk,
  type PageObjectModel,
  type PageObjectNode,
  type Signature,
} from "./pageModel";

// Unit tests: the page model the Model lens shows, built from a hand-written
// registration of a to-do page as the runtime reports it. A page with two
// items, and an archive dialog that isn't open.

/** A stand-in for the definition text's rendering, enough for these actions. */
const actionSignature: Signature = (parameters) =>
  `(${parameters
    .flatMap((parameter) =>
      "destructured" in parameter ? parameter.fields : [parameter]
    )
    .map(({ name, schema }) => `${name}: ${String(schema.type)}`)
    .join(", ")})`;

const noArguments = {
  type: "object" as const,
  properties: {},
  required: [],
  additionalProperties: false,
};
const textArgument = {
  type: "object" as const,
  properties: { text: { type: "string" as const } },
  required: ["text"],
  additionalProperties: false,
};

const manifest: PomManifest = {
  className: "TodoPage",
  members: [
    { memberName: "newItemInput", kind: "locator", access: "field" },
    {
      memberName: "items",
      kind: "component",
      access: "getter",
      componentClassName: "TodoItem",
      collection: true,
    },
    {
      memberName: "archiveDialog",
      kind: "component",
      access: "field",
      componentClassName: "ArchiveDialog",
      collection: false,
    },
  ],
  components: [
    {
      className: "TodoItem",
      members: [
        { memberName: "root", kind: "locator", access: "field" },
        { memberName: "archiveButton", kind: "locator", access: "field" },
      ],
      tools: [
        {
          methodName: "archive",
          toolName: "TodoItem.archive",
          description: "Archive this item.",
          parameters: [],
        },
      ],
    },
    {
      className: "ArchiveDialog",
      members: [
        { memberName: "root", kind: "locator", access: "field" },
        { memberName: "confirmButton", kind: "locator", access: "field" },
      ],
      tools: [
        {
          methodName: "confirm",
          toolName: "ArchiveDialog.confirm",
          parameters: [],
        },
      ],
    },
  ],
  tools: [
    {
      methodName: "addItem",
      toolName: "TodoPage.addItem",
      description: "Add an item.",
      parameters: [
        { name: "text", optional: false, schema: { type: "string" } },
      ],
    },
  ],
};

/** A registered tool, with the description the Inspector shows for it. */
function tool(
  name: string,
  methodName: string,
  component?: { className: string; path: string },
  description?: string
): RegisteredPomTool {
  return {
    className: component?.className ?? "TodoPage",
    rooted: false,
    name,
    methodName,
    ...(description === undefined ? {} : { agentDescription: description }),
    inputSchema: noArguments,
    parameters: [],
  };
}

const tools = [
  tool("TodoPage.addItem", "addItem", undefined, "Add an item."),
  tool(
    "TodoItem.archive",
    "archive",
    { className: "TodoItem", path: "items[]" },
    "Archive this item."
  ),
  tool("ArchiveDialog.confirm", "confirm", {
    className: "ArchiveDialog",
    path: "archiveDialog",
  }),
];

const probed: PomMemberObservation[] = [
  { memberName: "newItemInput", kind: "locator", count: 1 },
  { memberName: "items", kind: "component-collection", count: 2 },
  { memberName: "items[0].root", kind: "component-root", count: 1 },
  { memberName: "items[0].archiveButton", kind: "locator", count: 1 },
  { memberName: "items[1].root", kind: "component-root", count: 1 },
  { memberName: "items[1].archiveButton", kind: "locator", count: 0 },
  { memberName: "archiveDialog.root", kind: "component-root", count: 0 },
  { memberName: "archiveDialog.confirmButton", kind: "locator", count: 0 },
];

/** The paths of the Page Objects the probe found on the page. */
const present = ["", "items[0]", "items[1]"];
/** The members the probe found resolving to their Page Object's root. */
const rootMembers = ["items[0].root", "items[1].root"];

function registration(
  memberObservations: PomMemberObservation[] = probed,
  presentPaths: readonly string[] = memberObservations.length ? present : [],
  rootMemberPaths: readonly string[] = memberObservations.length
    ? rootMembers
    : []
): InspectorPageObject {
  return {
    id: "TodoPage",
    manifest,
    memberObservations,
    presentPaths,
    rootMemberPaths,
    tools,
  };
}

// What snapshot describes for this page.
const definitions: PomDefinition[] = [
  {
    name: "TodoPage",
    children: manifest.members,
    actions: [
      {
        name: "addItem",
        toolName: "TodoPage.addItem",
        description: "Add an item.",
        agentDescription: "Add an item.",
        inputSchema: textArgument,
        parameters: [
          { name: "text", optional: false, schema: { type: "string" } },
        ],
        returnPoms: [],
      },
    ],
  },
  {
    name: "TodoItem",
    children: manifest.components[0]!.members,
    actions: [
      {
        name: "archive",
        toolName: "TodoItem.archive",
        description: "Archive this item.",
        agentDescription: "Archive this item.",
        inputSchema: noArguments,
        parameters: [],
        returnPoms: [],
      },
    ],
  },
  {
    name: "ArchiveDialog",
    children: manifest.components[1]!.members,
    actions: [
      {
        name: "confirm",
        toolName: "ArchiveDialog.confirm",
        inputSchema: noArguments,
        parameters: [],
        returnPoms: [],
      },
    ],
  },
];

const live = new Set(["TodoPage.addItem", "TodoItem.archive"]);

/** A page with no members, registered beside the to-do page. */
function page(className: string, presentPaths: readonly string[]) {
  const registered: InspectorPageObject = {
    id: className,
    manifest: { className, members: [], components: [], tools: [] },
    memberObservations: [],
    presentPaths,
    rootMemberPaths: [],
    tools: [],
  };
  const definition: PomDefinition = {
    name: className,
    children: [],
    actions: [],
  };
  return { registered, definition };
}

function modelNamed(models: readonly PageObjectModel[], className: string) {
  const model = models.find((candidate) => candidate.className === className);
  if (!model) throw new Error(`No model ${className}.`);
  return model;
}

function objectAt(nodes: readonly PageObjectNode[], path: string) {
  const node = [...walk(nodes)].find((candidate) => candidate.path === path);
  if (!node) throw new Error(`No object at ${path}.`);
  return node;
}

describe("the page model", () => {
  it("lists the page's Page Objects as a tree of children, collections and items", () => {
    const { objects } = buildPageModel(
      [registration()],
      live,
      definitions,
      actionSignature
    );

    expect(
      [...walk(objects)].map(({ path, kind, className, live }) => ({
        path,
        kind,
        className,
        live,
      }))
    ).toEqual([
      { path: "TodoPage", kind: "page", className: "TodoPage", live: true },
      {
        path: "TodoPage.items",
        kind: "collection",
        className: "TodoItem",
        live: true,
      },
      {
        path: "TodoPage.items[0]",
        kind: "item",
        className: "TodoItem",
        live: true,
      },
      {
        path: "TodoPage.items[1]",
        kind: "item",
        className: "TodoItem",
        live: true,
      },
      {
        path: "TodoPage.archiveDialog",
        kind: "component",
        className: "ArchiveDialog",
        live: false,
      },
    ]);
  });

  it("keeps a page that is not on the page while a Page Object under it is, and shows it not live", () => {
    const { objects } = buildPageModel(
      [registration(probed, ["items[0]"])],
      live,
      definitions,
      actionSignature
    );

    expect(
      [...walk(objects)]
        .filter(({ kind }) => kind !== "collection")
        .map(({ path, live }) => ({ path, live }))
    ).toEqual([
      { path: "TodoPage", live: false },
      { path: "TodoPage.items[0]", live: true },
      { path: "TodoPage.items[1]", live: false },
      { path: "TodoPage.archiveDialog", live: false },
    ]);
    expect(
      objectAt(objects, "TodoPage").members.map(({ name, live }) => ({
        name,
        live,
      }))
    ).toEqual([
      { name: "newItemInput", live: true },
      { name: "items", live: true },
      { name: "archiveDialog", live: false },
    ]);
  });

  it("shows each member of an object as the page probe found it, with no state where presence says it all", () => {
    const { objects } = buildPageModel(
      [registration()],
      live,
      definitions,
      actionSignature
    );

    expect(
      objectAt(objects, "TodoPage").members.map(({ name, state, live }) => ({
        name,
        state,
        live,
      }))
    ).toEqual([
      { name: "newItemInput", state: "1 match", live: true },
      { name: "items", state: "2 items", live: true },
      { name: "archiveDialog", state: undefined, live: false },
    ]);
    expect(
      objectAt(objects, "TodoPage.items[1]").members.map(({ name, state }) => ({
        name,
        state,
      }))
    ).toEqual([{ name: "archiveButton", state: undefined }]);
  });

  it("hides the member that resolved to the root, whatever its name, on the object and on its model", () => {
    const anchored: PomManifest = {
      ...manifest,
      components: manifest.components.map((component) =>
        component.className === "TodoItem"
          ? {
              ...component,
              members: [
                { memberName: "row", kind: "locator", access: "getter" },
                ...component.members.slice(1),
              ],
            }
          : component
      ),
    };
    const { objects, models } = buildPageModel(
      [
        {
          ...registration(probed, present, ["items[0].row", "items[1].row"]),
          manifest: anchored,
        },
      ],
      live,
      definitions.map((definition) =>
        definition.name === "TodoItem"
          ? { ...definition, children: anchored.components[0]!.members }
          : definition
      ),
      actionSignature
    );

    expect(
      objectAt(objects, "TodoPage.items[0]").members.map(({ name }) => name)
    ).toEqual(["archiveButton"]);
    expect(
      modelNamed(models, "TodoItem").members.map(({ name }) => name)
    ).toEqual(["archiveButton"]);
  });

  it("shows a member named root of a root-less model like any locator member", () => {
    const { objects, models } = buildPageModel(
      [
        registration(
          [
            ...probed.filter(
              ({ memberName }) => memberName !== "archiveDialog.root"
            ),
            { memberName: "archiveDialog.root", kind: "locator", count: 1 },
          ],
          [...present, "archiveDialog"]
        ),
      ],
      live,
      definitions,
      actionSignature
    );

    expect(
      objectAt(objects, "TodoPage.archiveDialog").members.map(
        ({ name, state }) => ({ name, state })
      )
    ).toEqual([
      { name: "root", state: "1 match" },
      { name: "confirmButton", state: undefined },
    ]);
    expect(
      modelNamed(models, "ArchiveDialog").members.map(({ name }) => name)
    ).toEqual(["root", "confirmButton"]);
  });

  it("says why a Page Object whose present predicate threw is not on the page, on its node and its member", () => {
    const sentence = "Error in its present predicate: boom.";
    const { objects } = buildPageModel(
      [{ ...registration(), threw: { archiveDialog: sentence } }],
      live,
      definitions,
      actionSignature
    );

    expect(objectAt(objects, "TodoPage.archiveDialog")).toMatchObject({
      live: false,
      threw: sentence,
    });
    expect(
      objectAt(objects, "TodoPage").members.find(
        ({ name }) => name === "archiveDialog"
      )
    ).toMatchObject({ live: false, threw: sentence });
    // One that is simply absent says nothing more.
    expect(
      [...walk(objects)].filter(({ threw }) => threw !== undefined)
    ).toHaveLength(1);
  });

  it("says why a child Page Object whose getter threw is not on the page, from its root's observation", () => {
    const sentence = "Error in its getter: boom.";
    const { objects } = buildPageModel(
      [
        registration(
          probed.map((observation) =>
            observation.memberName === "archiveDialog.root"
              ? { ...observation, error: sentence }
              : observation
          )
        ),
      ],
      live,
      definitions,
      actionSignature
    );

    expect(objectAt(objects, "TodoPage.archiveDialog").threw).toBe(sentence);
  });

  it("keeps the failed read of a child named root apart from its Page Object, which is on the page", () => {
    const failedRoot = {
      kind: "locator" as const,
      count: 0,
      error: "Error in its getter: boom.",
    };
    const { objects } = buildPageModel(
      [
        registration(
          [
            ...probed.filter(
              ({ memberName }) => memberName !== "archiveDialog.root"
            ),
            { memberName: "root", ...failedRoot },
            { memberName: "archiveDialog.root", ...failedRoot },
          ],
          [...present, "archiveDialog"]
        ),
      ],
      live,
      definitions,
      actionSignature
    );

    expect(objectAt(objects, "TodoPage")).not.toHaveProperty("threw");
    expect(objectAt(objects, "TodoPage.archiveDialog")).not.toHaveProperty(
      "threw"
    );
  });

  it("gives no error to an absent child named like a method every object has, when another child's code threw", () => {
    const { objects } = buildPageModel(
      [
        {
          ...registration(),
          manifest: {
            ...manifest,
            members: [
              ...manifest.members,
              {
                memberName: "toString",
                kind: "component",
                access: "field",
                componentClassName: "ArchiveDialog",
                collection: false,
              },
            ],
          },
          threw: { archiveDialog: "Error in its present predicate: boom." },
        },
      ],
      live,
      definitions,
      actionSignature
    );

    expect(objectAt(objects, "TodoPage.toString")).not.toHaveProperty("threw");
  });

  it("shows why a collection's getter threw in place of its item count", () => {
    const sentence = "Error in its getter: boom.";
    const { objects } = buildPageModel(
      [
        registration(
          probed
            .filter(({ memberName }) => !memberName.startsWith("items["))
            .map((observation) =>
              observation.memberName === "items"
                ? { ...observation, count: 0, error: sentence }
                : observation
            ),
          [""],
          []
        ),
      ],
      live,
      definitions,
      actionSignature
    );

    expect(objectAt(objects, "TodoPage.items")).toMatchObject({
      live: false,
      threw: sentence,
    });
    const member = objectAt(objects, "TodoPage").members.find(
      ({ name }) => name === "items"
    );
    expect(member).toMatchObject({ live: false, threw: sentence });
    expect(member).not.toHaveProperty("state");
  });

  it("says why the page is not there when its root's read threw", () => {
    const sentence = "Error in its root predicate: boom.";
    const { objects } = buildPageModel(
      [
        registration([
          ...probed,
          {
            memberName: "root",
            kind: "component-root",
            count: 0,
            error: sentence,
          },
        ]),
      ],
      live,
      definitions,
      actionSignature
    );

    expect(objectAt(objects, "TodoPage").threw).toBe(sentence);
  });

  it("says why an item is not on the page, on its node and its collection's member", () => {
    const sentence = "Error in its present predicate: boom.";
    const { objects } = buildPageModel(
      [{ ...registration(), threw: { "items[1]": sentence } }],
      live,
      definitions,
      actionSignature
    );

    expect(objectAt(objects, "TodoPage.items[1]").threw).toBe(sentence);
    expect(objectAt(objects, "TodoPage.items").members[1]).toMatchObject({
      name: "[1]",
      kind: "component",
      threw: sentence,
    });
  });

  it("gives nothing a throw where none threw", () => {
    const { objects } = buildPageModel(
      [registration()],
      live,
      definitions,
      actionSignature
    );

    for (const node of walk(objects)) {
      expect(node).not.toHaveProperty("threw");
      for (const member of node.members)
        expect(member).not.toHaveProperty("threw");
    }
  });

  it("counts a collection of one item as one item", () => {
    const { objects } = buildPageModel(
      [
        registration(
          probed
            .filter(({ memberName }) => !memberName.startsWith("items[1]"))
            .map((observation) =>
              observation.memberName === "items"
                ? { ...observation, count: 1 }
                : observation
            ),
          ["", "items[0]"],
          ["items[0].root"]
        ),
      ],
      live,
      definitions,
      actionSignature
    );

    expect(
      objectAt(objects, "TodoPage").members.find(({ name }) => name === "items")
    ).toMatchObject({ state: "1 item" });
  });

  it("shows why a locator's read failed in place of its state", () => {
    const sentence = "Error in its getter: boom.";
    const { objects } = buildPageModel(
      [
        registration(
          probed.map((observation) =>
            observation.memberName === "newItemInput"
              ? { ...observation, count: 0, error: sentence }
              : observation
          )
        ),
      ],
      live,
      definitions,
      actionSignature
    );

    expect(objectAt(objects, "TodoPage").members[0]).toStrictEqual({
      name: "newItemInput",
      kind: "locator",
      live: false,
      threw: sentence,
      path: "TodoPage.newItemInput",
    });
  });

  it("says a member is pending while the probe has not reported it", () => {
    const { objects } = buildPageModel(
      [registration([], [""])],
      live,
      [],
      actionSignature
    );

    expect(objectAt(objects, "TodoPage").members[0]).toMatchObject({
      name: "newItemInput",
      state: "pending",
      live: false,
    });
  });

  it("gives each member its path from the page", () => {
    const { objects } = buildPageModel(
      [registration()],
      live,
      definitions,
      actionSignature
    );

    expect(
      objectAt(objects, "TodoPage").members.map(({ name, path }) => ({
        name,
        path,
      }))
    ).toEqual([
      { name: "newItemInput", path: "TodoPage.newItemInput" },
      { name: "items", path: "TodoPage.items" },
      { name: "archiveDialog", path: "TodoPage.archiveDialog" },
    ]);
    expect(objectAt(objects, "TodoPage.items[0]").members[0]?.path).toBe(
      "TodoPage.items[0].archiveButton"
    );
  });

  it("gives each object the actions that run on it, with their tools and whether they are live", () => {
    const { objects } = buildPageModel(
      [registration()],
      live,
      definitions,
      actionSignature
    );

    expect(objectAt(objects, "TodoPage").actions).toEqual([
      {
        name: "addItem",
        description: "Add an item.",
        signature: "(text: string)",
        toolName: "TodoPage.addItem",
        live: true,
      },
    ]);
    expect(
      objectAt(objects, "TodoPage.items[1]").actions.map(
        ({ toolName, live }) => ({ toolName, live })
      )
    ).toEqual([{ toolName: "TodoItem.archive", live: true }]);
    expect(
      objectAt(objects, "TodoPage.archiveDialog").actions.map(
        ({ toolName, live }) => ({ toolName, live })
      )
    ).toEqual([{ toolName: "ArchiveDialog.confirm", live: false }]);
  });

  it("keeps an absent Page Object's action not live, though another of its model keeps the tool listed", () => {
    const { objects } = buildPageModel(
      [registration()],
      new Set([...live, "ArchiveDialog.confirm"]),
      definitions,
      actionSignature
    );

    expect(
      objectAt(objects, "TodoPage.archiveDialog").actions.map(
        ({ toolName, live }) => ({ toolName, live })
      )
    ).toEqual([{ toolName: "ArchiveDialog.confirm", live: false }]);
  });

  it("keeps a collection's action not live while none of its items is on the page, though the tool is listed", () => {
    const { objects } = buildPageModel(
      [registration(probed, [""])],
      live,
      definitions,
      actionSignature
    );

    expect(
      objectAt(objects, "TodoPage.items").actions.map(({ toolName, live }) => ({
        toolName,
        live,
      }))
    ).toEqual([{ toolName: "TodoItem.archive", live: false }]);
  });

  it("makes a collection's action live while one of its items is on the page, though another is not", () => {
    const { objects } = buildPageModel(
      [registration(probed, ["", "items[1]"])],
      live,
      definitions,
      actionSignature
    );

    expect(
      objectAt(objects, "TodoPage.items").actions.map(({ toolName, live }) => ({
        toolName,
        live,
      }))
    ).toEqual([{ toolName: "TodoItem.archive", live: true }]);
  });

  it("gives a collection whose items' model the manifest lacks no actions", () => {
    const { objects } = buildPageModel(
      [
        {
          ...registration(),
          manifest: {
            ...manifest,
            components: manifest.components.filter(
              ({ className }) => className !== "TodoItem"
            ),
          },
        },
      ],
      live,
      definitions,
      actionSignature
    );

    expect(objectAt(objects, "TodoPage.items").actions).toEqual([]);
  });

  it("gives a collection inside a collection's items the actions that run on its items", () => {
    // Each to-do item holds a collection of tags with a remove action.
    const tagged: PomManifest = {
      ...manifest,
      components: [
        ...manifest.components.map((component) =>
          component.className === "TodoItem"
            ? {
                ...component,
                members: [
                  ...component.members,
                  {
                    memberName: "tags",
                    kind: "component" as const,
                    access: "field" as const,
                    componentClassName: "Tag",
                    collection: true,
                  },
                ],
              }
            : component
        ),
        {
          className: "Tag",
          members: [{ memberName: "root", kind: "locator", access: "field" }],
          tools: [
            {
              methodName: "remove",
              toolName: "Tag.remove",
              description: "Remove this tag.",
              parameters: [],
            },
          ],
        },
      ],
    };
    const { objects } = buildPageModel(
      [
        {
          ...registration([
            ...probed,
            {
              memberName: "items[1].tags",
              kind: "component-collection",
              count: 1,
            },
          ]),
          manifest: tagged,
          tools: [
            ...tools,
            tool("Tag.remove", "remove", {
              className: "Tag",
              path: "items[].tags[]",
            }),
          ],
        },
      ],
      live,
      definitions,
      actionSignature
    );

    expect(
      objectAt(objects, "TodoPage.items[1].tags").actions.map(
        ({ toolName }) => toolName
      )
    ).toEqual(["Tag.remove"]);
  });

  it("leaves out a registered page with nothing on the page, and lists the rest alphabetically", () => {
    const login = page("LoginPage", []);
    const about = page("AboutPage", [""]);
    const { objects } = buildPageModel(
      [registration(), login.registered, about.registered],
      live,
      [...definitions, login.definition, about.definition],
      actionSignature
    );

    expect(objects.map(({ path }) => path)).toEqual(["AboutPage", "TodoPage"]);
  });

  it("leaves out a page whose collection holds items none of which is on the page", () => {
    const { objects } = buildPageModel(
      [registration(probed, [])],
      live,
      definitions,
      actionSignature
    );

    expect(objects).toEqual([]);
  });

  it("lists the models on the page first, then the rest, each alphabetically", () => {
    const account = page("AccountPage", []);
    const about = page("AboutPage", [""]);
    const { models } = buildPageModel(
      [registration(), account.registered, about.registered],
      live,
      [...definitions, account.definition, about.definition],
      actionSignature
    );

    expect(models.map(({ className }) => className)).toEqual([
      "AboutPage",
      "TodoItem",
      "TodoPage",
      "AccountPage",
      "ArchiveDialog",
    ]);
  });

  it("lists every model snapshot describes, with its instances on the page", () => {
    const { models } = buildPageModel(
      [registration()],
      live,
      definitions,
      actionSignature
    );

    expect(
      models.map(({ className, instancePaths }) => ({
        className,
        instancePaths,
      }))
    ).toEqual([
      {
        className: "TodoItem",
        instancePaths: ["TodoPage.items[0]", "TodoPage.items[1]"],
      },
      { className: "TodoPage", instancePaths: ["TodoPage"] },
      { className: "ArchiveDialog", instancePaths: [] },
    ]);
  });

  it.each([
    { registered: true, onPage: true },
    { registered: true, onPage: false },
    { registered: false, onPage: false },
  ])(
    "describes an action as agents read it, in the object and its model: %o",
    ({ registered, onPage }) => {
      const [item, dialog] = manifest.components;
      const shown: PomManifest = {
        ...manifest,
        components: [
          item!,
          {
            ...dialog!,
            tools: dialog!.tools.map((action) => ({
              ...action,
              description: " ",
              returnPoms: ["ArchiveDialog", "SettingsPage"],
            })),
          },
        ],
      };
      const { objects, models } = buildPageModel(
        [
          {
            ...registration(
              probed,
              onPage ? [...present, "archiveDialog"] : present
            ),
            manifest: shown,
            tools: registered ? tools : [],
          },
        ],
        onPage ? new Set([...live, "ArchiveDialog.confirm"]) : live,
        definitions.map((definition) =>
          definition.name === "ArchiveDialog"
            ? {
                ...definition,
                actions: definition.actions.map((action) => ({
                  ...action,
                  agentDescription: "Shows SettingsPage.",
                  returnPoms: ["SettingsPage"],
                })),
              }
            : definition
        ),
        actionSignature
      );

      const expected = {
        name: "confirm",
        description: "Shows SettingsPage.",
        toolName: "ArchiveDialog.confirm",
        live: onPage,
      };
      expect(objectAt(objects, "TodoPage.archiveDialog").actions).toEqual([
        expect.objectContaining(expected),
      ]);
      expect(modelNamed(models, "ArchiveDialog").actions).toEqual([
        expect.objectContaining(expected),
      ]);
    }
  );

  it("takes a model action's tool name and description from its definition", () => {
    // No class, method or author's text here makes this name or description,
    // so a Page Model that worked them out itself would differ.
    const [action] = definitions[2]!.actions;
    const { models } = buildPageModel(
      [registration()],
      new Set(["given-tool"]),
      [
        {
          ...definitions[2]!,
          actions: [
            {
              ...action!,
              toolName: "given-tool",
              description: "The author's text.",
              agentDescription: "The given text.",
            },
          ],
        },
      ],
      actionSignature
    );

    expect(modelNamed(models, "ArchiveDialog").actions).toEqual([
      {
        name: "confirm",
        description: "The given text.",
        signature: "()",
        toolName: "given-tool",
        live: true,
      },
    ]);
  });

  it("gives a declared child its description, on the object and on its model, and keeps its live state", () => {
    const declared: PomManifest = {
      ...manifest,
      members: [
        {
          memberName: "heading",
          kind: "locator",
          access: "field",
          collection: false,
          description: "The page's title.",
        },
        {
          memberName: "rows",
          kind: "locator",
          access: "field",
          collection: true,
          description: "One row per item.",
        },
        {
          ...manifest.members[2]!,
          description: "Asks before archiving.",
        } as PomManifest["members"][number],
      ],
    };
    const { objects, models } = buildPageModel(
      [
        {
          ...registration(
            [
              { memberName: "heading", kind: "locator", count: 2 },
              { memberName: "rows", kind: "locator", count: 3 },
              ...probed.filter(({ memberName }) =>
                memberName.startsWith("archiveDialog")
              ),
            ],
            [""],
            []
          ),
          manifest: declared,
        },
      ],
      live,
      [{ ...definitions[0]!, children: declared.members }],
      actionSignature
    );

    expect(
      objectAt(objects, "TodoPage").members.map(
        ({ name, description, state }) => ({ name, description, state })
      )
    ).toEqual([
      { name: "heading", description: "The page's title.", state: "2 matches" },
      { name: "rows", description: "One row per item.", state: "3 matches" },
      {
        name: "archiveDialog",
        description: "Asks before archiving.",
        state: undefined,
      },
    ]);
    expect(
      modelNamed(models, "TodoPage").members.map(
        ({ name, collection, description }) => ({
          name,
          collection,
          description,
        })
      )
    ).toEqual([
      {
        name: "heading",
        collection: undefined,
        description: "The page's title.",
      },
      { name: "rows", collection: true, description: "One row per item." },
      {
        name: "archiveDialog",
        collection: false,
        description: "Asks before archiving.",
      },
    ]);
  });

  it("marks a declared Locator collection with how many elements it holds, and no other Locator", () => {
    const { objects, models } = buildPageModel(
      [
        {
          ...registration(
            [
              { memberName: "heading", kind: "locator", count: 1 },
              { memberName: "rows", kind: "locator", count: 3 },
              { memberName: "hint", kind: "locator", count: 2 },
            ],
            [""],
            []
          ),
          manifest: {
            ...manifest,
            members: [
              {
                memberName: "heading",
                kind: "locator",
                access: "field",
                collection: false,
              },
              {
                memberName: "rows",
                kind: "locator",
                access: "field",
                collection: true,
              },
              { memberName: "hint", kind: "locator", access: "field" },
            ],
          },
        },
      ],
      live,
      [],
      actionSignature
    );

    expect(
      objectAt(objects, "TodoPage").members.map(
        ({ name, collection, elementCount }) => ({
          name,
          collection,
          elementCount,
        })
      )
    ).toEqual([
      { name: "heading", collection: undefined, elementCount: undefined },
      { name: "rows", collection: true, elementCount: 3 },
      { name: "hint", collection: undefined, elementCount: undefined },
    ]);
    expect(models).toEqual([]);
  });

  it("gives a model its members and its actions, live or not", () => {
    const { models } = buildPageModel(
      [registration()],
      live,
      definitions,
      actionSignature
    );
    const todoPage = modelNamed(models, "TodoPage");
    const dialog = modelNamed(models, "ArchiveDialog");

    expect(todoPage.members).toEqual([
      {
        name: "newItemInput",
        kind: "locator",
        path: "TodoPage.newItemInput",
      },
      {
        name: "items",
        kind: "component",
        className: "TodoItem",
        collection: true,
        path: "TodoPage.items",
      },
      {
        name: "archiveDialog",
        kind: "component",
        className: "ArchiveDialog",
        collection: false,
        path: "TodoPage.archiveDialog",
      },
    ]);
    expect(dialog.actions).toEqual([
      {
        name: "confirm",
        signature: "()",
        toolName: "ArchiveDialog.confirm",
        live: false,
      },
    ]);
  });

  it("marks a destructive action on its object and on its model, and no other", () => {
    // ArchiveDialog.confirm is marked; its manifest gives the object's
    // actions, its definition the model's.
    const [item, dialog] = manifest.components;
    const marked: PomManifest = {
      ...manifest,
      components: [
        item!,
        {
          ...dialog!,
          tools: dialog!.tools.map((tool) => ({
            ...tool,
            destructive: true as const,
          })),
        },
      ],
    };
    const markedDefinitions = definitions.map((definition) =>
      definition.name === "ArchiveDialog"
        ? {
            ...definition,
            actions: definition.actions.map((action) => ({
              ...action,
              destructive: true as const,
            })),
          }
        : definition
    );

    const { objects, models } = buildPageModel(
      [{ ...registration(), manifest: marked }],
      live,
      markedDefinitions,
      actionSignature
    );

    const destructive = (
      actions: readonly { toolName: string; destructive?: true }[]
    ) => actions.map(({ toolName, destructive }) => [toolName, destructive]);
    expect(
      destructive(objectAt(objects, "TodoPage.archiveDialog").actions)
    ).toEqual([["ArchiveDialog.confirm", true]]);
    expect(destructive(objectAt(objects, "TodoPage").actions)).toEqual([
      ["TodoPage.addItem", undefined],
    ]);
    expect(models.flatMap(({ actions }) => destructive(actions))).toEqual([
      ["TodoItem.archive", undefined],
      ["TodoPage.addItem", undefined],
      ["ArchiveDialog.confirm", true],
    ]);
  });
});
