import { describe, expect, it } from "vitest";

import type {
  InspectorEvent,
  InspectorLook,
  InspectorPageObject,
  InspectorRun,
  ToolInfo,
} from "../shared";
import type { PomDefinition } from "../shared";
import {
  createInspectorContract,
  type InspectorContractPorts,
  type InspectorSession,
} from "./inspectorContract";

const saveTool: ToolInfo = {
  name: "Cart.save",
  authorDescription: "Saves.",
  agentDescription: "Saves the cart.",
  inputSchema: { type: "object", properties: { note: { type: "string" } } },
  group: "pageObject",
  className: "Cart",
  available: true,
};
const unavailable: ToolInfo = {
  name: "Cart.checkout",
  inputSchema: { type: "object" },
  group: "pageObject",
  className: "Cart",
  available: false,
  reason: "Blocked by e12",
};
const run: InspectorRun = {
  id: "1",
  tool: "Cart.save",
  input: { note: "gift" },
  status: "succeeded",
  result: { ok: true },
  startedAt: 10,
  durationMs: 5,
  interactions: [{ operation: "click", locator: "button" }],
  by: "app",
};

const cartPom: InspectorPageObject = {
  id: "cart-1",
  manifest: { className: "Cart", members: [] } as never,
  memberObservations: [],
  presentPaths: ["Cart"],
  rootMemberPaths: [],
  tools: [],
};
const cartDefinition = {
  className: "Cart",
  members: [],
  actions: [],
} as unknown as PomDefinition;
const look: Omit<InspectorLook, "interactionRefs"> = {
  elements: [{ ref: "e3", label: "Save" }],
  targets: [{ path: "Cart.save", locator: "button", ref: "e3" }],
  targetsByRef: { e3: ["Cart.save"] },
  rootedInstances: {},
};

/** A session and the ports around it, each change announced as the real ones do. */
function setup() {
  // The listeners the contract holds on the session's tools and on its runs.
  const listeners = {
    tools: new Set<() => void>(),
    runs: new Set<() => void>(),
  };
  const announce = () =>
    [...listeners.tools, ...listeners.runs].forEach((listener) => listener());
  const subscribeTo =
    (kind: keyof typeof listeners) => (listener: () => void) => {
      listeners[kind].add(listener);
      return () => void listeners[kind].delete(listener);
    };
  const current = {
    tools: [saveTool, unavailable] as readonly ToolInfo[],
    runs: [] as readonly InspectorRun[],
  };
  const calls: unknown[][] = [];
  const session: InspectorSession = {
    tools: {
      list: () => current.tools,
      subscribe: subscribeTo("tools"),
      run: async (name: string, input: unknown, options?: unknown) => {
        calls.push([name, input, options]);
        if (name === "boom") throw new Error("It broke.");
        current.runs = [...current.runs, run];
        announce();
        return {};
      },
    } as unknown as InspectorSession["tools"],
    runs: {
      list: () => current.runs,
      subscribe: subscribeTo("runs"),
    } as unknown as InspectorSession["runs"],
  };
  const highlighted: unknown[] = [];
  // The ref each element in the document has now, by its key.
  const elements = new Map<string, string>();
  // The keys of each keyedRefs call, in order.
  const askedKeys: (readonly string[])[] = [];
  const registry = {
    poms: [cartPom] as readonly InspectorPageObject[],
    definitions: [cartDefinition] as readonly PomDefinition[],
  };
  const registryListeners = new Set<() => void>();
  const ports: InspectorContractPorts = {
    registry: {
      pageObjects: () => registry.poms,
      pomDefinitions: () => registry.definitions,
      subscribe: (listener) => {
        registryListeners.add(listener);
        return () => void registryListeners.delete(listener);
      },
    },
    look: async () => look,
    keyedRefs: async (keys) => {
      askedKeys.push(keys);
      return keys.map((key) => elements.get(key));
    },
    pomDefinitionText: (names) => `text:${names.join(",")}`,
    session,
    highlights: {
      set: async (layer, refs) => void highlighted.push([layer, refs]),
    },
  };
  return {
    contract: createInspectorContract(ports),
    current,
    registry,
    announceRegistry: () => registryListeners.forEach((l) => l()),
    announce,
    calls,
    highlighted,
    elements,
    askedKeys,
    listeners,
  };
}

const roundTrip = (value: unknown) => JSON.parse(JSON.stringify(value));

