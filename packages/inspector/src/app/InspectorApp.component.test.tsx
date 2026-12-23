import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cdp } from "vitest/browser";
// The Playwright provider gives `cdp()` its calls.
import type {} from "@vitest/browser-playwright";
import { createPage } from "@ayme-dev/playwright-lite";

import {
  RuntimeStateError,
  ToolInputError,
  type RegisteredPomTool,
} from "@ayme-dev/ayme";
import type { InspectorPageObject } from "@ayme-dev/ayme/inspector";

import { renderInspector } from "./renderInspector";
import { forest, node } from "../../testing/structure/projected";
import { startedAyme } from "../../testing/tools/startedAyme";
import { Inspector } from "../../testing";

// Component tests of the whole panel, driven through the Inspector POM on
// playwright-lite. The runtime's
// registry is replaced with fixture Page Objects, so the evidence covers the
// panel and its runtime wiring only.
function saveTool(pomId: string): RegisteredPomTool {
  return {
    className: pomId,
    rooted: false,
    methodName: "save",
    name: "Editor.save",
    authorDescription: "Save the editor.",
    agentDescription: "Save the editor.",
    inputSchema: { type: "object" },
    parameters: [
      {
        name: "mode",
        optional: false,
        schema: { type: "string", enum: ["draft", "final"] },
      },
      { name: "copies", optional: false, schema: { type: "integer" } },
      { name: "notify", optional: true, schema: { type: "boolean" } },
      { name: "title", optional: false, schema: { type: "string" } },
      { name: "meta", optional: true, schema: { type: "object" } },
    ],
  };
}

function editor(
  id: string,
  ...tools: RegisteredPomTool[]
): InspectorPageObject {
  return {
    id,
    manifest: {
      className: "Editor",
      members: [
        {
          memberName: "saveButton",
          kind: "locator",
          access: "field",
          collection: false,
        },
      ],
      components: [],
      tools: tools.map((tool) => ({
        methodName: tool.methodName,
        toolName: tool.name,
        description: tool.authorDescription,
        parameters: tool.parameters,
      })),
    },
    memberObservations: [
      { memberName: "saveButton", kind: "locator", count: 1 },
    ],
    presentPaths: [""],
    rootMemberPaths: [],
    tools,
  };
}

function mockRegistry(
  poms: InspectorPageObject[],
  activeTools: RegisteredPomTool[]
) {
  startedAyme.setRegistry({ pageObjects: poms });
  startedAyme.tools.list.mockReturnValue(
    activeTools.map(
      ({ name, authorDescription, agentDescription, inputSchema }) => ({
        name,
        authorDescription,
        agentDescription,
        inputSchema,
        group: "pageObject",
        available: true,
      })
    )
  );
}

// The panel renders into an open root this test owns, so the page objects
// reach it without the Playwright selector engine.
const page = createPage();
const inspector = new Inspector(
  page,
  page.locator("[data-ayme-inspector-root]")
);
const unmounts: (() => void)[] = [];

beforeEach(() => {
  startedAyme.setPage({
    projected: forest(
      node(
        { ref: "e1", role: "main" },
        node({ ref: "e2", role: "button", name: "Save" })
      )
    ),
  });
});

function renderApp() {
  const host = document.createElement("div");
  document.body.append(host);
  const unmount = renderInspector(host.attachShadow({ mode: "open" }));
  unmounts.push(() => {
    unmount();
    host.remove();
  });
}

