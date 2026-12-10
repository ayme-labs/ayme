import { rootId } from "../../../testing/agentCalls.testSupport";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AriaRefSchema } from "@ayme-dev/core/structural-observation";

import type { PomManifest, ToolManifest } from "../../shared";
import { ayme as model } from "../../page-objects/domain";
import {
  createPage,
  probeRegisteredPomMembers,
} from "../../page-objects/infrastructure";
import { registerCompiledPom } from "../../page-objects/application";
import { refsOfSelectors } from "../../../testing/elementRefs.testSupport";
import { rootOf } from "../../../testing/pomRoot.testSupport";
import { agentTools } from "../../../testing/publication.testSupport";
import { createAyme } from "../../runtime";

type ActionResultShape = {
  page_changed: boolean;
  settled: boolean;
  changes_before?: string;
  changes?: string;
};

const TOAST = '<div role="status">Background toast</div>';

describe("Change Record baseline in Chromium", () => {
  let page: ReturnType<typeof createPage>;
  let stop: (() => void) | undefined;

  beforeEach(() => {
    document.body.innerHTML = "";
    page = createPage();
  });

  afterEach(() => {
    stop?.();
    stop = undefined;
    document.body.innerHTML = "";
  });

  function startRuntime() {
    const runtime = createAyme({ pageFactory: () => page });
    stop = runtime.start();
    return runtime;
  }

  /** Register a Page Object whose only action leaves the page untouched. */
  async function startWithNoopPom() {
    document.body.innerHTML = '<main><button id="act">Act</button></main>';
    const currentPage = page;
    class App {
      root = currentPage.locator("main");
      noop() {}
    }
    model({ root: rootOf })(App);
    registerCompiledPom(App, manifest("App", [action("noop", "App.noop")]));
    startRuntime().pom.register(App);
    // Its tool is published once a probe finds the Page Object available.
    await probeRegisteredPomMembers();
  }

  async function readStructure(): Promise<string> {
    const context = (await agentTools().call("snapshot", {})) as {
      structure: string;
    };
    return context.structure;
  }

  async function act(
    name: string,
    input: Record<string, unknown>
  ): Promise<ActionResultShape> {
    return (await agentTools().call(name, input)) as ActionResultShape;
  }

  // --- A change between the caller's read and its next action ---

  it("reports a change made after snapshot in the click's Change Record", async () => {
    document.body.innerHTML = '<button id="act">Act</button>';
    startRuntime();

    const actRef = refFor(await readStructure(), "Act");
    document.body.insertAdjacentHTML("beforeend", TOAST);

    const result = await act("click", { target: actRef });

    expect(result.page_changed).toBe(true);
    expect(result.changes_before).toContain("Background toast");
    expect(result.changes).not.toContain("Background toast");
  });

  it("reports a change made after snapshot in the fill's Change Record", async () => {
    document.body.innerHTML = '<input id="name" aria-label="Name">';
    startRuntime();

    const nameRef = refFor(await readStructure(), "Name", "textbox");
    document.body.insertAdjacentHTML("beforeend", TOAST);

    const result = await act("fill", {
      target: nameRef,
      text: "Ada",
    });

    expect(result.page_changed).toBe(true);
    expect(result.changes_before).toContain("Background toast");
    expect(result.changes).toContain("Ada");
  });

  it("reports a change made after snapshot in a Page Object Tool's Change Record", async () => {
    await startWithNoopPom();

    await readStructure();
    document.body.insertAdjacentHTML("beforeend", TOAST);

    const result = await act("App.noop", {
      id: await rootId("App"),
      args: {},
    });

    // The action itself changed nothing: only the first part has a change.
    expect(result.page_changed).toBe(true);
    expect(result.changes_before).toContain("Background toast");
    expect(result.changes).toBeUndefined();
  });

  it("starts the second Change Record from the first action's Settled Page", async () => {
    document.body.innerHTML = `
      <button id="first">First</button>
      <button id="second">Second</button>
    `;
    document.querySelector("#first")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        "<p>Result of the first action</p>"
      );
    });
    startRuntime();

    const structure = await readStructure();
    const firstRef = refFor(structure, "First");
    const secondRef = refFor(structure, "Second");

    const first = await act("click", { target: firstRef });
    expect(first.changes).toContain("Result of the first action");

    document.body.insertAdjacentHTML("beforeend", TOAST);

    const second = await act("click", { target: secondRef });
    expect(second.page_changed).toBe(true);
    expect(second.changes_before).toContain("Background toast");
    expect(second.changes_before).not.toContain("Result of the first action");
  });

  // --- A capture ayme makes for itself must not consume the change ---

  it("keeps the Change Record complete when the inspector captures in between", async () => {
    document.body.innerHTML = '<button id="act">Act</button>';
    startRuntime();

    const actRef = refFor(await readStructure(), "Act");
    document.body.insertAdjacentHTML("beforeend", TOAST);
    await refsOfSelectors("#act");

    const result = await act("click", { target: actRef });

    expect(result.page_changed).toBe(true);
    expect(result.changes_before).toContain("Background toast");
  });

  it("reports page_changed false when neither the action nor the page changed anything", async () => {
    document.body.innerHTML = '<button id="act">Act</button>';
    // Focus first: the click would otherwise move focus, a change of its own.
    await page.locator("#act").focus();
    startRuntime();

    const result = await act("click", {
      target: refFor(await readStructure(), "Act"),
    });

    expect(result.page_changed).toBe(false);
    expect(result.changes).toBeUndefined();
  });
});

const action = (methodName: string, toolName: string): ToolManifest => ({
  methodName: methodName.split(".").at(-1)!,
  toolName,
  description: methodName,
  parameters: [],
});

const manifest = (className: string, tools: ToolManifest[]): PomManifest => ({
  className,
  members: [{ memberName: "root", kind: "locator", access: "field" }],
  tools,
  components: [],
});

function refFor(text: string, accessibleName: string, role = "button") {
  const escapedName = accessibleName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const ref = text.match(
    new RegExp(`(?:^|\\s)(e\\d+) ${role} "${escapedName}"`)
  )?.[1];
  if (!ref) throw new Error(`Expected a Structural Ref for ${accessibleName}.`);
  return AriaRefSchema.parse(ref);
}
