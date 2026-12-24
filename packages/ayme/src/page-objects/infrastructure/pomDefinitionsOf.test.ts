import { afterEach, describe, expect, it, vi } from "vitest";

import { renderPomDefinitions } from "../domain/pomDefinitionText";
import type { PomManifest, ToolManifest } from "../../shared";
import type { TestSession } from "../../../testing/session.testSupport";

vi.mock("./inPageDriver", async () =>
  (
    await import("../../../testing/pageDriver.testSupport")
  ).standInDriverModule()
);

const action = (
  methodName: string,
  description = `Run ${methodName}.`,
  returnPoms: readonly string[] = []
): ToolManifest => ({
  methodName: methodName.split(".").at(-1)!,
  toolName: methodName,
  description,
  parameters: [{ name: "value", optional: false, schema: { type: "string" } }],
  returnPoms,
});

function manifest(
  className: string,
  overrides: Partial<PomManifest> = {}
): PomManifest {
  return {
    className,
    members: [],
    components: [],
    tools: [],
    ...overrides,
  };
}

let started: TestSession | undefined;

async function setup() {
  vi.resetModules();
  const { registerCompiledPom } = await import("../application");
  const { getPomDefinitionsOf } = await import("./pomDefinitionsOf");
  const { startSession } = await import("../../../testing/session.testSupport");
  const session = await startSession();
  started = session;
  const definitions = {
    getPomDefinitions: (...names: readonly string[]) =>
      getPomDefinitionsOf(session.registry, ...names),
  };
  return {
    registry: { ...session.registry, registerCompiledPom },
    definitions,
    session,
  };
}

