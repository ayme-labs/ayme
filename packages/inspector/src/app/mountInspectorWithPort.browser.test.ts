import { afterEach, expect, it } from "vitest";
import type { Selectors } from "@playwright/test";
import type { AymePage } from "@ayme-dev/ayme";
import { createPage, selectors } from "@ayme-dev/playwright-lite";
import {
  createNodeHost,
  inspectorPortOf,
  registerCompiledPom,
} from "@ayme-dev/ayme/internal";

import { mountInspectorWithPort } from "./mountInspectorWithPort";
import { Inspector, registerInspectorSelectors } from "../../testing";

// Component tests: the panel mounted in this page over a Node Host's port, as
// the hosted playground mounts it, with no ayme runtime in the page.

/** A counter the test's page shows, and its Page Object. */
class Counter {
  constructor(readonly page: AymePage) {}
  async add() {
    await this.page.getByRole("button", { name: "Add one" }).click();
  }
}
registerCompiledPom(Counter, {
  className: "Counter",
  members: [],
  tools: [{ methodName: "add", toolName: "Counter.add", parameters: [] }],
  components: [],
});

const page = createPage() as unknown as AymePage;
const inspector = new Inspector(page as never);
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  document.body.innerHTML = "";
  localStorage.clear();
});

async function mount() {
  document.body.innerHTML = `<button onclick="this.nextElementSibling.textContent++">Add one</button><output>0</output>`;
  await registerInspectorSelectors(selectors as unknown as Selectors);
  const host = createNodeHost({ page, pageObjects: [Counter] }, selectors);
  cleanups.push(await host.start());
  const mounted = mountInspectorWithPort(inspectorPortOf(host));
  cleanups.push(mounted.dispose);
  await inspector.open();
  return mounted;
}

it("runs a tool from the panel through the port, with no Connections pill", async () => {
  await mount();

  await (await inspector.tool("Counter.add")).run({});

  await expect
    .poll(() => document.querySelector("output")?.textContent)
    .toBe("1");
  expect(await inspector.header.connections.root.count()).toBe(0);
});

it("docks the panel beside the page and remembers it", async () => {
  await mount();

  await inspector.header.layoutMenu.choose("Dock left");

  await expect
    .poll(() => getComputedStyle(document.documentElement).paddingLeft)
    .not.toBe("0px");
  expect(localStorage.getItem("ayme-inspector:preferences")).toContain(
    '"layout":"left"'
  );
});

it("takes the panel off the page when disposed", async () => {
  const mounted = await mount();

  mounted.dispose();

  expect(document.querySelector("[data-ayme-inspector-host]")).toBeNull();
});
