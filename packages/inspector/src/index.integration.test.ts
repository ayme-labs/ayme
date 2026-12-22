import { afterEach, expect, it } from "vitest";

import { createPage, selectors } from "@ayme-dev/playwright-lite";
import { EXCLUDE_ATTRIBUTE } from "@ayme-dev/ayme";
import {
  createNodeHost,
  inspectorPortOf,
  registerCompiledPom,
} from "@ayme-dev/ayme/internal";

import { mountInspectorWithPort } from "./index";
import {
  emptyInspectorState,
  inspectorShadowRoot,
} from "./shared/infrastructure";

const disposals: (() => void)[] = [];

afterEach(() => {
  for (const dispose of disposals.splice(0).reverse()) dispose();
  document.body.innerHTML = "";
});

/** A port that answers as the contract does for an empty page. */
function emptyPort() {
  const state = { ...emptyInspectorState, revision: 1 };
  return {
    request: async (method: string) =>
      method === "getState" ? state : { state },
    subscribe: () => () => {},
  };
}

const hostOf = () => document.body.querySelector("[data-ayme-inspector-host]");

it("mounts one Inspector in a closed Shadow Root and supports disposal and remount", async () => {
  const first = mountInspectorWithPort(emptyPort());
  await Promise.resolve();

  const host = hostOf();
  expect(
    document.body.querySelectorAll("[data-ayme-inspector-host]")
  ).toHaveLength(1);
  expect(host?.tagName).toBe("AYME-INSPECTOR");
  // Closed: the host page cannot reach it; tests use the test-only hook.
  expect(host?.shadowRoot).toBeNull();
  expect(inspectorShadowRoot(host!)?.mode).toBe("closed");

  first.dispose();
  expect(host?.isConnected).toBe(false);

  const remounted = mountInspectorWithPort(emptyPort());
  await Promise.resolve();
  expect(
    document.body.querySelectorAll("[data-ayme-inspector-host]")
  ).toHaveLength(1);
  remounted.dispose();
});

it("marks its host as an excluded subtree", () => {
  disposals.push(mountInspectorWithPort(emptyPort()).dispose);

  expect(hostOf()!.hasAttribute(EXCLUDE_ATTRIBUTE)).toBe(true);
});

it("renders the React Inspector and its stylesheet inside the Shadow Root only", () => {
  const headStylesBefore = document.head.querySelectorAll(
    "style, link[rel=stylesheet]"
  ).length;
  const inspector = mountInspectorWithPort(emptyPort());
  const shadowRoot = inspectorShadowRoot(hostOf()!);

  expect(
    shadowRoot?.querySelector('aside[aria-label="ayme"] h2')?.textContent
  ).toBe("ayme");
  const style = shadowRoot?.querySelector("style[data-ayme-inspector-style]");
  expect(style?.textContent).toContain("--background");
  expect(style?.textContent).toContain(":host");
  expect(
    shadowRoot?.querySelector(
      "[data-ayme-inspector-root] [data-ayme-inspector-portal]"
    )
  ).not.toBeNull();
  // No style reaches the host document: highlights are Playwright's overlay.
  expect(
    document.head.querySelectorAll("style, link[rel=stylesheet]")
  ).toHaveLength(headStylesBefore);

  inspector.dispose();
  expect(shadowRoot?.childNodes).toHaveLength(0);
});

it("leaves the Inspector UI out of the look of the engine the page hosts", async () => {
  document.body.innerHTML = "<main><h1>Consumer application</h1></main>";
  // The playground's shape: a Node Host over a Playwright Lite page of this
  // document, and the panel over its Inspector port.
  class Shell {
    constructor(private readonly page: ReturnType<typeof createPage>) {}
    get buttonsAndHeadings() {
      return this.page.locator("h1, h2, button");
    }
  }
  registerCompiledPom(Shell, {
    className: "Shell",
    members: [
      { memberName: "buttonsAndHeadings", kind: "locator", access: "getter" },
    ],
    tools: [],
    components: [],
  });
  const ayme = createNodeHost(
    { page: createPage(), pageObjects: [Shell] },
    selectors
  );
  disposals.push(await ayme.start());
  const port = inspectorPortOf(ayme);
  disposals.push(mountInspectorWithPort(port).dispose);
  await Promise.resolve();

  const look = (await port.request("look", undefined)) as {
    projected: unknown;
  };
  const state = JSON.stringify(look.projected);

  expect(state).toContain("Consumer application");
  // The panel is titled and labelled "ayme"; the host page never says it.
  expect(state).not.toContain("ayme");
});