/** Unmounts the panel and renders it again, as a reload of the page does. */
function remountApp() {
  for (const unmount of unmounts.splice(0)) unmount();
  renderApp();
}

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
  vi.clearAllMocks();
  startedAyme.reset();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the Inspector", () => {
  it("shows a Page Object's children as the page probe found them", async () => {
    const tool = saveTool("editor");
    mockRegistry([editor("editor", tool)], [tool]);
    renderApp();
    const detail = inspector.detail.model;

    // The file's first test renders the whole panel cold, which can take
    // longer than playwright-lite's 1 s action timeout on a loaded CI runner.
    await inspector.navigator.page.object("Editor").click({ timeout: 5_000 });
    await expect
      .poll(() => detail.memberDescription("saveButton"))
      .toBe("locator · 1 match");
  });

  it("runs a tool with typed arguments and lists the run", async () => {
    const tool = saveTool("editor");
    mockRegistry([editor("editor", tool)], [tool]);
    startedAyme.tools.run.mockResolvedValue({ saved: true });
    renderApp();
    const save = await inspector.tool("Editor.save");

    await save.run({
      mode: "final",
      copies: 3,
      notify: true,
      title: "Release notes",
      meta: { tag: "v1" },
    });

    await expect
      .poll(() => save.lastResult.textContent())
      .toContain("Succeeded");
    expect(startedAyme.tools.run).toHaveBeenCalledExactlyOnceWith(
      "Editor.save",
      {
        mode: "final",
        copies: 3,
        notify: true,
        title: "Release notes",
        meta: { tag: "v1" },
      }
    );
    await expect
      .poll(() => inspector.runs.latest("Editor.save").status())
      .toBe("Succeeded");
  });

  it("shows a run card's last successful run in Runs, with its result", async () => {
    const tool = saveTool("editor");
    mockRegistry([editor("editor", tool)], [tool]);
    startedAyme.tools.run.mockResolvedValue({ saved: true });
    renderApp();
    const save = await inspector.tool("Editor.save");
    await save.run({ copies: 1, title: "Notes" });
    const run = inspector.runs.latest("Editor.save");
    await expect.poll(() => run.status()).toBe("Succeeded");
    await run.toggle.click();
    await inspector.runs.header.click();
    await expect.poll(() => inspector.runs.runs.count()).toBe(0);

    await save.lastSuccessLink.click();

    await expect
      .poll(() => run.result.textContent())
      .toBe(JSON.stringify({ saved: true }, null, 2));
  });

  it("shows a run it was asked to show once, not again when the panel reopens", async () => {
    const tool = saveTool("editor");
    mockRegistry([editor("editor", tool)], [tool]);
    startedAyme.tools.run.mockResolvedValue({ saved: true });
    renderApp();
    const save = await inspector.tool("Editor.save");
    await save.run({ copies: 1, title: "Notes" });
    const run = inspector.runs.latest("Editor.save");
    await save.lastSuccessLink.click();
    await expect
      .poll(() => run.result.textContent())
      .toBe(JSON.stringify({ saved: true }, null, 2));

    await inspector.collapse();
    await inspector.open();

    await expect.poll(() => run.status()).toBe("Succeeded");
    expect(await run.resultToggle.getAttribute("aria-expanded")).toBe("false");
    expect(await run.result.count()).toBe(0);
  });

  it("shows the last success's result after a failed run", async () => {
    const tool = saveTool("editor");
    mockRegistry([editor("editor", tool)], [tool]);
    startedAyme.tools.run
      .mockResolvedValueOnce({ saved: 1 })
      .mockRejectedValueOnce(new Error("Not saved."));
    renderApp();
    const save = await inspector.tool("Editor.save");
    await save.run({ copies: 1, title: "Notes" });
    await expect.poll(() => inspector.runs.run(0).status()).toBe("Succeeded");
    await save.runButton.click();
    await expect.poll(() => inspector.runs.run(0).status()).toBe("Failed");

    await save.lastSuccessLink.click();

    expect(await save.lastSuccessLink.textContent()).toBe("Last success ›");
    await expect
      .poll(() => inspector.runs.run(1).result.textContent())
      .toBe(JSON.stringify({ saved: 1 }, null, 2));
    expect(await inspector.runs.run(0).error.textContent()).toBe("Not saved.");
    expect(await inspector.runs.run(0).resultToggle.count()).toBe(0);
  });

  it("keeps each run's result as the tool returned it", async () => {
    const tool = saveTool("editor");
    mockRegistry([editor("editor", tool)], [tool]);
    const first = { saved: 1 };
    startedAyme.tools.run
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce({ saved: 2 });
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue();
    renderApp();
    const save = await inspector.tool("Editor.save");
    await save.run({ copies: 1, title: "Notes" });
    await expect.poll(() => inspector.runs.run(0).status()).toBe("Succeeded");

    // The tool changes the object it returned, then runs again.
    first.saved = 99;
    await save.runButton.click();
    await expect.poll(() => inspector.runs.runs.count()).toBe(2);
    await expect.poll(() => inspector.runs.run(0).status()).toBe("Succeeded");

    const earlier = inspector.runs.run(1);
    expect(await earlier.resultText()).toBe(
      JSON.stringify({ saved: 1 }, null, 2)
    );
    await earlier.copyResultButton.click();
    expect(writeText).toHaveBeenLastCalledWith(
      JSON.stringify({ saved: 1 }, null, 2)
    );
    expect(await inspector.runs.run(0).resultText()).toBe(
      JSON.stringify({ saved: 2 }, null, 2)
    );
    expect(startedAyme.tools.run).toHaveBeenCalledTimes(2);
    writeText.mockRestore();
  });

  it("gives overlapping runs their own results", async () => {
    const save = saveTool("editor");
    const publish: RegisteredPomTool = {
      ...saveTool("editor"),
      methodName: "publish",
      name: "Editor.publish",
      authorDescription: "Publish the editor.",
      agentDescription: "Publish the editor.",
    };
    mockRegistry([editor("editor", save, publish)], [save, publish]);
    const settle = new Map<string, (result: unknown) => void>();
    startedAyme.tools.run.mockImplementation(
      (name) => new Promise((resolve) => settle.set(name, resolve))
    );
    renderApp();
    await (await inspector.tool("Editor.save")).run({ copies: 1, title: "A" });
    await (
      await inspector.tool("Editor.publish")
    ).run({ copies: 2, title: "B" });
    await expect.poll(() => settle.size).toBe(2);
    await inspector.runs.showAll();
    const saveRun = inspector.runs.latest("Editor.save");
    const publishRun = inspector.runs.latest("Editor.publish");

    // The later call returns first.
    settle.get("Editor.publish")!({ published: true });
    await expect.poll(() => publishRun.status()).toBe("Succeeded");
    expect(await saveRun.status()).toBe("Running");
    settle.get("Editor.save")!({ saved: true });
    await expect.poll(() => saveRun.status()).toBe("Succeeded");

    expect(await saveRun.resultText()).toBe(
      JSON.stringify({ saved: true }, null, 2)
    );
    expect(await publishRun.resultText()).toBe(
      JSON.stringify({ published: true }, null, 2)
    );
  });

  it("lists two registrations of one page class apart and runs their tool as the runtime does", async () => {
    const consoleError = vi.spyOn(console, "error");
    const first = saveTool("first");
    const second = saveTool("second");
    mockRegistry([editor("first", first), editor("second", second)], [second]);
    startedAyme.tools.run.mockResolvedValue({ saved: true });
    renderApp();

    await expect
      .poll(() => inspector.navigator.page.object("Editor").count())
      .toBe(2);
    await inspector.navigator.page.object("Editor").last().click();
    await inspector.detail.runCard("save").run({ copies: 1, title: "Notes" });

    await expect.poll(() => startedAyme.tools.run).toHaveBeenCalledOnce();
    expect(startedAyme.tools.run).toHaveBeenCalledWith("Editor.save", {
      mode: "draft",
      copies: 1,
      title: "Notes",
    });
    expect(
      consoleError.mock.calls.filter(([message]) =>
        String(message).includes("same key")
      )
    ).toEqual([]);
    consoleError.mockRestore();
  });

  it("runs a tool through the session and shows its failure as the log records it", async () => {
    const tool = saveTool("editor");
    mockRegistry([editor("editor", tool)], [tool]);
    startedAyme.tools.run.mockRejectedValue(
      new ToolInputError("title is required.")
    );
    renderApp();

    await (await inspector.tool("Editor.save")).run({ copies: 1 });

    const run = inspector.runs.latest("Editor.save");
    await expect.poll(() => run.status()).toBe("Failed");
    expect(await run.error.textContent()).toBe("title is required.");
    expect(startedAyme.tools.run).toHaveBeenCalledExactlyOnceWith(
      "Editor.save",
      {
        mode: "draft",
        copies: 1,
      }
    );
  });

  it("shows a tool the runtime doesn't run as a failed run", async () => {
    const tool = saveTool("editor");
    mockRegistry([editor("editor", tool)], [tool]);
    startedAyme.tools.run.mockRejectedValue(
      new RuntimeStateError('There is no tool "Editor.save".')
    );
    renderApp();

    await (await inspector.tool("Editor.save")).run({ copies: 1 });

    const run = inspector.runs.latest("Editor.save");
    await expect.poll(() => run.status()).toBe("Failed");
    expect(await run.error.textContent()).toBe(
      'There is no tool "Editor.save".'
    );
  });

  it("drops an open tool that stops being live and shows the page", async () => {
    const tool = saveTool("editor");
    mockRegistry([editor("editor", tool)], [tool]);
    renderApp();
    await inspector.tool("Editor.save");
    await expect
      .poll(() => inspector.detail.toolPage.title.textContent())
      .toBe("Editor.save");

    mockRegistry([editor("editor", tool)], []);
    startedAyme.announce();

    await expect
      .poll(() => inspector.navigator.tools.tool("Editor.save").count())
      .toBe(0);
    await expect
      .poll(() => inspector.detail.model.instance("Editor").count())
      .toBe(1);
    expect(await inspector.detail.toolPage.root.count()).toBe(0);
  });

  it("shows a search result in its lens and the detail pane", async () => {
    const tool = saveTool("editor");
    mockRegistry([editor("editor", tool)], [tool]);
    renderApp();

    await inspector.navigator.search("save the editor");
    await inspector.navigator.result("Editor.save").click();

    await expect
      .poll(() =>
        inspector.navigator.lens("Tools").getAttribute("aria-checked")
      )
      .toBe("true");
    await expect
      .poll(() =>
        inspector.navigator.item("Editor.save").getAttribute("aria-current")
      )
      .toBe("true");
    await expect.poll(() => inspector.detail.runCard().root.count()).toBe(1);
  });

  it.each(["object", "model"] as const)(
    "goes back to the page when the %s selected before a reload is gone",
    async (kind) => {
      const tool = saveTool("editor");
      mockRegistry([editor("editor", tool)], [tool]);
      // The Model lens lists the models snapshot describes.
      startedAyme.setRegistry({
        pageObjects: [editor("editor", tool)],
        pomDefinitions: [{ name: "Editor", children: [], actions: [] }],
      });
      renderApp();
      const detail = inspector.detail.model;
      if (kind === "object")
        await inspector.navigator.page
          .object("Editor")
          .click({ timeout: 5_000 });
      else {
        await inspector.navigator.showLens("Model");
        await inspector.navigator.model.model("Editor").click();
      }
      await expect.poll(() => detail.title.textContent()).toMatch(/^Editor/);

      mockRegistry([], []);
      remountApp();

      await expect.poll(() => detail.title.textContent()).toBe("Page /");
    }
  );

  it("goes back to the page from a model's child an earlier Inspector stored without its model", async () => {
    // An editor whose toolbar, a Toolbar, is on the page with its bold button.
    const boldButton = document.createElement("button");
    document.body.append(boldButton);
    unmounts.push(() => boldButton.remove());
    startedAyme.setPage({
      projected: forest(node({ ref: "e1", role: "button", name: "Bold" })),
      elementsByRef: new Map([["e1", boldButton]]),
      targets: [
        {
          path: "Editor.toolbar.boldButton",
          locator: "getByRole('button', { name: 'Bold' })",
          element: boldButton,
        },
      ],
    });
    const boldButtonMember = {
      memberName: "boldButton",
      kind: "locator",
      access: "field",
      collection: false,
    } as const;
    startedAyme.setRegistry({
      pageObjects: [
        {
          id: "Editor",
          manifest: {
            className: "Editor",
            members: [
              {
                memberName: "toolbar",
                kind: "component",
                access: "field",
                componentClassName: "Toolbar",
                collection: false,
              },
            ],
            components: [
              { className: "Toolbar", members: [boldButtonMember], tools: [] },
            ],
            tools: [],
          },
          memberObservations: [
            { memberName: "toolbar.root", kind: "component-root", count: 1 },
            { memberName: "toolbar.boldButton", kind: "locator", count: 1 },
          ],
          presentPaths: ["", "toolbar"],
          rootMemberPaths: [],
          tools: [],
        },
      ],
      pomDefinitions: [
        { name: "Toolbar", children: [boldButtonMember], actions: [] },
      ],
    });
    // Before 0.5, a model's child was stored without its model.
    sessionStorage.setItem(
      "ayme-inspector:view",
      JSON.stringify({
        selection: { kind: "member", path: "Toolbar.boldButton" },
      })
    );
    renderApp();

    await expect
      .poll(() => inspector.detail.model.title.textContent())
      .toBe("Page /");
    await expect
      .poll(() => inspector.runs.selectionScope.textContent())
      .toBe("This page");
  });

  /** The page `Editor` as the runtime registers it: its id its class name, its model defined. */
  function editorRegistry(onPage: boolean) {
    const page = editor("Editor");
    return {
      pageObjects: [
        onPage
          ? page
          : {
              ...page,
              memberObservations: [
                { memberName: "saveButton", kind: "locator", count: 0 },
              ],
              presentPaths: [],
            },
      ],
      pomDefinitions: [
        { name: "Editor", children: page.manifest.members, actions: [] },
      ],
    } satisfies Parameters<typeof startedAyme.setRegistry>[0];
  }

  /**
   * Puts the page `Editor` on the page or off it, and waits until the panel
   * has judged the stored selection, which it does once it rendered a look
   * at the page. Its second look starts well after it rendered the first.
   */
  async function judgedWithEditor(onPage: boolean) {
    const look = vi.spyOn(startedAyme, "look");
    for (let seen = 0; seen < 2; seen += 1) {
      const looks = look.mock.calls.length;
      startedAyme.setRegistry(editorRegistry(onPage));
      await expect.poll(() => look.mock.calls.length).toBeGreaterThan(looks);
    }
  }

  it("keeps a page's child pinned while its page is gone", async () => {
    startedAyme.setRegistry(editorRegistry(true));
    renderApp();
    const detail = inspector.detail.model;
    await inspector.navigator.page.object("Editor").click();
    await detail.member("saveButton").click();
    await expect.poll(() => detail.memberPinned("saveButton")).toBe(true);

    // A route change and back: a page with nothing on the page leaves the
    // page model, while its model stays.
    await judgedWithEditor(false);
    expect(await inspector.navigator.page.object("Editor").count()).toBe(0);
    startedAyme.setRegistry(editorRegistry(true));

    await expect.poll(() => detail.memberPinned("saveButton")).toBe(true);
  });

  it("comes back to a Page Object's child on its Page Object's detail after a reload", async () => {
    startedAyme.setRegistry(editorRegistry(true));
    renderApp();
    const detail = inspector.detail.model;
    await inspector.navigator.page.object("Editor").click();
    await detail.member("saveButton").click();
    await expect.poll(() => detail.memberPinned("saveButton")).toBe(true);

    remountApp();
    await judgedWithEditor(true);

    expect(await detail.title.textContent()).toMatch(/^Editor: /);
    expect(await detail.memberPinned("saveButton")).toBe(true);
  });

  it("comes back to the lens, the open tool and its runs after a reload", async () => {
    const tool = saveTool("editor");
    mockRegistry([editor("editor", tool)], [tool]);
    startedAyme.tools.run.mockResolvedValue({ saved: true });
    renderApp();
    const save = await inspector.tool("Editor.save");
    await save.run({ copies: 1, title: "Notes" });
    await expect
      .poll(() => inspector.runs.latest("Editor.save").status())
      .toBe("Succeeded");

    remountApp();

    await expect
      .poll(() =>
        inspector.navigator.lens("Tools").getAttribute("aria-checked")
      )
      .toBe("true");
    await expect
      .poll(() =>
        inspector.navigator.item("Editor.save").getAttribute("aria-current")
      )
      .toBe("true");
    await expect
      .poll(() => inspector.runs.latest("Editor.save").status())
      .toBe("Succeeded");
  });

  // From the default place, moved and resized, then each dock resized from
  // its default size: 640 wide at the side, 360 high at the bottom.
  it("comes back to its layout and its sizes after a reload", async () => {
    renderApp();
    const { header, shell } = inspector;
    const start = await shell.box();
    await header.dragBy(-100, 50);
    await expect
      .poll(() => shell.box())
      .toEqual({ ...start, x: start.x - 100, y: start.y + 50 });
    await shell.resizeBy("left", -60, 0);
    const floating = {
      x: start.x - 160,
      y: start.y + 50,
      width: start.width + 60,
      height: start.height,
    };
    await expect.poll(() => shell.box()).toEqual(floating);
    await header.layoutMenu.choose("Dock left");
    await shell.resizeBy("right", 80, 0);
    const dockedLeft = { x: 0, y: 0, width: 720, height: 800 };
    await expect.poll(() => shell.box()).toEqual(dockedLeft);
    await header.layoutMenu.choose("Dock to bottom");
    await shell.resizeBy("top", 0, -60);
    const dockedBottom = { x: 0, y: 380, width: 1280, height: 420 };
    await expect.poll(() => shell.box()).toEqual(dockedBottom);

    remountApp();

    await expect.poll(() => header.layoutMenu.current()).toBe("Dock to bottom");
    expect(await shell.box()).toEqual(dockedBottom);
    await header.layoutMenu.choose("Dock left");
    await expect.poll(() => shell.box()).toEqual(dockedLeft);
    await header.layoutMenu.choose("Floating");
    await expect.poll(() => shell.box()).toEqual(floating);
  });

  it("comes back collapsed after a reload", async () => {
    renderApp();
    await inspector.collapse();
    await expect.poll(() => inspector.panel.count()).toBe(0);

    remountApp();

    await expect.poll(() => inspector.logo.root.isVisible()).toBe(true);
    expect(await inspector.panel.count()).toBe(0);
  });

  it("follows the system's colour scheme as it changes", async () => {
    // Playwright's own emulation, which this replaces, sets both: light and
    // reduced motion (vitest.config.ts).
    const emulate = (colorScheme: "light" | "dark") =>
      cdp().send("Emulation.setEmulatedMedia", {
        features: [
          { name: "prefers-color-scheme", value: colorScheme },
          { name: "prefers-reduced-motion", value: "reduce" },
        ],
      });
    const colorScheme = () =>
      inspector.panel.evaluate((panel) => getComputedStyle(panel).colorScheme);
    renderApp();

    try {
      await emulate("light");
      await expect.poll(colorScheme).toBe("light");
      await emulate("dark");
      await expect.poll(colorScheme).toBe("dark");
    } finally {
      await emulate("light");
    }
  });

  it("switches the panel to dark from the header", async () => {
    renderApp();

    await inspector.header.themeSwitch.choose("Dark");

    await expect
      .poll(() => inspector.container.getAttribute("class"))
      .toMatch(/\bdark\b/);
  });
});

