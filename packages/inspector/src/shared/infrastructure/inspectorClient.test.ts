import { expect, it } from "vitest";

import type {
  InspectorContract,
  InspectorEvent,
  InspectorObserver,
  InspectorState,
} from "@ayme-dev/ayme/inspector";

import {
  createInspectorClient,
  inspectorClient,
  replaceInspectorTransport,
} from "./inspectorClient";

// Unit tests: the Inspector's contract client over a transport the test
// drives, the way a port or a Session's channel hands it the contract.

const state = (revision: number, tool = "Cart.save"): InspectorState => ({
  revision,
  tools: [
    {
      name: tool,
      inputSchema: { type: "object" },
      group: "pageObject",
      available: true,
    },
  ],
  runs: [],
  pageObjects: [],
  pomDefinitions: [],
});

function transport(initial: InspectorState) {
  const observers = new Set<InspectorObserver>();
  const calls: unknown[] = [];
  const contract: InspectorContract = {
    getState: async () => initial,
    subscribe(observer) {
      observers.add(observer);
      return () => void observers.delete(observer);
    },
    runTool: async (request) => (calls.push(request), { state: initial }),
    highlight: async (request) => (calls.push(request), { state: initial }),
    look: async () => {
      throw new Error("No look in this test.");
    },
    pomDefinitionText: async () => "",
  };
  return {
    contract,
    calls,
    push: (event: InspectorEvent) => observers.forEach((o) => o.onEvent(event)),
    listening: () => observers.size,
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

it("holds the state the transport answers once someone listens", async () => {
  const t = transport(state(3));
  const client = createInspectorClient(t.contract);
  expect(client.current().revision).toBe(0);
  const stop = client.subscribe(() => {});
  await settled();
  expect(client.current().revision).toBe(3);
  stop();
});

it("takes a state event with a higher revision", async () => {
  const t = transport(state(3));
  const client = createInspectorClient(t.contract);
  client.subscribe(() => {});
  await settled();
  t.push({ type: "state", state: state(4, "hover") });
  expect(client.current().tools[0]?.name).toBe("hover");
});

it("never lets an event with a lower revision overwrite the newer state", async () => {
  const t = transport(state(5));
  const client = createInspectorClient(t.contract);
  const heard: number[] = [];
  client.subscribe(() => heard.push(client.current().revision));
  await settled();
  t.push({ type: "state", state: state(4, "stale") });
  expect(client.current().revision).toBe(5);
  expect(client.current().tools[0]?.name).toBe("Cart.save");
  expect(heard).toEqual([5]);
});

it("keeps the newest state when a command's answer is older than an event", async () => {
  const t = transport(state(5));
  const client = createInspectorClient(t.contract);
  client.subscribe(() => {});
  await settled();
  t.push({ type: "state", state: state(7, "newest") });
  await client.runTool({ name: "Cart.save" });
  expect(client.current().revision).toBe(7);
});

it("stops listening to the transport when the last listener leaves", async () => {
  const t = transport(state(1));
  const client = createInspectorClient(t.contract);
  const stopA = client.subscribe(() => {});
  const stopB = client.subscribe(() => {});
  expect(t.listening()).toBe(1);
  stopA();
  expect(t.listening()).toBe(1);
  stopB();
  expect(t.listening()).toBe(0);
});

it("puts back the client a transport replaced only while that transport's client is served", () => {
  const restoreBase = replaceInspectorTransport(transport(state(0)).contract);
  const base = inspectorClient();
  const restoreFirst = replaceInspectorTransport(transport(state(1)).contract);
  restoreFirst();
  expect(inspectorClient()).toBe(base);

  const restoreSecond = replaceInspectorTransport(transport(state(2)).contract);
  const second = inspectorClient();
  restoreFirst();
  expect(inspectorClient()).toBe(second);

  restoreSecond();
  expect(inspectorClient()).toBe(base);

  restoreBase();
  expect(() => inspectorClient()).toThrow("The Inspector has no transport");
});
