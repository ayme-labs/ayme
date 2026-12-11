import { afterEach, beforeAll, expect, it } from "vitest";
import type { Selectors } from "@playwright/test";
import type { InspectorLook } from "@ayme-dev/ayme/inspector";
import { createPage, selectors } from "@ayme-dev/playwright-lite";

import { mountInspector } from "./mountInspector";
import { mountInspectorWithPort } from "./mountInspectorWithPort";
import { emptyInspectorState, inspectorClient } from "../shared/infrastructure";
import { Inspector, registerInspectorSelectors } from "../../testing";

// Component tests: the panel mounted in this page over a port the test
// serves, as the hosted playground mounts it over its Node Host's.

beforeAll(() => registerInspectorSelectors(selectors as unknown as Selectors));

const page = createPage();
const inspector = new Inspector(page as never);
const disposals: (() => void)[] = [];

afterEach(() => {
  for (const dispose of disposals.splice(0).reverse()) dispose();
  localStorage.clear();
});

/**
 * A port that answers as the contract does, from a state it has heard of and
 * an empty page, records what it is asked, and sends its listeners the events
 * a test emits.
 */
function fixturePort() {
  const state = { ...emptyInspectorState, revision: 1 };
  const look: InspectorLook = {
    projected: { roots: [] },
    refs: [],
    targets: [],
    targetsByRef: {},
    rootedInstances: {},
    interactionRefs: {},
  };
  const answers: Record<string, unknown> = {
    getState: state,
    look,
    pomDefinitionText: "export class Cart {}",
  };
  const listeners = new Set<(event: unknown) => void>();
  const port = {
    look,
    requests: [] as string[],
    sent: [] as [method: string, params: unknown][],
    get listeners() {
      return listeners.size;
    },
    emit: (event: unknown) => listeners.forEach((listener) => listener(event)),
    async request(method: string, params?: unknown) {
      port.requests.push(method);
      port.sent.push([method, params]);
      return method in answers ? answers[method] : { state };
    },
    subscribe(listener: (event: unknown) => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return port;
}

/**
 * Holds each Run `port` is asked for until the test ends it, as the runtime
 * answers `runTool` once the Run ended.
 */
function holdRuns(port: ReturnType<typeof fixturePort>) {
  const runs: {
    end(answer: unknown): void;
    refuse(error: Error): void;
  }[] = [];
  const request = port.request;
  port.request = (method: string, params?: unknown) =>
    method === "runTool"
      ? new Promise((end, refuse) => runs.push({ end, refuse }))
      : request(method, params);
  return runs;
}

const hostOf = () => document.querySelector("[data-ayme-inspector-host]")!;

function mount(port = fixturePort()) {
  const mounted = mountInspectorWithPort(port);
  disposals.push(mounted.dispose);
  return { port, mounted };
}

it("follows the port while mounted, with no Connections pill, and lets go of it once disposed", async () => {
  const { port, mounted } = mount();

  await inspector.open();
  expect(port.requests).toContain("getState");
  expect(port.listeners).toBe(1);
  expect(await inspector.header.connections.root.count()).toBe(0);

  mounted.dispose();

  expect(document.querySelector("[data-ayme-inspector-host]")).toBeNull();
  expect(port.listeners).toBe(0);
});

it("sends the panel's commands through the port by the contract's names, and hands it the port's events", async () => {
  const { port } = mount();
  const client = inspectorClient();
  const stop = client.subscribe(() => {});

  port.emit({
    type: "state",
    state: { ...emptyInspectorState, revision: 7 },
  });
  expect(client.current().revision).toBe(7);

  await client.runTool({ name: "Cart.save", input: { id: 1 } });
  await client.highlight("pinned", ["e1"]);
  await client.demo(true);
  expect(await client.look()).toEqual(port.look);
  expect(await client.pomDefinitionText(["Cart"])).toBe("export class Cart {}");
  stop();

  expect(port.sent).toEqual(
    expect.arrayContaining([
      ["runTool", { name: "Cart.save", input: { id: 1 } }],
      ["highlight", { layer: "pinned", refs: ["e1"] }],
      ["demo", { on: true }],
      ["look", undefined],
      ["pomDefinitionText", { names: ["Cart"] }],
    ])
  );
});

it("leaves the panel mounted after it the client it had before", async () => {
  const { port, mounted } = mount();
  await inspector.open();
  mounted.dispose();
  port.requests.length = 0;

  disposals.push(mountInspector().dispose);
  await inspector.open();

  expect(port.requests).toEqual([]);
  expect(await inspector.header.connections.root.count()).toBe(1);
});

it("refuses a second Inspector in the page, from either entry", () => {
  const { mounted } = mount();

  expect(() => mountInspectorWithPort(fixturePort())).toThrow(
    "The Inspector is already mounted in this page."
  );
  expect(() => mountInspector()).toThrow(
    "The Inspector is already mounted in this page."
  );
  mounted.dispose();

  disposals.push(mountInspector().dispose);
  expect(() => mountInspectorWithPort(fixturePort())).toThrow(
    "The Inspector is already mounted in this page."
  );
});

it("leaves the page's panel alone when one disposed before it is disposed again", () => {
  const first = mount();
  first.mounted.dispose();
  mount();

  first.mounted.dispose();

  expect(document.querySelector("[data-ayme-inspector-host]")).not.toBeNull();
  expect(() => mountInspector()).toThrow(
    "The Inspector is already mounted in this page."
  );
});

it("lets clicks through to the page while a Run it started runs, until the Run ends, fails or is refused", async () => {
  const { port } = mount();
  const runs = holdRuns(port);
  await inspector.open();
  const box = (await inspector.panel.boundingBox())!;
  const hit = () =>
    document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      ?.localName;
  const answer = { state: { ...emptyInspectorState, revision: 2 } };
  expect(hit()).toBe("ayme-inspector");

  const ended = inspectorClient().runTool({ name: "Cart.save" });
  expect(hit()).not.toBe("ayme-inspector");
  runs[0]!.end(answer);
  await ended;
  expect(hit()).toBe("ayme-inspector");

  const failed = inspectorClient().runTool({ name: "Cart.save" });
  const refused = inspectorClient()
    .runTool({ name: "Cart.save" })
    .catch(() => {});
  runs[1]!.end({ ...answer, error: "Cart.save failed." });
  await failed;
  // The other Run still runs.
  expect(hostOf().hasAttribute("inert")).toBe(true);
  runs[2]!.refuse(new Error("Cart.save is not available."));
  await refused;
  expect(hostOf().hasAttribute("inert")).toBe(false);
});

it("leaves nothing in the page's way once disposed while a Run runs", async () => {
  const { port, mounted } = mount();
  const runs = holdRuns(port);
  const run = inspectorClient().runTool({ name: "Cart.save" });

  mounted.dispose();

  expect(document.querySelector("[data-ayme-inspector-host]")).toBeNull();
  runs[0]!.end({ state: { ...emptyInspectorState, revision: 2 } });
  await run;
  mount();
  expect(hostOf().hasAttribute("inert")).toBe(false);
});