describe("opening out of the logo", () => {
  // The component tests run with reduced motion (vitest.config.ts); this
  // turns it off, so the panel grows out of the logo.
  function emulateMotion(value: "no-preference" | "reduce") {
    return cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value }],
    });
  }

  afterEach(() => emulateMotion("reduce"));

  // The body measures its regions as laid out, not as scaled while the
  // panel grows in, so their ranges stay the same once it has.
  it("keeps the regions' ranges once the panel has grown out of the logo", async () => {
    await emulateMotion("no-preference");
    renderApp();
    const divider = inspector.panel.getByRole("separator", {
      name: "Resize the navigator",
    });
    const range = await divider.getAttribute("aria-valuemax");
    expect(range).not.toBeNull();
    // Leaving, the panel is out of the accessibility tree; this finds it.
    const aside = inspector.container.locator("aside");
    await inspector.collapse();
    await expect.poll(() => aside.count()).toBe(0);

    await inspector.logo.open();

    await expect
      .poll(() =>
        inspector.panel.evaluate((panel) => panel.getAnimations().length)
      )
      .toBe(0);
    // Let a late resize report land, if one were coming.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(await divider.getAttribute("aria-valuemax")).toBe(range);
  });
});

describe("switching the theme", () => {
  // The switch's transitions play at a tenth of their speed, so a second
  // switch lands while the first still eases.
  async function slowAnimations(rate: number) {
    await cdp().send("Animation.enable");
    await cdp().send("Animation.setPlaybackRate", { playbackRate: rate });
  }

  afterEach(() => slowAnimations(1));

  /**
   * Records each time the panel is marked as switching and let go, with how
   * many of its colour transitions still ran as it was let go, and returns
   * the call that reads them.
   */
  async function recordSwitches() {
    type Recording = Element & { switches?: string[] };
    await inspector.container.evaluate((container: Recording) => {
      const switches: string[] = [];
      container.switches = switches;
      new MutationObserver(() => {
        if (container.hasAttribute("data-theme-switching"))
          switches.push("marked");
        else {
          const easing = container
            .getAnimations({ subtree: true })
            .filter(
              (animation) =>
                animation instanceof CSSTransition &&
                animation.playState === "running"
            ).length;
          switches.push(`let go with ${easing} still easing`);
        }
      }).observe(container, { attributeFilter: ["data-theme-switching"] });
    });
    return () =>
      inspector.container.evaluate(
        (container: Recording) => container.switches ?? []
      );
  }

  it("eases the panel's colours across, then lets go once they have", async () => {
    renderApp();
    await inspector.header.themeSwitch.choose("Light");
    await slowAnimations(0.1);
    const switches = await recordSwitches();

    await inspector.header.themeSwitch.choose("Dark");

    await expect
      .poll(switches, { timeout: 5000 })
      .toEqual(["marked", "let go with 0 still easing"]);
  });

  it("lets go once the colours have eased, though something else in the panel keeps moving", async () => {
    renderApp();
    await inspector.header.themeSwitch.choose("Light");
    // A stand-in for a spinner.
    await inspector.panel.evaluate((panel) => {
      panel.animate(
        { opacity: [1, 0.9] },
        { duration: 1000, iterations: Infinity }
      );
    });
    const switches = await recordSwitches();

    await inspector.header.themeSwitch.choose("Dark");

    await expect
      .poll(switches)
      .toEqual(["marked", "let go with 0 still easing"]);
  });

  it("lets go only once a switch back mid-switch has eased", async () => {
    renderApp();
    await inspector.header.themeSwitch.choose("Light");
    await slowAnimations(0.1);
    const switches = await recordSwitches();

    await inspector.header.themeSwitch.choose("Dark");
    await inspector.header.themeSwitch.choose("Light");

    await expect
      .poll(switches, { timeout: 5000 })
      .toEqual(["marked", "let go with 0 still easing"]);
  });
});
