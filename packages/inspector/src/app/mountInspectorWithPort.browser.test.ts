import { afterEach, beforeAll, expect, it } from "vitest";
import type { Selectors } from "@playwright/test";
import { createPage, selectors } from "@ayme-dev/playwright-lite";

import { mountInspector } from "./mountInspector";
import { mountInspectorWithPort } from "./mountInspectorWithPort";
import { emptyInspectorState } from "../shared/infrastructure";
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

/** A port that answers with a state it has heard of, and counts what it is asked. */
function fixturePort() {
  const state = { ...emptyInspectorState, revision: 1 };
  const port = {
    requests: [] as string[],
    listeners: 0,
    async request(method: string) {
      port.requests.push(method);
      return method === "getState" ? state : { state };
    },
    subscribe() {
      port.listeners += 1;
      return () => {
        port.listeners -= 1;
      };
    },
  };
  return port;
}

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