describe("POM definition catalog", () => {
  afterEach(() => {
    started?.stop();
    started = undefined;
  });

  it("discovers child and return POMs that are not mounted, then drops them on disposal", async () => {
    const { definitions, registry, session } = await setup();
    class StartPage {}
    registry.registerCompiledPom(
      StartPage,
      manifest("StartPage", {
        description: "Start here.",
        members: [
          {
            memberName: "sidebar",
            kind: "component",
            access: "field",
            componentClassName: "Sidebar",
            collection: false,
          },
        ],
        tools: [
          {
            ...action("open", "Open a dialog.", ["HiddenDialog"]),
            returnPomLists: ["HiddenDialog"],
          },
        ],
        components: [
          {
            className: "Sidebar",
            description: "A visible child.",
            members: [],
            tools: [],
          },
          {
            className: "HiddenDialog",
            members: [],
            tools: [
              action("HiddenDialog.details", "Open details.", ["DetailsPom"]),
            ],
          },
          { className: "DetailsPom", members: [], tools: [] },
          { className: "UnusedPom", members: [], tools: [] },
        ],
      })
    );
    session.register(StartPage);

    expect(definitions.getPomDefinitions()).toEqual({
      definitions: [
        {
          name: "StartPage",
          description: "Start here.",
          children: [
            {
              memberName: "sidebar",
              kind: "component",
              access: "field",
              componentClassName: "Sidebar",
              collection: false,
            },
          ],
          actions: [
            {
              name: "open",
              toolName: "open",
              description: "Open a dialog.",
              agentDescription: "Open a dialog. Then shows HiddenDialog[].",
              inputSchema: {
                type: "object",
                properties: { value: { type: "string" } },
                required: ["value"],
                additionalProperties: false,
              },
              parameters: [
                { name: "value", optional: false, schema: { type: "string" } },
              ],
              returnPoms: ["HiddenDialog"],
              returnPomLists: ["HiddenDialog"],
            },
          ],
        },
        {
          name: "Sidebar",
          description: "A visible child.",
          children: [],
          actions: [],
        },
        {
          name: "HiddenDialog",
          children: [],
          actions: [
            expect.objectContaining({
              name: "details",
              returnPoms: ["DetailsPom"],
            }),
          ],
        },
        { name: "DetailsPom", children: [], actions: [] },
      ],
    });

    session.unregister(StartPage);
    expect(definitions.getPomDefinitions()).toEqual({ definitions: [] });
  });

  it("uses one result shape for all, named, unknown, and duplicate definitions", async () => {
    const { definitions, registry, session } = await setup();
    class SharedPage {}
    class FirstRoot {}
    class SecondRoot {}
    registry.registerCompiledPom(
      SharedPage,
      manifest("SharedPage", { description: "Shared." })
    );
    session.register(SharedPage);

    expect(definitions.getPomDefinitions()).toEqual({
      definitions: [
        {
          name: "SharedPage",
          description: "Shared.",
          children: [],
          actions: [],
        },
      ],
    });
    expect(definitions.getPomDefinitions("SharedPage")).toEqual({
      definitions: [
        {
          name: "SharedPage",
          description: "Shared.",
          children: [],
          actions: [],
        },
      ],
    });
    expect(definitions.getPomDefinitions("MissingPom")).toEqual({
      definitions: [],
    });

    expect(definitions.getPomDefinitions("SharedPage", "MissingPom")).toEqual({
      definitions: [
        {
          name: "SharedPage",
          description: "Shared.",
          children: [],
          actions: [],
        },
      ],
    });

    // Distinct roots reaching one child class list its definition once.
    const reachingShared = (className: string) =>
      manifest(className, {
        // A return POM the manifest does not carry has no definition.
        tools: [action("open", "Open.", ["SharedChild", "UncompiledPage"])],
        components: [
          {
            className: "SharedChild",
            description: "Shared child.",
            members: [],
            tools: [],
          },
        ],
      });
    registry.registerCompiledPom(FirstRoot, reachingShared("FirstRoot"));
    registry.registerCompiledPom(SecondRoot, reachingShared("SecondRoot"));
    session.register(FirstRoot);
    session.register(SecondRoot);

    expect(definitions.getPomDefinitions("SharedChild")).toEqual({
      definitions: [
        {
          name: "SharedChild",
          description: "Shared child.",
          children: [],
          actions: [],
        },
      ],
    });
    expect(
      definitions.getPomDefinitions().definitions.map(({ name }) => name)
    ).toEqual(["SharedPage", "FirstRoot", "SharedChild", "SecondRoot"]);
  });

  it("rejects runtime-invalid POM definition names", async () => {
    const { definitions } = await setup();

    expect(() => definitions.getPomDefinitions(42 as never)).toThrow(
      "POM definition names must be strings."
    );
    expect(() => definitions.getPomDefinitions(null as never)).toThrow(
      "POM definition names must be strings."
    );
    expect(() => definitions.getPomDefinitions({} as never)).toThrow(
      "POM definition names must be strings."
    );
    expect(() => definitions.getPomDefinitions(true as never)).toThrow(
      "POM definition names must be strings."
    );
    expect(() => definitions.getPomDefinitions(42 as never)).toThrow(
      expect.objectContaining({ name: "ToolInputError", kind: "input" })
    );
  });

  it("keeps definition action descriptions and schemas equal to callable tools", async () => {
    const { definitions, registry, session } = await setup();
    class ToolPage {
      run(value: string) {
        return value;
      }
    }
    const tool = action("run", "Run the operation.");
    registry.registerCompiledPom(
      ToolPage,
      manifest("ToolPage", { tools: [tool] })
    );
    session.register(ToolPage);
    await registry.probeRegisteredPomMembers();

    const definition = definitions.getPomDefinitions("ToolPage");
    const callable = registry.listAvailablePomTools()[0];
    expect(definition).toEqual({
      definitions: [
        {
          name: "ToolPage",
          children: [],
          actions: [
            {
              name: "run",
              toolName: callable?.name,
              description: callable?.authorDescription,
              agentDescription: callable?.agentDescription,
              inputSchema: callable?.inputSchema,
              parameters: [
                { name: "value", optional: false, schema: { type: "string" } },
              ],
              returnPoms: [],
            },
          ],
        },
      ],
    });
  });

  it("gives an action without a description none, not the one agents read", async () => {
    const { definitions, registry, session } = await setup();
    class BarePage {
      run(value: string) {
        return value;
      }
    }
    const { methodName, toolName, parameters } = action("run");
    registry.registerCompiledPom(
      BarePage,
      manifest("BarePage", { tools: [{ methodName, toolName, parameters }] })
    );
    session.register(BarePage);
    await registry.probeRegisteredPomMembers();

    const [definition] = definitions.getPomDefinitions("BarePage").definitions;
    expect(definition?.actions[0]).not.toHaveProperty("description");
    expect(registry.listAvailablePomTools()[0]).not.toHaveProperty(
      "description"
    );
  });

  it("describes an action as its tool does, with no blank description, and keeps every Page Object it returns", async () => {
    const { definitions, registry, session } = await setup();
    class WizardPage {
      next(value: string) {
        return value;
      }
      stay(value: string) {
        return value;
      }
    }
    registry.registerCompiledPom(
      WizardPage,
      manifest("WizardPage", {
        tools: [
          action("WizardPage.next", " ", ["WizardPage", "DonePage"]),
          action("WizardPage.stay", " ", ["WizardPage"]),
        ],
      })
    );
    session.register(WizardPage);
    await registry.probeRegisteredPomMembers();

    const result = definitions.getPomDefinitions("WizardPage").definitions;
    expect(result[0]?.actions).toEqual([
      expect.objectContaining({
        toolName: "WizardPage.next",
        agentDescription: "Shows DonePage.",
        returnPoms: ["WizardPage", "DonePage"],
      }),
      expect.not.objectContaining({ agentDescription: expect.anything() }),
    ]);
    expect(
      result[0]?.actions.map(({ toolName, agentDescription }) => [
        toolName,
        agentDescription,
      ])
    ).toEqual(
      registry
        .listAvailablePomTools()
        .map(({ name, agentDescription }) => [name, agentDescription])
    );
    expect(renderPomDefinitions(result)).toBe(
      [
        "WizardPage",
        "  next(value: string): this | DonePage",
        "",
        "  stay(value: string): this",
      ].join("\n")
    );
  });
});