describe("the Inspector contract the runtime serves", () => {
  it("answers the canonical state: tools and runs", async () => {
    const { contract } = setup();
    const state = await contract.getState();
    expect(state.tools.map((tool) => tool.name)).toEqual([
      "Cart.save",
      "Cart.checkout",
    ]);
    expect(state.runs).toEqual([]);
  });

  it("answers the registry's Page Objects and definitions as plain state", async () => {
    const { contract } = setup();
    const state = await contract.getState();
    expect(state.pageObjects).toEqual([cartPom]);
    expect(state.pomDefinitions).toEqual([cartDefinition]);
  });

  it("raises the revision only when the registry changes", async () => {
    const { contract, registry, announceRegistry } = setup();
    const first = await contract.getState();
    expect((await contract.getState()).revision).toBe(first.revision);
    registry.poms = [];
    announceRegistry();
    const after = await contract.getState();
    expect(after.pageObjects).toEqual([]);
    expect(after.revision).toBeGreaterThan(first.revision);
  });

  it("answers one look at the page, and the definition text", async () => {
    const { contract } = setup();
    expect(await contract.look()).toEqual({ ...look, interactionRefs: {} });
    expect(await contract.pomDefinitionText({ names: ["Cart", "Page"] })).toBe(
      "text:Cart,Page"
    );
  });

  it("names in each look the element each recorded Interaction acted on by its ref now, while it is in the document", async () => {
    const { contract, current, elements } = setup();
    const acted = (elementKey: string) => ({
      operation: "click",
      locator: "getByRole('button').nth(1)",
      member: "Cart.items[1].remove",
      elementKey,
    });
    current.runs = [
      { ...run, interactions: [acted("d1:4"), acted("d1:7")] },
      { ...run, id: "2", interactions: [acted("d1:7")] },
    ];
    elements.set("d1:4", "e9");

    expect((await contract.look()).interactionRefs).toEqual({ "d1:4": "e9" });
  });

  it("asks the page for no element of a recorded Interaction that names none", async () => {
    const { contract, current, askedKeys } = setup();
    current.runs = [run];

    await contract.look();

    // An extra key would cost a call into the page, which can fail while it loads.
    expect(askedKeys).toEqual([[]]);
  });

  it("follows the session's tools and runs only while it has an observer", async () => {
    const { contract, listeners } = setup();
    const observer = () => ({ onEvent: () => {}, onError: () => {} });
    const following = () => [listeners.tools.size, listeners.runs.size];

    const first = contract.subscribe(observer());
    const second = contract.subscribe(observer());
    expect(following()).toEqual([1, 1]);
    first();
    expect(following()).toEqual([1, 1]);
    second();
    expect(following()).toEqual([0, 0]);

    const again = contract.subscribe(observer());
    expect(following()).toEqual([1, 1]);
    again();
  });

  it("keeps a revision until something changes, then raises it", async () => {
    const { contract, current, announce } = setup();
    const first = await contract.getState();
    expect((await contract.getState()).revision).toBe(first.revision);
    current.tools = [saveTool];
    announce();
    expect((await contract.getState()).revision).toBeGreaterThan(
      first.revision
    );
  });

  it("pushes a state event with a higher revision on each change", async () => {
    const { contract, current, announce } = setup();
    const events: InspectorEvent[] = [];
    const stop = contract.subscribe({
      onEvent: (event) => events.push(event),
      onError: () => {},
    });
    current.runs = [run];
    announce();
    stop();
    current.runs = [];
    announce();
    expect(events).toHaveLength(1);
    const [event] = events;
    expect(event).toMatchObject({ type: "state" });
    expect(event!.type === "state" && event!.state.runs).toEqual([run]);
  });

  it("runs a tool as the Caller named and answers the state after it", async () => {
    const { contract, calls } = setup();
    const result = await contract.runTool({
      name: "Cart.save",
      input: { note: "gift" },
      by: "inspector",
    });
    expect(calls[0]).toEqual([
      "Cart.save",
      { note: "gift" },
      { by: "inspector" },
    ]);
    expect(result.state.runs).toEqual([run]);
    expect(result.error).toBeUndefined();
  });

  it("answers a failed Run's error instead of throwing", async () => {
    const { contract } = setup();
    expect((await contract.runTool({ name: "boom" })).error).toBe("It broke.");
  });

  it("highlights refs in a layer", async () => {
    const { contract, highlighted } = setup();
    await contract.highlight({ layer: "pinned", refs: ["e1", "e2"] });
    expect(highlighted).toEqual([["pinned", ["e1", "e2"]]]);
  });

  it("answers every command result and pushes every event as plain JSON", async () => {
    const { contract, announce } = setup();
    const events: InspectorEvent[] = [];
    contract.subscribe({
      onEvent: (event) => events.push(event),
      onError: () => {},
    });
    announce();
    const results = [
      await contract.getState(),
      await contract.runTool({ name: "Cart.save", input: { note: "gift" } }),
      await contract.runTool({ name: "boom" }),
      await contract.highlight({ layer: "hover", refs: ["e1"] }),
      await contract.look(),
      await contract.pomDefinitionText({ names: ["Cart"] }),
    ];
    expect(events.map((event) => event.type)).toContain("state");
    for (const value of [...results, ...events])
      expect(roundTrip(value)).toStrictEqual(value);
  });
});
