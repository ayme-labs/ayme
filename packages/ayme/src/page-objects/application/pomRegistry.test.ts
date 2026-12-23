import type { Locator, Page } from "@playwright/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  StructuralTree,
  SyntheticAriaRefFactory,
} from "@ayme-dev/core/structural-observation";
import {
  nameElement,
  standInPageDriver,
} from "../../../testing/pageDriver.testSupport";
import { rooted, rootOf } from "../../../testing/pomRoot.testSupport";
import type { PomManifest } from "../../shared";
import {
  buildRegistration,
  type PageObjectConstructor,
  type RegisterCompiledPom,
} from "./compiledPoms";
import { ayme } from "../domain";
import { createPomRegistry } from "./pomRegistry";

// The registry's own rules, read through its two ports: a stand-in page
// driver whose refs name the elements its locators hold, and the Page
// States a capture waits on. What needs a Session or a Run is tested in
// ../infrastructure/registry.test.ts.

/** The elements each locator a test makes resolves to. */
const elementsOf = new WeakMap<object, Element[]>();

/** A locator of one element, `element`, that answers `count` as given. */
function locator(
  { count = async () => 1 }: { count?: () => Promise<number> } = {},
  element = {} as Element
) {
  const made = { count };
  elementsOf.set(made, [element]);
  return made as unknown as Locator;
}

/** Each test's classes are a build of their own, so no test reads another's. */
let registerCompiled: RegisterCompiledPom;

/**
 * A registry of a page of its own, over the stand-in driver, with the
 * register and unregister of its Page Objects a Session would do.
 */
function onePage() {
  const page = {} as Page;
  const driver = standInPageDriver({
    isLocator: (value) =>
      typeof value === "object" && value !== null && elementsOf.has(value),
    elementsOf: (value) => elementsOf.get(value) ?? [],
  });
  let probe: (() => Promise<void>) | undefined;
  const registry = createPomRegistry(driver, {
    providePageObjectProbe: (provided) => {
      probe = provided;
    },
  });
  const registrations = new Map<object, { dispose(): void }>();
  return {
    registry,
    register<T extends object>(PomClass: PageObjectConstructor<T>): T {
      const instance = new PomClass(page);
      registrations.set(
        PomClass,
        registry.registerPageObject(PomClass, instance)
      );
      return instance;
    },
    unregister(PomClass: object) {
      registrations.get(PomClass)?.dispose();
      registrations.delete(PomClass);
    },
    /** Tells the registry's watch the page changed. */
    pageChanges: () => driver.trigger(),
    /** What the page's captures wait for before they read it. */
    capturesWaitFor: () => probe,
  };
}

const emptyManifest = (className: string): PomManifest => ({
  className,
  components: [],
  members: [],
  tools: [],
});

const action = (methodName: string) => ({
  methodName: methodName.split(".").at(-1)!,
  toolName: methodName,
  description: methodName,
  parameters: [],
  returnPoms: [],
});

