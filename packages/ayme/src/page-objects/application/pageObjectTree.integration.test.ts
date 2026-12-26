// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import {
  StructuralTree,
  SyntheticAriaRefFactory,
} from "@ayme-dev/core/structural-observation";

import { createPage } from "@ayme-dev/playwright-lite";
import type { PomManifest } from "../../shared";
import { ayme } from "../domain/decorators";
import { pageObjectCodeBlock } from "../domain/pageObjectCodeFailure";
import { renderPageObjectTree } from "../domain/pageObjectTreeText";
import { availabilityOf } from "../domain/pomInstance";
import { inPage } from "../../in-page";
import { inPageDriver } from "../infrastructure/inPageDriver";
import type { PageObjectIds } from "./pageObjectIds";
import { readPageObjectTree } from "./pageObjectTree";
import { observePageObject } from "./pomTreeWalk";

const page = createPage();
const driver = inPageDriver(() => inPage(page));
const HEAD =
  "Page Object Code threw on this Tab, so ayme leaves out what it reads:";

const ids = { rootsOf: async () => [] } as unknown as PageObjectIds;
const capture = async () => ({
  tree: StructuralTree.fromAriaSnapshotYaml("", new SyntheticAriaRefFactory()),
});

const failing = {
  throws: (message: string) => {
    throw new Error(message);
  },
  rejects: (message: string) => Promise.reject(new Error(message)),
};

const member = (
  memberName: string,
  access: "getter" | "method",
  kind: "locator" | "component",
  collection = false
) =>
  kind === "locator"
    ? ({ memberName, kind, access, collection } as const)
    : ({
        memberName,
        kind,
        access,
        componentClassName: "Panel",
        collection,
      } as const);

async function read(instance: object, manifest: PomManifest) {
  const observed = await observePageObject(driver, instance, manifest);
  const { objects, threw } = await readPageObjectTree(
    driver,
    [{ id: manifest.className, manifest, ...observed }],
    ids,
    capture
  );
  return {
    tree: renderPageObjectTree(objects),
    block: pageObjectCodeBlock(threw),
    answerOf: (methodName: string) =>
      availabilityOf(observed.instances[0]!, methodName),
  };
}

it("gives no id to a Page Object that has no root, however the ids answer", async () => {
  class Plain {}
  const manifest: PomManifest = {
    className: "Plain",
    members: [],
    tools: [],
    components: [],
  };
  const observed = await observePageObject(driver, new Plain(), manifest);
  const everyone = {
    rootsOf: async (roots: unknown[]) => roots.map(() => ({ id: "po1" })),
  } as unknown as PageObjectIds;

  const { objects } = await readPageObjectTree(
    driver,
    [{ id: manifest.className, manifest, ...observed }],
    everyone,
    capture
  );

  expect(renderPageObjectTree(objects)).toBe("Plain");
});

