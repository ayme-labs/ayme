import { afterEach, beforeEach, expect, it } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";

import { forest, node } from "../../testing/structure/projected";
import { startedAyme } from "../../testing/tools/startedAyme";
import { renderInspector } from "./renderInspector";
import { Inspector } from "../../testing";

// Component tests: a node's single-element tools while WebMCP is on but
// publishes nothing, as in a browser without WebMCP. The runtime is replaced
// by a look at the host page, live single-element tools that are not
// published, and the refs each can take, so the evidence covers the panel and
// its runtime wiring.
const page = createPage();
const inspector = new Inspector(
  page,
  page.locator("[data-ayme-inspector-root]")
);
const unmounts: (() => void)[] = [];

beforeEach(() => {
  const browserTool = (name: string) => ({
    name,
    description: `${name} by ref.`,
    inputSchema: { type: "object" as const },
    group: "browser" as const,
    available: true,
  });
  startedAyme.tools.list.mockReturnValue([
    browserTool("click"),
    browserTool("fill"),
  ]);
  startedAyme.webMCP.publicationStatus = {
    state: "unavailable",
    message: "This browser has no WebMCP.",
  };
  startedAyme.setPage({
    projected: forest(
      node(
        { ref: "e1", role: "main" },
        node({ ref: "e2", role: "textbox", name: "Name" }),
        node({ ref: "e3", role: "button", name: "Save" })
      )
    ),
    elementToolTargets: { click: ["e2", "e3"], fill: ["e2"] },
  });
  const host = document.createElement("div");
  document.body.append(host);
  const unmount = renderInspector(host.attachShadow({ mode: "open" }));
  unmounts.push(() => {
    unmount();
    host.remove();
  });
});

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
  localStorage.clear();
  sessionStorage.clear();
});

it("offers a node its live single-element tools while the browser publishes nothing", async () => {
  await inspector.navigator.showStructure();

  await inspector.structure.pick("e2");

  await expect.poll(() => inspector.detail.node.tool("fill").count()).toBe(1);
  expect(await inspector.detail.node.tool("click").count()).toBe(1);
});

it("offers a node only the live single-element tools that can take its ref", async () => {
  await inspector.navigator.showStructure();

  await inspector.structure.pick("e3");

  await expect.poll(() => inspector.detail.node.tool("click").count()).toBe(1);
  expect(await inspector.detail.node.tool("fill").count()).toBe(0);
});

it("shows no page structure and no Browser Tools while WebMCP is off", async () => {
  startedAyme.webMCP.publicationStatus = {
    state: "disabled",
    message: "WebMCP publication is disabled.",
  };
  startedAyme.announce();

  await expect.poll(() => inspector.navigator.page.treeSwitch.count()).toBe(0);
  expect(await inspector.navigator.page.objectTree.count()).toBe(1);
  expect(await inspector.navigator.page.shownTree()).toBe("Page Objects");
  await inspector.navigator.showLens("Tools");
  await expect.poll(() => inspector.navigator.tools.listed()).toEqual({});
});

it("sends a selected ref back to the page, with its tools, once WebMCP is off", async () => {
  await inspector.navigator.showStructure();
  await inspector.structure.pick("e2");
  await expect.poll(() => inspector.detail.node.tool("fill").count()).toBe(1);

  startedAyme.webMCP.publicationStatus = {
    state: "disabled",
    message: "WebMCP publication is disabled.",
  };
  startedAyme.announce();

  await expect
    .poll(() => inspector.detail.model.title.textContent())
    .toBe("Page /");
  expect(await inspector.detail.node.root.count()).toBe(0);
  expect(await inspector.navigator.page.shownTree()).toBe("Page Objects");
});
