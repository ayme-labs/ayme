import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";

import type { InspectorPageObject } from "@ayme-dev/ayme/inspector";

import { startedAyme } from "../../testing/tools/startedAyme";
import { forest, node } from "../../testing/structure/projected";
import { renderInspector } from "./renderInspector";
import { Inspector } from "../../testing";

// Component tests of the page's two highlights through the whole panel: the
// dashed one follows the pointer in the panel, the solid one follows the
// selection. The runtime is replaced by a fixture host page whose elements
// carry their refs in the page state it looks at, so the evidence covers the
// panel and its runtime wiring only.
// The page's highlights as the runtime's page is asked for them: each
// `ayme-ref=` locator highlighted, with its style. Playwright's own drawing is
// covered by the in-page module's contract and the e2e suite.
const highlighted = vi.hoisted(() => new Map<string, string>());

const page = createPage();
// The panel renders into an open root this test owns.
const inspector = new Inspector(
  page,
  page.locator("[data-ayme-inspector-root]")
);
const unmounts: (() => void)[] = [];

// The host page: an editor whose root holds a title field and a save button.
const hostPage = `
  <section data-ref="e1" data-path="Editor.@root">
    <input data-ref="e2" data-path="Editor.titleInput" aria-label="Title" />
    <button data-ref="e3" data-path="Editor.saveButton">Save</button>
  </section>`;
const structure = forest(
  node(
    { ref: "e1", role: "region", name: "Editor" },
    node({ ref: "e2", role: "textbox", name: "Title" }),
    node({ ref: "e3", role: "button", name: "Save" })
  )
);

const editor: InspectorPageObject = {
  id: "Editor",
  manifest: {
    className: "Editor",
    members: [
      { memberName: "titleInput", kind: "locator", access: "field" },
      { memberName: "saveButton", kind: "locator", access: "field" },
    ],
    components: [],
    tools: [],
  },
  memberObservations: [
    { memberName: "titleInput", kind: "locator", count: 1 },
    { memberName: "saveButton", kind: "locator", count: 1 },
  ],
  presentPaths: [""],
  rootMemberPaths: [],
  tools: [],
};

beforeEach(() => {
  startedAyme.locate = (ref) => ({
    highlight: async ({ style }) => {
      const selector = `ayme-ref=${ref}`;
      highlighted.set(selector, String(style.outline));
      return { dispose: async () => void highlighted.delete(selector) };
    },
  });
  const host = document.createElement("div");
  host.innerHTML = hostPage;
  document.body.append(host);
  unmounts.push(() => host.remove());

  startedAyme.setRegistry({ pageObjects: [editor] });
  startedAyme.setPage({
    projected: structure,
    elementsByRef: new Map(
      [...host.querySelectorAll("[data-ref]")].map((target) => [
        target.getAttribute("data-ref")!,
        target,
      ])
    ),
    targets: [...host.querySelectorAll("[data-path]")].map((target) => ({
      path: target.getAttribute("data-path")!,
      element: target,
      locator: `locator('[data-path="${target.getAttribute("data-path")}"]')`,
    })),
  });

  const inspectorHost = document.createElement("div");
  document.body.append(inspectorHost);
  const unmount = renderInspector(inspectorHost.attachShadow({ mode: "open" }));
  unmounts.push(() => {
    unmount();
    inspectorHost.remove();
  });
});

afterEach(() => {
  for (const unmount of unmounts.splice(0).reverse()) unmount();
  vi.clearAllMocks();
  startedAyme.reset();
  highlighted.clear();
  localStorage.clear();
  sessionStorage.clear();
});

/** Which highlight each host element shows: "hover", "selection", both or none. */
function highlights() {
  return Object.fromEntries(
    ["e1", "e2", "e3"].map((ref) => {
      const outline = highlighted.get(`ayme-ref=${ref}`);
      return [
        ref,
        outline === undefined
          ? "none"
          : outline.includes("dashed")
            ? "hover"
            : "selection",
      ];
    })
  );
}

const objects = inspector.navigator.page;
const member = (name: string) => inspector.detail.model.member(name);

it("highlights what the pointer is over, until it leaves", async () => {
  await objects.object("Editor").hover();

  await expect
    .poll(highlights)
    .toEqual({ e1: "hover", e2: "none", e3: "none" });

  await inspector.navigator.searchBox.hover();

  await expect.poll(highlights).toEqual({ e1: "none", e2: "none", e3: "none" });
});

it("highlights the selection, and moves the highlight with it", async () => {
  await objects.object("Editor").click();
  await inspector.navigator.searchBox.hover();

  await expect
    .poll(highlights)
    .toEqual({ e1: "selection", e2: "none", e3: "none" });

  await member("saveButton").click();
  await inspector.navigator.searchBox.hover();

  await expect
    .poll(highlights)
    .toEqual({ e1: "none", e2: "none", e3: "selection" });
});

it("clears the selection's highlight when nothing on the page is selected", async () => {
  await objects.object("Editor").click();
  await inspector.navigator.searchBox.hover();
  await expect
    .poll(highlights)
    .toEqual({ e1: "selection", e2: "none", e3: "none" });

  await objects.object("Page /").click();

  await expect.poll(highlights).toEqual({ e1: "none", e2: "none", e3: "none" });
});

it("shows both highlights at once", async () => {
  await objects.object("Editor").click();

  await member("saveButton").hover();

  await expect
    .poll(highlights)
    .toEqual({ e1: "selection", e2: "none", e3: "hover" });

  await inspector.navigator.searchBox.hover();

  await expect
    .poll(highlights)
    .toEqual({ e1: "selection", e2: "none", e3: "none" });
});

it("highlights a Run's Interaction's element while it's hovered", async () => {
  // The panel has looked at the page, as before any Run on a loaded page.
  await objects.object("Editor").hover();
  await expect
    .poll(highlights)
    .toEqual({ e1: "hover", e2: "none", e3: "none" });
  await inspector.navigator.searchBox.hover();
  const save = startedAyme.runs.start("Editor.save", {}, "webmcp");
  save.interact({
    operation: "click",
    locator: "getByRole('button', { name: 'Save' })",
    member: "Editor.saveButton",
  });
  save.succeed();
  const target = inspector.runs.latest("Editor.save").interactionTarget(0);
  await expect.poll(() => target.textContent()).toBe("Editor.saveButton");

  await target.hover();

  await expect
    .poll(highlights)
    .toEqual({ e1: "none", e2: "none", e3: "hover" });

  await inspector.navigator.searchBox.hover();

  await expect.poll(highlights).toEqual({ e1: "none", e2: "none", e3: "none" });
});