describe("Page Object registry", () => {
  beforeEach(() => {
    registerCompiled = buildRegistration();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows one runtime owner and permits a fresh owner after disposal", async () => {
    const { registry } = onePage();
    const first = registry.claim();

    expect(() => registry.claim()).toThrow(
      "The ayme runtime already has an active owner."
    );
    expect(() => registry.claim()).toThrow(
      expect.objectContaining({
        name: "RuntimeStateError",
        kind: "runtime",
        code: "active-owner",
      })
    );

    class OwnedPage {}
    registerCompiled(OwnedPage, emptyManifest("OwnedPage"));
    registry.registerPageObject(OwnedPage, new OwnedPage());
    expect(registry.listRegisteredPoms()).toHaveLength(1);

    first();
    expect(registry.listRegisteredPoms()).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);

    const second = registry.claim();
    second();
  });

  it("makes captures wait for the probe only while a Page Object is registered", async () => {
    const { register, unregister, capturesWaitFor } = onePage();
    class FirstPage {}
    registerCompiled(FirstPage, emptyManifest("FirstPage"));

    register(FirstPage);
    expect(capturesWaitFor()).toBeTypeOf("function");

    unregister(FirstPage);
    expect(capturesWaitFor()).toBeUndefined();
  });

  it("coalesces DOM mutations and ignores unchanged observations", async () => {
    const { registry, register, pageChanges } = onePage();

    const count = vi.fn(async () => 1);
    class PageWithLocator {
      readonly item = locator({ count });
    }
    registerCompiled(PageWithLocator, {
      ...emptyManifest("PageWithLocator"),
      members: [
        {
          memberName: "item",
          kind: "locator",
          access: "field",
          collection: false,
        },
      ],
    });
    register(PageWithLocator);
    const subscriber = vi.fn();
    registry.subscribeToRegisteredPoms(subscriber);

    await vi.runOnlyPendingTimersAsync();
    expect(count).toHaveBeenCalledOnce();
    expect(subscriber).toHaveBeenCalledOnce();

    pageChanges();
    pageChanges();
    pageChanges();
    expect(vi.getTimerCount()).toBe(1);

    await vi.runOnlyPendingTimersAsync();
    expect(count).toHaveBeenCalledTimes(2);
    expect(subscriber).toHaveBeenCalledOnce();
  });

  it("completes refreshes during continuous mutations without a probe backlog", async () => {
    const { registry, register, pageChanges } = onePage();
    const count = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return 1;
    });
    class UpdatingPage {
      readonly item = locator({ count });
    }
    registerCompiled(UpdatingPage, {
      ...emptyManifest("UpdatingPage"),
      members: [
        {
          memberName: "item",
          kind: "locator",
          access: "field",
          collection: false,
        },
      ],
    });
    register(UpdatingPage);
    const subscriber = vi.fn();
    const unsubscribe = registry.subscribeToRegisteredPoms(subscriber);
    const activity = setInterval(pageChanges, 5);
    let finished = false;
    const refresh = Promise.all([
      registry.probeRegisteredPomMembers(),
      registry.probeRegisteredPomMembers(),
    ]).then(() => {
      finished = true;
    });
    try {
      await vi.advanceTimersByTimeAsync(95);
      expect(finished).toBe(true);
      expect(subscriber).toHaveBeenCalledOnce();
      expect(count.mock.calls.length).toBeLessThanOrEqual(4);
      clearInterval(activity);
      await vi.advanceTimersByTimeAsync(100);
      const completedPasses = count.mock.calls.length;
      await vi.advanceTimersByTimeAsync(200);
      expect(count).toHaveBeenCalledTimes(completedPasses);
      await refresh;
    } finally {
      clearInterval(activity);
      unsubscribe();
    }
  });

  it("schedules an initial probe for every added Page Object", async () => {
    const { register } = onePage();

    class FirstPage {}
    registerCompiled(FirstPage, emptyManifest("FirstPage"));
    register(FirstPage);
    await vi.runOnlyPendingTimersAsync();

    const count = vi.fn(async () => 1);
    class LaterPage {
      readonly item = locator({ count });
    }
    registerCompiled(LaterPage, {
      ...emptyManifest("LaterPage"),
      members: [
        {
          memberName: "item",
          kind: "locator",
          access: "field",
          collection: false,
        },
      ],
    });
    register(LaterPage);

    expect(vi.getTimerCount()).toBe(1);
    await vi.runOnlyPendingTimersAsync();
    expect(count).toHaveBeenCalledOnce();
  });

  it("rejects a distinct class whose name is already registered", async () => {
    const { registry, register, unregister } = onePage();

    // Two bundles can each compile their own Dialog with the same definition.
    const manifest = (): PomManifest => ({
      ...emptyManifest("Dialog"),
      tools: [{ ...action("confirm"), toolName: "Dialog.confirm" }],
    });
    const FirstDialog = class Dialog {
      confirm() {}
    };
    const SecondDialog = class Dialog {
      confirm() {}
    };
    registerCompiled(FirstDialog, manifest());
    registerCompiled(SecondDialog, manifest());

    register(FirstDialog);
    await vi.runOnlyPendingTimersAsync();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    register(SecondDialog);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        name: "RuntimeStateError",
        code: "same-named-class",
        message:
          'Cannot register the Page Object "Dialog": a different class with that name is already registered.',
      })
    );
    expect(
      registry.listRegisteredPoms().map(({ instance }) => instance.constructor)
    ).toEqual([FirstDialog]);
    expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
      "Dialog.confirm",
    ]);

    // The refused registration waits, and gets in once the other class is
    // gone, without being logged again.
    unregister(FirstDialog);
    expect(
      registry.listRegisteredPoms().map(({ instance }) => instance.constructor)
    ).toEqual([SecondDialog]);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it("lists a refused registration in the tree read, and no longer once the class it clashed with has left", async () => {
    const { registry, register, unregister } = onePage();
    const manifest = (): PomManifest => emptyManifest("Dialog");
    const FirstDialog = class Dialog {};
    const SecondDialog = class Dialog {};
    registerCompiled(FirstDialog, manifest());
    registerCompiled(SecondDialog, manifest());
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const read = async () =>
      (
        await registry.readPageObjectTree(async () => ({
          tree: StructuralTree.fromAriaSnapshotYaml(
            "",
            new SyntheticAriaRefFactory()
          ),
        }))
      ).threw;
    expect(await read()).toEqual([]);

    register(FirstDialog);
    register(SecondDialog);

    expect(await read()).toEqual([
      {
        diagnostic:
          'Cannot register the Page Object "Dialog": a different class with that name is already registered.',
      },
    ]);

    unregister(FirstDialog);

    expect(await read()).toEqual([]);
    logged.mockRestore();
  });

  it("leaves only the Page Object whose read fails absent, and names it with the error", async () => {
    const { registry, register } = onePage();
    class Broken {
      readonly root = locator({
        count: () => Promise.reject(new Error("the read was cut off")),
      });
    }
    ayme({ root: rootOf })(Broken);
    registerCompiled(Broken, {
      ...emptyManifest("Broken"),
      members: [
        {
          memberName: "root",
          kind: "locator",
          access: "field",
          collection: false,
        },
      ],
    });
    class Working {}
    registerCompiled(Working, emptyManifest("Working"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    register(Broken);
    register(Working);

    const { threw } = await registry.readPageObjectTree(async () => ({
      tree: StructuralTree.fromAriaSnapshotYaml(
        "",
        new SyntheticAriaRefFactory()
      ),
    }));

    expect(
      registry
        .listRegisteredPoms()
        .map(({ manifest, presentPaths }) => [
          manifest.className,
          [...presentPaths],
        ])
    ).toEqual([
      ["Broken", []],
      ["Working", [""]],
    ]);
    expect(threw).toEqual([{ diagnostic: "Broken: the read was cut off" }]);
    expect(logged).toHaveBeenCalledWith("Broken: the read was cut off");
    logged.mockRestore();
  });

  it.each([
    [
      "loads",
      "locator.evaluateAll: Execution context was destroyed, most likely because of a navigation",
    ],
    [
      "closes",
      "locator.evaluateAll: Target page, context or browser has been closed",
    ],
    [
      "closes, as Playwright before 1.40 words it,",
      "locator.evaluateAll: Target closed",
    ],
    [
      "closes with its killed browser, as Playwright before 1.40 words it,",
      "locator.evaluateAll: Browser closed.\n==================== Browser output: ====================",
    ],
  ])(
    "fails the read when the page %s under it, and calls no Page Object broken",
    async (_, message) => {
      const { registry, register } = onePage();
      let pageWentAway = false;
      class Shell {
        readonly root = locator({
          count: async () => {
            if (pageWentAway) throw new Error(message);
            return 1;
          },
        });
      }
      ayme({ root: rootOf })(Shell);
      registerCompiled(Shell, {
        ...emptyManifest("Shell"),
        members: [
          {
            memberName: "root",
            kind: "locator",
            access: "field",
            collection: false,
          },
        ],
      });
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      register(Shell);
      await registry.probeRegisteredPomMembers();
      pageWentAway = true;

      await expect(
        registry.readPageObjectTree(async () => ({
          tree: StructuralTree.fromAriaSnapshotYaml(
            "",
            new SyntheticAriaRefFactory()
          ),
        }))
      ).rejects.toThrow(message);

      expect(registry.listRegisteredPoms()).toMatchObject([
        { presentPaths: new Set([""]) },
      ]);
      expect(logged).not.toHaveBeenCalled();
      logged.mockRestore();
    }
  );

  it("rejects a Page Object reaching a different class with a reached name", async () => {
    const { registry, register, unregister } = onePage();

    const reachingRow = (className: string, rowFile: string): PomManifest => ({
      ...emptyManifest(className),
      members: [
        {
          memberName: "rows",
          kind: "component",
          access: "field",
          componentClassName: "Row",
          collection: true,
        },
      ],
      components: [{ className: "Row", file: rowFile, members: [], tools: [] }],
    });
    class OrdersPage {}
    class UsersPage {}
    class InvoicesPage {}
    registerCompiled(
      OrdersPage,
      reachingRow("OrdersPage", "src/orders/Row.ts")
    );
    registerCompiled(UsersPage, reachingRow("UsersPage", "src/users/Row.ts"));
    registerCompiled(
      InvoicesPage,
      reachingRow("InvoicesPage", "src/orders/Row.ts")
    );

    register(OrdersPage);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    register(UsersPage);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        name: "RuntimeStateError",
        code: "same-named-class",
        message:
          'Cannot register the Page Object "UsersPage": it reaches a class named "Row" that differs from the one the Page Object "OrdersPage" reaches, declared in src/orders/Row.ts and src/users/Row.ts. ayme tells the classes of Page Objects apart by name.',
      })
    );
    expect(registry.listRegisteredPoms().map(({ id }) => id)).toEqual([
      "OrdersPage",
    ]);

    register(InvoicesPage);
    expect(registry.listRegisteredPoms().map(({ id }) => id)).toEqual([
      "OrdersPage",
      "InvoicesPage",
    ]);

    // Unregistering releases the name. InvoicesPage reaches the same Row
    // as OrdersPage, so UsersPage waits for both.
    unregister(OrdersPage);
    expect(registry.listRegisteredPoms().map(({ id }) => id)).toEqual([
      "InvoicesPage",
    ]);
    unregister(InvoicesPage);
    expect(registry.listRegisteredPoms().map(({ id }) => id)).toEqual([
      "UsersPage",
    ]);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it("rejects a Page Object that reaches two different classes with one name", async () => {
    const { registry, register } = onePage();

    class Row {}
    registerCompiled(Row, {
      ...emptyManifest("Row"),
      components: [
        { className: "Row", members: [], tools: [action("Row.open")] },
      ],
    });

    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    register(Row);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        code: "same-named-class",
        message:
          'Cannot register the Page Object "Row": it reaches two different classes named "Row". ayme tells the classes of Page Objects apart by name.',
      })
    );
    expect(registry.listRegisteredPoms()).toEqual([]);
    logged.mockRestore();
  });

  it("matches a shared child by its file, so its Page Objects can register two builds of it one by one", async () => {
    const { registry, register, unregister } = onePage();

    const compile = (className: string, rowTool: string, rowFile: string) => {
      const PomClass = { [className]: class {} }[className]!;
      registerCompiled(PomClass, {
        ...emptyManifest(className),
        components: [
          {
            className: "Row",
            file: rowFile,
            members: [],
            tools: [{ ...action(rowTool), toolName: `Row.${rowTool}` }],
          },
        ],
      });
      return PomClass;
    };
    const Orders = compile("OrdersPage", "open", "src/Row.ts");
    const Invoices = compile("InvoicesPage", "open", "src/Row.ts");
    register(Orders);
    register(Invoices);

    // Editing Row gives it a new tool. OrdersPage registers again with it
    // while InvoicesPage still holds the old Row, from the same file.
    unregister(Orders);
    const UpdatedOrders = compile("OrdersPage", "remove", "src/Row.ts");
    register(UpdatedOrders);
    const registered = () =>
      registry.listRegisteredPoms().map(({ instance }) => instance.constructor);
    expect(registered()).toEqual([Invoices, UpdatedOrders]);

    // A Row from another file still clashes.
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    register(compile("UsersPage", "open", "src/users/Row.ts"));
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        code: "same-named-class",
        message: expect.stringContaining(
          'Cannot register the Page Object "UsersPage": it reaches a class named "Row" that differs from the one the Page Object "InvoicesPage" reaches, declared in src/Row.ts and src/users/Row.ts.'
        ),
      })
    );
    expect(registered()).toEqual([Invoices, UpdatedOrders]);
    logged.mockRestore();
  });

  it("compares a reached class with every same-named class, not the first", async () => {
    const { registry, register } = onePage();

    const reachingRow = (className: string, rowFile?: string) => {
      const PomClass = { [className]: class {} }[className]!;
      registerCompiled(PomClass, {
        ...emptyManifest(className),
        components: [
          {
            className: "Row",
            ...(rowFile === undefined ? {} : { file: rowFile }),
            members: [],
            tools: [],
          },
        ],
      });
      return PomClass;
    };
    // A manifest without a file matches both Rows by shape.
    register(reachingRow("LegacyPage"));
    register(reachingRow("OrdersPage", "src/orders/Row.ts"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    register(reachingRow("UsersPage", "src/users/Row.ts"));
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        code: "same-named-class",
        message: expect.stringContaining(
          'it reaches a class named "Row" that differs from the one the Page Object "OrdersPage" reaches, declared in src/orders/Row.ts and src/users/Row.ts.'
        ),
      })
    );
    expect(registry.listRegisteredPoms().map(({ id }) => id)).toEqual([
      "LegacyPage",
      "OrdersPage",
    ]);
    logged.mockRestore();
  });

  it("keeps a Page Object waiting when the registered ones stop matching each other", async () => {
    const { registry, register, unregister } = onePage();

    const reaching = (
      className: string,
      ...components: { className: string; file?: string; description: string }[]
    ) => {
      const PomClass = { [className]: class {} }[className]!;
      registerCompiled(PomClass, {
        ...emptyManifest(className),
        components: components.map((component) => ({
          ...component,
          members: [],
          tools: [],
        })),
      });
      return PomClass;
    };
    // Two builds of Row: one file, two shapes, so A and B match by file.
    const A = reaching("A", {
      className: "Row",
      file: "src/Row.ts",
      description: "old",
    });
    const B = reaching("B", {
      className: "Row",
      file: "src/Row.ts",
      description: "new",
    });
    // C's Row has no file, so it matches A's Row by shape.
    const C = reaching(
      "C",
      { className: "Row", description: "old" },
      { className: "Badge", description: "open" }
    );
    const D = reaching("D", { className: "Badge", description: "remove" });
    register(A);
    register(B);
    register(C);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    register(D);
    expect(logged).toHaveBeenCalledOnce();
    // Without A, C's Row no longer matches B's, but D still clashes with
    // C's Badge.
    unregister(A);
    expect(registry.listRegisteredPoms().map(({ id }) => id)).toEqual([
      "B",
      "C",
    ]);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it("names both files when two top-level Page Objects share a name", async () => {
    const { registry, register } = onePage();

    const FirstDialog = class Dialog {};
    const SecondDialog = class Dialog {};
    registerCompiled(FirstDialog, {
      ...emptyManifest("Dialog"),
      file: "src/a/Dialog.ts",
    });
    registerCompiled(SecondDialog, {
      ...emptyManifest("Dialog"),
      file: "src/b/Dialog.ts",
    });
    register(FirstDialog);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    register(SecondDialog);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        code: "same-named-class",
        message:
          'Cannot register the Page Object "Dialog": a different class with that name is already registered, declared in src/a/Dialog.ts and src/b/Dialog.ts.',
      })
    );
    expect(
      registry.listRegisteredPoms().map(({ instance }) => instance.constructor)
    ).toEqual([FirstDialog]);
    logged.mockRestore();
  });

  it("registers a rebuilt Page Object after its old class is gone", async () => {
    const { registry, register, unregister } = onePage();

    const OldPage = class SettingsPage {};
    const NewPage = class SettingsPage {};
    registerCompiled(OldPage, emptyManifest("SettingsPage"));
    registerCompiled(NewPage, {
      ...emptyManifest("SettingsPage"),
      tools: [{ ...action("save"), toolName: "SettingsPage.save" }],
    });

    register(OldPage);
    unregister(OldPage);
    register(NewPage);
    await vi.runOnlyPendingTimersAsync();
    expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
      "SettingsPage.save",
    ]);
  });
  it("tells its subscribers of the changes made in one change once, at its end", () => {
    const { registry, register, unregister } = onePage();
    class FirstPage {}
    class SecondPage {}
    registerCompiled(FirstPage, emptyManifest("FirstPage"));
    registerCompiled(SecondPage, emptyManifest("SecondPage"));
    register(FirstPage);
    const subscriber = vi.fn();
    registry.subscribeToRegisteredPoms(subscriber);

    registry.inOneChange(() => {
      unregister(FirstPage);
      register(SecondPage);
      expect(subscriber).not.toHaveBeenCalled();
    });

    expect(subscriber).toHaveBeenCalledOnce();
  });

  it("keeps a Page Object's id once its registration ends, and gives it to it again when it registers again", async () => {
    const { registry, register, unregister } = onePage();
    const first = {} as Element;
    const second = {} as Element;
    nameElement(first, "e1");
    nameElement(second, "e2");
    let listed = [first, second];
    class ItemsPage {
      readonly items = listed.map((element) =>
        rooted(locator({}, element), { archive() {} })
      );
    }
    registerCompiled(ItemsPage, {
      ...emptyManifest("ItemsPage"),
      members: [
        {
          memberName: "items",
          kind: "component",
          access: "field",
          componentClassName: "Item",
          collection: true,
        },
      ],
      components: [
        {
          className: "Item",
          members: [
            {
              memberName: "root",
              kind: "locator",
              access: "field",
              collection: false,
            },
          ],
          tools: [action("Item.archive")],
        },
      ],
    });
    const listedIds = async () =>
      [...(await registry.listRootedToolInstances()).values()]
        .flat()
        .map(({ ref, id }) => [ref, id]);

    register(ItemsPage);
    await vi.runOnlyPendingTimersAsync();
    const ids = await listedIds();
    expect(ids).toEqual([
      ["e1", expect.any(String)],
      ["e2", expect.any(String)],
    ]);
    unregister(ItemsPage);
    // The second one alone: ids counted afresh would give it the first one's.
    listed = [second];
    register(ItemsPage);
    await vi.runOnlyPendingTimersAsync();

    expect(await listedIds()).toEqual([ids[1]]);
  });
});
