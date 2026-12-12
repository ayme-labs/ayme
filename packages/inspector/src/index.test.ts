import { afterEach, expect, it } from "vitest";

import { createPage } from "@ayme-dev/playwright-lite";
import { createAyme, EXCLUDE_ATTRIBUTE, type AymePage } from "@ayme-dev/ayme";
import { inlineInspectorContract } from "@ayme-dev/ayme/inspector";

import { mountInspector } from "./index";
import { inspectorShadowRoot } from "./shared/infrastructure";

const disposals: (() => void)[] = [];

afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose();
  document.body.innerHTML = "";
});

it("mounts one Inspector in a closed Shadow Root and supports disposal and remount", async () => {
  const first = mountInspector();
  const duplicate = mountInspector();
  await Promise.resolve();

  const host = document.body.querySelector("[data-ayme-inspector-host]");
  expect(
    document.body.querySelectorAll("[data-ayme-inspector-host]")
  ).toHaveLength(1);
  expect(host?.tagName).toBe("AYME-INSPECTOR");
  // Closed: the host page cannot reach it; tests use the test-only hook.
  expect(host?.shadowRoot).toBeNull();
  expect(inspectorShadowRoot(host!)?.mode).toBe("closed");

  duplicate.dispose();
  expect(host?.isConnected).toBe(true);
  first.dispose();
  expect(host?.isConnected).toBe(false);

  const remounted = mountInspector();
  await Promise.resolve();
  expect(
    document.body.querySelectorAll("[data-ayme-inspector-host]")
  ).toHaveLength(1);
  remounted.dispose();
});

it("marks its host as an excluded subtree, unless it is mounted for dogfooding", () => {
  const hostOf = () =>
    document.body.querySelector("[data-ayme-inspector-host]")!;

  const panel = mountInspector();
  expect(hostOf().hasAttribute(EXCLUDE_ATTRIBUTE)).toBe(true);
  panel.dispose();

  const dogfooded = mountInspector({ dogfood: true });
  expect(hostOf().hasAttribute(EXCLUDE_ATTRIBUTE)).toBe(false);
  dogfooded.dispose();
});

it("renders the React Inspector and its stylesheet inside the Shadow Root only", () => {
  const headStylesBefore = document.head.querySelectorAll(
    "style, link[rel=stylesheet]"
  ).length;
  const inspector = mountInspector();
  const shadowRoot = inspectorShadowRoot(
    document.body.querySelector("[data-ayme-inspector-host]")!
  );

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

it("excludes the Inspector UI from the runtime's look at the page", async () => {
  document.body.innerHTML = "<main><h1>Consumer application</h1></main>";
  const inspector = mountInspector();
  disposals.push(inspector.dispose);
  await Promise.resolve();
  const runtime = createAyme({
    pageFactory: () => createPage() as unknown as AymePage,
  });
  disposals.push(runtime.start());

  const state = JSON.stringify(
    (await inlineInspectorContract().look()).projected
  );

  expect(state).toContain("Consumer application");
  // The panel is titled and labelled "ayme"; the host page never says it.
  expect(state).not.toContain("ayme");
});
