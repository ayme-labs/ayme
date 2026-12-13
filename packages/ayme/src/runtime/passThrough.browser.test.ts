import { afterEach, expect, it, vi } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";

import { registerCompiledPom } from "../page-objects/application";
import { EXCLUDE_ATTRIBUTE, HIT_TEST_THROUGH_ATTRIBUTE } from "../shared";
import { createAyme, type AymePage } from "../index";

// The Inspector stays out of this test: its mount is replaced by a stand-in,
// so the session's own instrumentation is all that runs.
vi.mock("./inspector", () => ({
  loadInspector: async () => ({
    mountInspector: () => ({ dispose() {} }),
  }),
}));

// The runtime's Pages on a real page: while a session is started, a Page
// Object's click reaches a button an excluded subtree, such as the
// Inspector's panel, covers.

const disposals: (() => void)[] = [];

afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose();
  document.body.innerHTML = "";
});

/**
 * A button under an excluded subtree that covers the whole viewport and, as
 * the Inspector's host does, lets pointer events through while it carries
 * the hit-test mark.
 */
function coveredButton() {
  document.body.innerHTML = `
    <style>[${HIT_TEST_THROUGH_ATTRIBUTE}] { pointer-events: none; }</style>
    <button>Go</button>
    <div ${EXCLUDE_ATTRIBUTE} style="position: fixed; inset: 0;"></div>
  `;
  let clicks = 0;
  document
    .querySelector("button")!
    .addEventListener("click", () => (clicks += 1));
  return () => clicks;
}

/** Whether a click from `page` reached the covered button within a second. */
async function clickedThrough(page: AymePage) {
  const clicks = coveredButton();
  await page
    .getByRole("button", { name: "Go" })
    .click({ timeout: 1000 })
    .catch(() => {});
  return clicks() === 1;
}

/** A Page Object class with no members, registered under `className`. */
function model(className: string) {
  const Model = class {
    constructor(readonly page: AymePage) {}
  };
  registerCompiledPom(Model, {
    className,
    components: [],
    members: [],
    tools: [],
  });
  return Model;
}

it("instruments a supplied Page before constructing the first Page Object", async () => {
  const Model = model("Model");
  const suppliedPage = createPage() as unknown as AymePage;
  const runtime = createAyme({ pageFactory: () => suppliedPage });
  disposals.push(runtime.start());
  const instance = runtime.pom.get(Model);

  expect(await clickedThrough(instance.page)).toBe(true);
});

it("instruments the default Page before constructing the first Page Object", async () => {
  const Model = model("DefaultModel");
  const runtime = createAyme();
  disposals.push(runtime.start());
  const instance = runtime.pom.get(Model);

  expect(await clickedThrough(instance.page)).toBe(true);
});

it("stops letting clicks through when the session stops, and resumes after a restart", async () => {
  const Model = model("DisposableModel");
  const runtime = createAyme();
  let stop = runtime.start();
  disposals.push(() => stop());
  const instance = runtime.pom.get(Model);
  expect(await clickedThrough(instance.page)).toBe(true);

  stop();
  expect(await clickedThrough(instance.page)).toBe(false);

  stop = runtime.start();
  expect(await clickedThrough(instance.page)).toBe(true);
});
