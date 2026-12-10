import { rootId } from "../../../testing/agentCalls.testSupport";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AriaRefSchema,
  type StructuralActionId,
  type StructuralTree,
} from "@ayme-dev/core/structural-observation";

import type { PomManifest, ToolManifest } from "../../shared";
import { ayme as model } from "../../page-objects/domain";
import {
  createPage,
  probeRegisteredPomMembers,
} from "../../page-objects/infrastructure";
import { registerCompiledPom } from "../../page-objects/application";
import {
  getInteractionHistory,
  getPageStateSession,
} from "../infrastructure/pageState";
import { refsOfSelectors } from "../../../testing/elementRefs.testSupport";
import { pageOfDocument } from "../infrastructure";
import { rootOf } from "../../../testing/pomRoot.testSupport";
import { agentTools } from "../../../testing/publication.testSupport";
import { createAyme } from "../../runtime";

type ActionResultShape = {
  page_changed: boolean;
  settled: boolean;
  changes?: string;
};

const LOADED_URL = location.href;

describe("Interaction history in Chromium", () => {
  let page: ReturnType<typeof createPage>;
  let stop: (() => void) | undefined;

  const history = () => getInteractionHistory(document);

  beforeEach(() => {
    document.body.innerHTML = "";
    page = createPage();
  });

  afterEach(() => {
    stop?.();
    stop = undefined;
    document.body.innerHTML = "";
  });

  afterAll(() => {
    window.history.replaceState(null, "", LOADED_URL);
  });

  function startRuntime() {
    const ayme = createAyme({ pageFactory: () => page });
    stop = ayme.start();
    return ayme;
  }

  /** A Page Object whose one action appends a paragraph. */
  async function startWithAddingPom() {
    document.body.innerHTML = "<main><h1>List</h1></main>";
    const currentPage = page;
    class App {
      root = currentPage.locator("main");
      add() {
        document
          .querySelector("main")!
          .insertAdjacentHTML("beforeend", "<p>Added by the action</p>");
      }
    }
    model({ root: rootOf })(App);
    registerCompiledPom(App, manifest("App", [action("add", "App.add")]));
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

  const readLedger = () =>
    history().observations.readIdentityLedger(
      history().pageId,
      (ledger) => ledger
    );

  function lastActionId(): StructuralActionId {
    const ids = [...history().actions().keys()];
    if (ids.length === 0) throw new Error("No action was recorded.");
    return ids.at(-1)!;
  }

  async function expectBeforeChangeAfter(actionId: StructuralActionId) {
    const { actionChange } =
      await history().observations.getActionEvidence(actionId);
    expect(actionChange.beforeStructuralTree).toBeDefined();
    expect(actionChange.changeTree.hasAnyChanges()).toBe(true);
    expect(names(actionChange.structuralTree)).toContain("Added by the action");
    expect(names(actionChange.beforeStructuralTree!)).not.toContain(
      "Added by the action"
    );
  }

  it("records a Visit at document load and one per route change", async () => {
    startRuntime();
    const visits = () => history().observations.getVisits();

    expect(visits()).toHaveLength(1);
    expect(visits()[0]!.urls).toEqual([LOADED_URL]);
    await readStructure();
    const firstVisit = await history().observations.getVisitEvidence(
      visits()[0]!.id
    );
    expect(firstVisit.cause).toBe("initial");

    window.history.pushState(null, "", "/orders");
    await expect.poll(() => visits()).toHaveLength(2);
    expect(visits()[1]!.urls).toEqual([new URL("/orders", LOADED_URL).href]);
    await readStructure();
    expect(
      (await history().observations.getVisitEvidence(visits()[1]!.id)).cause
    ).toBe("navigate");

    // A hash change stays in the Visit; going back to it is no new Visit.
    window.history.pushState(null, "", "#details");
    window.history.back();
    await new Promise((resolve) =>
      window.addEventListener("popstate", resolve, { once: true })
    );
    expect(visits()).toHaveLength(2);
    expect(visits()[1]!.urls).toEqual([
      new URL("/orders", LOADED_URL).href,
      new URL("/orders#details", LOADED_URL).href,
    ]);

    window.history.replaceState(null, "", "/customers");
    await expect.poll(() => visits()).toHaveLength(3);
  });

  it("records one action with before, change and after evidence per single-element tool call", async () => {
    document.body.innerHTML = '<main><button id="add">Add</button></main>';
    document.querySelector("#add")!.addEventListener("click", () => {
      document
        .querySelector("main")!
        .insertAdjacentHTML("beforeend", "<p>Added by the action</p>");
    });
    startRuntime();
    const addRef = refFor(await readStructure(), "Add");
    const actionsBefore = history().actions().size;

    const result = await act("click", { target: addRef });

    expect(result.changes).toContain("Added by the action");
    expect(history().actions().size).toBe(actionsBefore + 1);
    const actionId = lastActionId();
    expect(history().actions().get(actionId)).toEqual({
      tool: "click",
      args: { target: addRef },
      targetRef: addRef,
    });
    await expectBeforeChangeAfter(actionId);
  });

  it("records one action with before, change and after evidence per Page Object Tool call", async () => {
    await startWithAddingPom();
    await readStructure();
    const actionsBefore = history().actions().size;

    const result = await act("App.add", {
      id: await rootId("App"),
      args: {},
    });

    expect(result.changes).toContain("Added by the action");
    expect(history().actions().size).toBe(actionsBefore + 1);
    const actionId = lastActionId();
    expect(history().actions().get(actionId)).toEqual({
      tool: "App.add",
      args: {},
    });
    await expectBeforeChangeAfter(actionId);
  });

  it("keeps ref identities in the identity ledger with the action a node appeared after", async () => {
    document.body.innerHTML = '<main><button id="add">Add</button></main>';
    document.querySelector("#add")!.addEventListener("click", () => {
      const add = document.querySelector("#add")!;
      add.replaceWith(add.cloneNode(true));
      document
        .querySelector("main")!
        .insertAdjacentHTML("beforeend", "<button>Added</button>");
    });
    startRuntime();
    const addRef = refFor(await readStructure(), "Add");

    const result = await act("click", { target: addRef });
    const actionId = lastActionId();
    const ledger = await readLedger();

    expect(result.changes).toContain("Added");
    const addedRef = refFor(await readStructure(), "Added");
    expect(ledger.lifecycle(addedRef)?.appeared.afterActionId).toBe(actionId);
    // The re-rendered button got a new ref; the old one is an alias of it.
    const resolved = ledger.resolve(addRef);
    if (resolved.status !== "resolved")
      throw new Error(`Expected ${addRef} to resolve, got ${resolved.reason}.`);
    expect(resolved.currentRef).not.toBe(addRef);
    expect(await refsOfSelectors("#add")).toEqual([resolved.currentRef]);
  });

  it("attributes a node that appeared on its own between two actions to the earlier action", async () => {
    document.body.innerHTML = '<main><button id="save">Save</button></main>';
    startRuntime();
    await act("click", { target: refFor(await readStructure(), "Save") });
    const earlier = lastActionId();

    document
      .querySelector("main")!
      .insertAdjacentHTML("beforeend", '<p id="note">Saved elsewhere</p>');
    // An action with no target captures the page only as its before.
    await act("press_key", { key: "a" });
    expect(lastActionId()).not.toBe(earlier);
    const [noteRef] = await refsOfSelectors("#note");
    if (!noteRef) throw new Error("Expected a ref for the note.");
    const ledger = await readLedger();

    expect(ledger.lifecycle(noteRef)?.appeared.afterActionId).toBe(earlier);
  });

  it("records the action and Visit a node disappeared in", async () => {
    document.body.innerHTML =
      '<main><p id="draft">Unsaved draft</p><button id="discard">Discard</button></main>';
    document.querySelector("#discard")!.addEventListener("click", () => {
      document.querySelector("#draft")!.remove();
    });
    startRuntime();
    const structure = await readStructure();
    const [draftRef] = await refsOfSelectors("#draft");
    if (!draftRef) throw new Error("Expected a ref for the draft paragraph.");

    await act("click", {
      target: refFor(structure, "Discard"),
    });
    const ledger = await readLedger();

    expect(ledger.resolve(draftRef)).toMatchObject({
      status: "unresolved",
      reason: "removed",
    });
    expect(ledger.lifecycle(draftRef)?.disappeared).toEqual({
      visitId: history().observations.currentVisitIdForPage(history().pageId),
      afterActionId: lastActionId(),
    });
  });

  it("resolves a ref taken before a same-document route change after it", async () => {
    document.body.innerHTML = '<main><button id="save">Save</button></main>';
    startRuntime();
    const saveRef = refFor(await readStructure(), "Save");
    const visitsBefore = history().observations.getVisits().length;

    window.history.pushState(null, "", "/continuity");
    const save = document.querySelector("#save")!;
    save.replaceWith(save.cloneNode(true));
    await expect
      .poll(() => history().observations.getVisits().length)
      .toBe(visitsBefore + 1);

    const [resolution] = await getPageStateSession(document).resolveRefs([
      saveRef,
    ]);
    if (resolution?.status !== "resolved")
      throw new Error(`Expected ${saveRef} to resolve after the route change.`);
    await expect
      .poll(() =>
        pageOfDocument(document)
          .locator(`ayme-ref=${resolution.node.ref}`)
          .evaluate((element) => element.id)
      )
      .toBe("save");
  });

  it("reports the new route's page in the Change Record of an action that navigates", async () => {
    document.body.innerHTML = '<main><a href="#" id="next">Orders</a></main>';
    document.querySelector("#next")!.addEventListener("click", (event) => {
      event.preventDefault();
      window.history.pushState(null, "", "/orders-page");
      document.querySelector("main")!.innerHTML = "<h1>Orders page</h1>";
    });
    startRuntime();
    const visitsBefore = history().observations.getVisits().length;

    const result = await act("click", {
      target: refFor(await readStructure(), "Orders", "link"),
    });

    expect(history().observations.getVisits()).toHaveLength(visitsBefore + 1);
    expect(result.changes).toContain("Orders page");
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

function names(tree: StructuralTree): string[] {
  return tree
    .getAllNodes()
    .flatMap((node) => [
      node.name,
      ...node.children.filter((child) => typeof child === "string"),
    ]);
}

function refFor(text: string, accessibleName: string, role = "button") {
  const escapedName = accessibleName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const ref = text.match(
    new RegExp(`(?:^|\\s)(e\\d+) ${role} "${escapedName}"`)
  )?.[1];
  if (!ref) throw new Error(`Expected a Structural Ref for ${accessibleName}.`);
  return AriaRefSchema.parse(ref);
}