it("reads each declared element's ref as often however many refs it follows", async () => {
  class List {
    get rows() {
      return page.locator("li");
    }
  }
  const manifest: PomManifest = {
    className: "List",
    members: [member("rows", "getter", "locator", true)],
    tools: [],
    components: [],
  };
  const observed = await observePageObject(driver, new List(), manifest);
  const readsOfARef = async (follow: readonly string[]) => {
    let reads = 0;
    const refs = new Proxy(["e1"], {
      get(target, key, receiver) {
        if (key === "0") reads += 1;
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    await readPageObjectTree(
      {
        refs: async () => refs,
        currentRefs: async (given) => [...given],
      },
      [{ id: manifest.className, manifest, ...observed }],
      ids,
      capture,
      follow
    );
    return reads;
  };

  expect(await readsOfARef(["e2", "e3", "e4", "e5"])).toBe(
    await readsOfARef([])
  );
});

it("shows a Page Object that comes back inside itself with no list of its children, which would read as empty", async () => {
  class Panel {
    get panel() {
      return new Panel();
    }
    async rows() {
      return [];
    }
  }
  const members = [
    member("panel", "getter", "component"),
    member("rows", "method", "component", true),
  ];

  const { tree } = await read(new Panel(), {
    className: "Panel",
    members,
    tools: [],
    components: [{ className: "Panel", members, tools: [] }],
  });

  expect(tree).toBe(["Panel", "  panel: Panel", "  rows: []"].join("\n"));
});

describe("ayme's own diagnostics in the tree read", () => {
  const manifest: PomManifest = {
    className: "Shell",
    members: [member("link", "getter", "locator")],
    tools: [],
    components: [],
  };

  it("lists a root that matches several elements and a child that is not a Locator, under the diagnostics' heading", async () => {
    class Shell {
      get link() {
        return {};
      }
    }
    const observed = await observePageObject(driver, new Shell(), manifest);

    const { threw } = await readPageObjectTree(
      driver,
      [
        {
          id: manifest.className,
          manifest,
          ...observed,
          instances: observed.instances.map((instance) => ({
            ...instance,
            rootCount: 2,
          })),
        },
      ],
      ids,
      capture
    );

    expect(pageObjectCodeBlock(threw)).toBe(
      [
        "ayme leaves out what it can't read on this Tab:",
        "- Shell: its root matches 2 elements.",
        "- Shell: its link is not a browser locator.",
      ].join("\n")
    );
  });

  it("lists nothing of a Page Object whose first observation has not run", async () => {
    const { threw } = await readPageObjectTree(
      driver,
      [
        {
          id: manifest.className,
          manifest,
          instances: undefined,
          memberObservations: [],
          targetSources: [],
          rootMemberPaths: new Set(),
        },
      ],
      ids,
      capture
    );

    expect(threw).toEqual([]);
  });

  it("lists a child that is not a Locator only while it is not one", async () => {
    let fixed = false;
    class Shell {
      get link() {
        return fixed ? page.locator("#link") : {};
      }
    }
    const shell = new Shell();
    const blockNow = async () => {
      const observed = await observePageObject(driver, shell, manifest);
      const { threw } = await readPageObjectTree(
        driver,
        [{ id: "Shell", manifest, ...observed }],
        ids,
        capture
      );
      return pageObjectCodeBlock(threw);
    };

    expect(await blockNow()).toBe(
      [
        "ayme leaves out what it can't read on this Tab:",
        "- Shell: its link is not a browser locator.",
      ].join("\n")
    );

    fixed = true;

    expect(await blockNow()).toBeUndefined();
  });

  it("lists no diagnostic while none stands", async () => {
    class Shell {}
    const observed = await observePageObject(driver, new Shell(), {
      ...manifest,
      members: [],
    });

    const { threw } = await readPageObjectTree(
      driver,
      [{ id: manifest.className, manifest, ...observed }],
      ids,
      capture
    );

    expect(threw).toEqual([]);
  });
});

describe("a Page Object whose child's getter or method, or available predicate, threw or rejected", () => {
  const panel: PomManifest["components"][number] = {
    className: "Panel",
    members: [],
    tools: [],
  };

  describe.each(Object.entries(failing))("%s", (_how, fail) => {
    it("marks a Locator getter, a Page Object getter and a collection method in the tree, never as [] or left out, and lists each in the block", async () => {
      class ChildThrows {
        get title(): never {
          return fail("no title") as never;
        }
        get panel(): never {
          return fail("no panel") as never;
        }
        panels(): never {
          return fail("no panels") as never;
        }
      }
      const manifest: PomManifest = {
        className: "ChildThrows",
        members: [
          member("title", "getter", "locator"),
          member("panel", "getter", "component"),
          member("panels", "method", "component", true),
        ],
        tools: [],
        components: [panel],
      };

      const { tree, block } = await read(new ChildThrows(), manifest);

      expect(tree).toBe(
        [
          "ChildThrows",
          "  title: (threw, see above)",
          "  panel: (threw, see above)",
          "  panels: (threw, see above)",
        ].join("\n")
      );
      expect(block).toBe(
        [
          HEAD,
          "- ChildThrows.title: Error in its getter: no title.",
          "- ChildThrows.panel: Error in its getter: no panel.",
          "- ChildThrows.panels: Error in its method: no panels.",
        ].join("\n")
      );
    });

    it("names a nested Page Object's member by its path, and keeps the members that did not fail", async () => {
      class Inner {
        get label(): never {
          return fail("no label") as never;
        }
        panels(): never {
          return fail("no panels") as never;
        }
      }
      const manifest: PomManifest = {
        className: "Shell",
        members: [member("inner", "getter", "component")],
        tools: [],
        components: [
          {
            className: "Panel",
            members: [
              member("label", "getter", "locator"),
              member("panels", "method", "component", true),
            ],
            tools: [],
          },
        ],
      };

      const { tree, block } = await read({ inner: new Inner() }, manifest);

      expect(tree).toBe(
        [
          "Shell",
          "  inner: Panel",
          "    label: (threw, see above)",
          "    panels: (threw, see above)",
        ].join("\n")
      );
      expect(block).toBe(
        [
          HEAD,
          "- Shell.inner.label: Error in its getter: no label.",
          "- Shell.inner.panels: Error in its method: no panels.",
        ].join("\n")
      );
    });

    it("marks a child that threw inside a Page Object that is not on the page at the top level by its path, never as the Page Object itself, and a Locator child of it not at all", async () => {
      class Shell {
        get panel(): never {
          return fail("no panel") as never;
        }
        get title(): never {
          return fail("no title") as never;
        }
      }
      ayme({ root: () => page.locator("#nowhere") })(Shell);
      const manifest: PomManifest = {
        className: "Shell",
        members: [
          member("panel", "getter", "component"),
          member("title", "getter", "locator"),
        ],
        tools: [],
        components: [panel],
      };

      const { tree, block } = await read(new Shell(), manifest);

      expect(tree).toBe("Shell.panel: (threw, see above)");
      expect(block).toBe(
        [
          HEAD,
          "- Shell.panel: Error in its getter: no panel.",
          "- Shell.title: Error in its getter: no title.",
        ].join("\n")
      );
    });

    it("leaves out a child whose Page Object class the manifest does not describe", async () => {
      class Shell {
        get panel() {
          return {};
        }
      }
      const manifest: PomManifest = {
        className: "Shell",
        members: [member("panel", "getter", "component")],
        tools: [],
        components: [],
      };

      const { tree, block } = await read(new Shell(), manifest);

      expect(tree).toBe("Shell");
      expect(block).toBeUndefined();
    });

    it("makes an action whose available predicate failed unavailable, with the block's sentence as its reason", async () => {
      class AvailableThrows {
        save() {}
        open() {}
      }
      ayme.action({ available: () => fail("no store") as never })(
        AvailableThrows.prototype,
        "save",
        Object.getOwnPropertyDescriptor(AvailableThrows.prototype, "save")!
      );
      const tool = (methodName: string) => ({
        methodName,
        toolName: `AvailableThrows.${methodName}`,
        parameters: [],
      });
      const manifest: PomManifest = {
        className: "AvailableThrows",
        members: [],
        tools: [tool("save"), tool("open")],
        components: [],
      };

      const { block, answerOf, tree } = await read(
        new AvailableThrows(),
        manifest
      );

      const sentence =
        "AvailableThrows.save: Error in its available predicate: no store.";
      expect(block).toBe(`${HEAD}\n- ${sentence}`);
      expect(answerOf("save")).toEqual({
        present: true,
        available: false,
        reason: sentence,
      });
      expect(answerOf("open")).toEqual({ present: true, available: true });
      expect(tree).toBe("AvailableThrows");
    });
  });

  it("leaves an available predicate that answers a string or false as its reason, not as Page Object Code that threw", async () => {
    class Plain {
      save() {}
      open() {}
    }
    for (const [methodName, answer] of [
      ["save", "Nothing to save"],
      ["open", false],
    ] as const)
      ayme.action({ available: () => answer })(
        Plain.prototype,
        methodName,
        Object.getOwnPropertyDescriptor(Plain.prototype, methodName)!
      );
    const tool = (methodName: string) => ({
      methodName,
      toolName: `Plain.${methodName}`,
      parameters: [],
    });
    const manifest: PomManifest = {
      className: "Plain",
      members: [],
      tools: [tool("save"), tool("open")],
      components: [],
    };

    const { block, answerOf } = await read(new Plain(), manifest);

    expect(block).toBeUndefined();
    expect(answerOf("save")).toMatchObject({ reason: "Nothing to save" });
    expect(answerOf("open")).toEqual({
      present: true,
      available: false,
      reason: undefined,
    });
  });
});
