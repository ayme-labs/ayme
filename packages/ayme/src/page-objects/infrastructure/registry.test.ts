import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  StructuralTree,
  SyntheticAriaRefFactory,
} from "@ayme-dev/core/structural-observation";
import { runContext } from "../../../testing/agentCalls.testSupport";
import { alwaysReaches } from "../../../testing/reach.testSupport";
import {
  latestStandIn,
  nameElement,
} from "../../../testing/pageDriver.testSupport";
import { checkedToolInput } from "../../shared";
import type { PageStateSession, Reach } from "../../page-state/application";

const { locatorElements, testLocators, pageObjectProbe, rootMeasure } =
  vi.hoisted(() => ({
    pageObjectProbe: { source: undefined as unknown },
    rootMeasure: {
      current: undefined as
        | undefined
        | (() => {
            present: boolean;
            available: boolean;
            inTheWay?: string;
          }),
    },
    locatorElements: new WeakMap<object, Element[]>(),
    testLocators: new WeakSet<object>(),
  }));
// A unit test has no in-page module: it stands in a page driver whose refs
// name the elements its locators hold.
vi.mock("./inPageDriver", async () => {
  const { standInPageDriver } =
    await import("../../../testing/pageDriver.testSupport");
  return {
    inPageDriver: () =>
      standInPageDriver({
        isLocator: (value) =>
          typeof value === "object" &&
          value !== null &&
          testLocators.has(value),
        elementsOf: (value) => locatorElements.get(value) ?? [],
        measure: () =>
          rootMeasure.current?.() ?? { present: true, available: true },
      }),
  };
});
vi.mock(
  "../../page-state/infrastructure/pageStates",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    providePageObjectProbeOf: (_page: unknown, source: unknown) => {
      pageObjectProbe.source = source;
    },
  })
);
import type { Locator, Page } from "@playwright/test";
import type { PomManifest } from "../../shared";
import type { TestSession } from "../../../testing/session.testSupport";
// Loads, while the file is collected, every module the tests import fresh
// after `vi.resetModules()`, so no test pays for transforming them within
// its time limit: a loaded CI runner timed the first test out doing so.
import "../../../testing/session.testSupport";

/**
 * The Page State Session a Run hands these tools: a capture reads nothing,
 * and an action performs at once on a page that never changes.
 */
const pageStateSession = {
  look: async () => ({}),
  runAction: async (perform: () => unknown) => {
    const rawResult: unknown = await perform();
    const out: Record<string, unknown> = { settled: true };
    if (rawResult !== undefined) out.result = rawResult;
    return out;
  },
} as unknown as PageStateSession;

/** The Run context these tools execute in, on a layout every click reaches. */
const pomRunContext = () =>
  runContext(undefined, pageStateSession, alwaysReaches());

function brandedLocator(
  overrides: Record<string, unknown> = {},
  element: Element = { isConnected: true } as Element
) {
  // What the in-page module answers of a locator's elements: one ref.
  const loc: Record<string | symbol, unknown> = {
    evaluateAll: async () => ({ kind: "ok", value: ["e1"] }),
    ...overrides,
  };
  testLocators.add(loc);
  locatorElements.set(loc, [element]);
  return loc as unknown as Locator;
}

/** The page names `element` by `ref`. */
function resolvesTo(ref: string, element: Element) {
  nameElement(element, ref);
}

/** The Page Object id a rooted tool lists for the root the page names `ref`. */
async function idOf(
  registry: {
    listRootedToolInstances(): Promise<
      Map<string, { ref: string; id: string }[]>
    >;
  },
  ref: string
): Promise<string> {
  const id = [...(await registry.listRootedToolInstances()).values()]
    .flat()
    .find((instance) => instance.ref === ref)?.id;
  if (!id) throw new Error(`No Page Object id for "${ref}".`);
  return id;
}

/** The id the page gives a `className` rooted where it names `ref`. */
async function idAt(
  registry: {
    pageObjectIdsOf(
      roots: { className: string; ref: string }[]
    ): Promise<(string | undefined)[]>;
  },
  className: string,
  ref: string
): Promise<string> {
  const [id] = await registry.pageObjectIdsOf([{ className, ref }]);
  if (!id) throw new Error(`No Page Object id for ${className} "${ref}".`);
  return id;
}

/** The roots of `Item`s the page names `refs`. */
const items = (...refs: string[]) =>
  refs.map((ref) => ({ className: "Item", ref }));

/** Tells the registry's watch the page changed. */
const pageChanges = () => latestStandIn()?.trigger();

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

let started: TestSession | undefined;

/**
 * A fresh registry of a page of its own, with the functions that compile
 * and construct a Page Object, before any session starts on the page.
 */
async function freshRegistry(page = {} as Page) {
  const { pageRegistry } = await import("../../../testing/session.testSupport");
  const { registerCompiledPom, buildRegistration, constructPageObject } =
    await import("../application");
  return {
    ...pageRegistry(page),
    registerCompiledPom,
    buildRegistration,
    constructPageObject,
  };
}

/**
 * Imports a fresh registry and starts a session on a page of its own, which
 * measures reach with `reach`: a layout every click reaches by default.
 */
async function setup(reach: Reach = alwaysReaches()) {
  const page = {} as Page;
  const { startSession } = await import("../../../testing/session.testSupport");
  // The decorators the registry reads: the module reset makes them fresh too.
  const { ayme } = await import("../domain/decorators");
  const { rootOf, rooted } =
    await import("../../../testing/pomRoot.testSupport");
  const session = await startSession(page, { reach });
  const registry = await freshRegistry(page);
  started = session;
  return { registry, session, ayme, rootOf, rooted };
}

describe("live Page Object registry", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    started?.stop();
    started = undefined;
    rootMeasure.current = undefined;
    vi.useRealTimers();
  });

  it("allows one runtime owner and permits a fresh owner after disposal", async () => {
    const registry = await freshRegistry();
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
    registry.registerCompiledPom(OwnedPage, emptyManifest("OwnedPage"));
    registry.registerPageObject(OwnedPage, new OwnedPage());
    expect(registry.listRegisteredPoms()).toHaveLength(1);

    first();
    expect(registry.listRegisteredPoms()).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);

    const second = registry.claim();
    second();
  });

  it("names the uncompiled class when constructing or registering it", async () => {
    const registry = await freshRegistry();
    class SignInPage {}
    const uncompiled = expect.objectContaining({
      name: "RuntimeStateError",
      message: "SignInPage has no compiler-derived ayme metadata.",
    });

    expect(() => registry.constructPageObject(SignInPage, {} as Page)).toThrow(
      uncompiled
    );
    expect(() =>
      registry.registerPageObject(SignInPage, new SignInPage())
    ).toThrow(uncompiled);
  });

  it("labels an anonymous uncompiled class", async () => {
    const registry = await freshRegistry();
    const Anonymous = (() => class {})();
    const message =
      "An anonymous page object class has no compiler-derived ayme metadata.";

    expect(Anonymous.name).toBe("");
    expect(() => registry.constructPageObject(Anonymous, {} as Page)).toThrow(
      message
    );
    expect(() =>
      registry.registerPageObject(Anonymous, new Anonymous())
    ).toThrow(message);
  });

  it("labels an uncompiled class whose static name is not a string", async () => {
    const registry = await freshRegistry();
    class SymbolNamed {}
    Object.defineProperty(SymbolNamed, "name", {
      value: Symbol("SignInPage"),
    });

    expect(() => registry.constructPageObject(SymbolNamed, {} as Page)).toThrow(
      expect.objectContaining({
        name: "RuntimeStateError",
        message:
          "An anonymous page object class has no compiler-derived ayme metadata.",
      })
    );
  });

  it("observes while at least one Page Object is registered", async () => {
    const { registry, session } = await setup();

    class FirstPage {
      constructor(readonly page: unknown) {}
    }
    class SecondPage {
      constructor(readonly page: unknown) {}
    }
    registry.registerCompiledPom(FirstPage, emptyManifest("FirstPage"));
    registry.registerCompiledPom(SecondPage, emptyManifest("SecondPage"));

    const first = session.register(FirstPage);
    const second = session.register(SecondPage);

    expect(first).toBeInstanceOf(FirstPage);
    expect(first.page).toBeDefined();
    expect(second.page).toBe(first.page);

    // One watch of the page, whose first probe run is due.
    expect(vi.getTimerCount()).toBe(1);

    session.unregister(FirstPage);
    expect(vi.getTimerCount()).toBe(1);

    session.unregister(SecondPage);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("makes captures wait for the probe only while a Page Object is registered", async () => {
    const { registry, session } = await setup();
    class FirstPage {}
    registry.registerCompiledPom(FirstPage, emptyManifest("FirstPage"));

    session.register(FirstPage);
    expect(pageObjectProbe.source).toBeTypeOf("function");

    session.unregister(FirstPage);
    expect(pageObjectProbe.source).toBeUndefined();
  });

  it("coalesces DOM mutations and ignores unchanged observations", async () => {
    const { registry, session } = await setup();

    const count = vi.fn(async () => 1);
    class PageWithLocator {
      readonly item = brandedLocator({ count });
    }
    registry.registerCompiledPom(PageWithLocator, {
      ...emptyManifest("PageWithLocator"),
      members: [{ memberName: "item", kind: "locator", access: "field" }],
    });
    session.register(PageWithLocator);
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
    const { registry, session } = await setup();
    const count = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return 1;
    });
    class UpdatingPage {
      readonly item = brandedLocator({ count });
    }
    registry.registerCompiledPom(UpdatingPage, {
      ...emptyManifest("UpdatingPage"),
      members: [{ memberName: "item", kind: "locator", access: "field" }],
    });
    session.register(UpdatingPage);
    const subscriber = vi.fn();
    const unsubscribe = registry.subscribeToRegisteredPoms(subscriber);
    const activity = setInterval(pageChanges, 5);
    let finished = false;
    const refresh = Promise.all([
      registry.probeRegisteredPomMembers(),
      registry.probeRegisteredPomMembers(),
      registry.listRegisteredPomRoots(),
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
    const { registry, session } = await setup();

    class FirstPage {}
    registry.registerCompiledPom(FirstPage, emptyManifest("FirstPage"));
    session.register(FirstPage);
    await vi.runOnlyPendingTimersAsync();

    const count = vi.fn(async () => 1);
    class LaterPage {
      readonly item = brandedLocator({ count });
    }
    registry.registerCompiledPom(LaterPage, {
      ...emptyManifest("LaterPage"),
      members: [{ memberName: "item", kind: "locator", access: "field" }],
    });
    session.register(LaterPage);

    expect(vi.getTimerCount()).toBe(1);
    await vi.runOnlyPendingTimersAsync();
    expect(count).toHaveBeenCalledOnce();
  });

  it("withholds a root-less class reached twice while keeping the other tools", async () => {
    const { registry, session, ayme, rootOf } = await setup();
    class Shared {
      readonly root = brandedLocator();
      open() {}
    }
    class Page {
      first = new Shared();
      second = new Shared();
      save() {}
    }
    const shared = {
      ...emptyManifest("Shared"),
      tools: [action("Shared.open")],
    };
    registry.registerCompiledPom(Shared, shared);
    // A loaded class of the same name in another module has its own root
    // declaration. It is not reached by this registration.
    const OtherShared = class Shared {
      root = brandedLocator();
    };
    ayme({ root: rootOf })(OtherShared);
    registry.registerCompiledPom(OtherShared, {
      ...emptyManifest("Shared"),
      file: "other/Shared.ts",
    });
    registry.registerCompiledPom(Page, {
      ...emptyManifest("Page"),
      tools: [{ ...action("save"), toolName: "Page.save" }],
      members: ["first", "second"].map((memberName) => ({
        memberName,
        kind: "component" as const,
        access: "field" as const,
        componentClassName: "Shared",
        collection: false,
      })),
      components: [shared],
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    session.register(Page);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        message:
          'The Page Object class "Shared" declares no root and is reached from more than one place: Page.first, Page.second.',
      })
    );
    await vi.runOnlyPendingTimersAsync();
    expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
      "Page.save",
    ]);
    class Unrelated {}
    registry.registerCompiledPom(Unrelated, emptyManifest("Unrelated"));
    session.register(Unrelated);
    expect(logged).toHaveBeenCalledOnce();
    session.stop();
    const { startSession } =
      await import("../../../testing/session.testSupport");
    const restarted = await startSession(session.page, {
      reach: alwaysReaches(),
    });
    started = restarted;
    restarted.register(Page);
    expect(logged).toHaveBeenCalledTimes(2);
    logged.mockRestore();
  });

  it("withdraws a shared root-less class on the second registration and restores it after disposal", async () => {
    const { registry, session } = await setup();
    class Shared {
      open() {}
    }
    class First {
      child = new Shared();
      save() {}
    }
    class Second {
      child = new Shared();
      save() {}
    }
    const shared = {
      ...emptyManifest("Shared"),
      tools: [action("Shared.open")],
    };
    registry.registerCompiledPom(Shared, shared);
    for (const Model of [First, Second])
      registry.registerCompiledPom(Model, {
        ...emptyManifest(Model.name),
        tools: [{ ...action("save"), toolName: `${Model.name}.save` }],
        members: [
          {
            memberName: "child",
            kind: "component",
            access: "field",
            componentClassName: "Shared",
            collection: false,
          },
        ],
        components: [shared],
      });
    session.register(First);
    await vi.runOnlyPendingTimersAsync();
    expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
      "First.save",
      "Shared.open",
    ]);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    session.register(Second);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        message:
          'The Page Object class "Shared" declares no root and is reached from more than one place: First.child, Second.child.',
      })
    );
    await vi.runOnlyPendingTimersAsync();
    expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
      "First.save",
      "Second.save",
    ]);
    session.unregister(Second);
    expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
      "First.save",
      "Shared.open",
    ]);
    logged.mockRestore();
  });

  it("refuses a root-less descendant of an empty collection and restores its tools after a rooted HMR replacement", async () => {
    const { registry, session, ayme, rootOf } = await setup();
    let Child = class Child {
      root = brandedLocator({ count: async () => 1 });
      open() {}
    };
    class Item {
      root = brandedLocator({ count: async () => 1 });
      child = new Child();
      open() {}
    }
    ayme({ root: rootOf })(Item);
    class Page {
      items: Item[] = [];
    }
    const child = {
      ...emptyManifest("Child"),
      file: "Child.ts",
      tools: [action("Child.open")],
    };
    const item = {
      ...emptyManifest("Item"),
      members: [
        {
          memberName: "child",
          kind: "component" as const,
          access: "field" as const,
          componentClassName: "Child",
          collection: false,
        },
      ],
      tools: [action("Item.open")],
    };
    const manifest = {
      ...emptyManifest("Page"),
      members: [
        {
          memberName: "items",
          kind: "component" as const,
          access: "field" as const,
          componentClassName: "Item",
          collection: true,
        },
      ],
      components: [item, child],
    };
    registry.registerCompiledPom(Child, child);
    registry.registerCompiledPom(Item, { ...item, components: [child] });
    registry.registerCompiledPom(Page, manifest);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    session.register(Page);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        message:
          'The Page Object class "Child" declares no root and has many instances below a collection: Page.items[].child (below a collection).',
      })
    );
    await vi.runOnlyPendingTimersAsync();
    expect(
      registry.listRegisteredPomTools().map(({ tool }) => tool.name)
    ).toEqual(["Item.open"]);
    session.unregister(Page);
    Child = class Child {
      root = brandedLocator({ count: async () => 1 });
      open() {}
    };
    ayme({ root: rootOf })(Child);
    registry.registerCompiledPom(Child, { ...child });
    const UpdatedPage = class Page {
      items = [new Item()];
    };
    registry.registerCompiledPom(UpdatedPage, { ...manifest });
    session.register(UpdatedPage);
    await vi.runOnlyPendingTimersAsync();
    expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
      "Item.open",
      "Child.open",
    ]);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it("allows repeated rooted classes with an inherited root and ignores action-return metadata", async () => {
    const { registry, session, ayme, rootOf } = await setup();
    class Base {
      root = brandedLocator({ count: async () => 1 });
    }
    ayme({ root: rootOf })(Base);
    class Panel extends Base {
      open() {}
    }
    class Returned {
      open() {}
    }
    class Page {
      first = new Panel();
      second = new Panel();
      open() {}
    }
    const panel = { ...emptyManifest("Panel"), tools: [action("Panel.open")] };
    const returned = {
      ...emptyManifest("Returned"),
      tools: [action("Returned.open")],
    };
    registry.registerCompiledPom(Panel, panel);
    registry.registerCompiledPom(Returned, returned);
    registry.registerCompiledPom(Page, {
      ...emptyManifest("Page"),
      tools: [
        { ...action("open"), toolName: "Page.open", returnPoms: ["Returned"] },
      ],
      members: ["first", "second"].map((memberName) => ({
        memberName,
        kind: "component" as const,
        access: "field" as const,
        componentClassName: "Panel",
        collection: false,
      })),
      components: [panel, returned],
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    session.register(Page);
    await vi.runOnlyPendingTimersAsync();
    expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
      "Page.open",
      "Panel.open",
    ]);
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it("rejects a distinct class whose name is already registered", async () => {
    const { registry, session } = await setup();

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
    registry.registerCompiledPom(FirstDialog, manifest());
    registry.registerCompiledPom(SecondDialog, manifest());

    session.register(FirstDialog);
    await vi.runOnlyPendingTimersAsync();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    session.register(SecondDialog);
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
    session.unregister(FirstDialog);
    expect(
      registry.listRegisteredPoms().map(({ instance }) => instance.constructor)
    ).toEqual([SecondDialog]);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it("lists a refused registration in the tree read, and no longer once the class it clashed with has left", async () => {
    const { registry, session } = await setup();
    const manifest = (): PomManifest => emptyManifest("Dialog");
    const FirstDialog = class Dialog {};
    const SecondDialog = class Dialog {};
    registry.registerCompiledPom(FirstDialog, manifest());
    registry.registerCompiledPom(SecondDialog, manifest());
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

    session.register(FirstDialog);
    session.register(SecondDialog);

    expect(await read()).toEqual([
      {
        diagnostic:
          'Cannot register the Page Object "Dialog": a different class with that name is already registered.',
      },
    ]);

    session.unregister(FirstDialog);

    expect(await read()).toEqual([]);
    logged.mockRestore();
  });

  it("rejects a Page Object reaching a different class with a reached name", async () => {
    const { registry, session } = await setup();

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
    registry.registerCompiledPom(
      OrdersPage,
      reachingRow("OrdersPage", "src/orders/Row.ts")
    );
    registry.registerCompiledPom(
      UsersPage,
      reachingRow("UsersPage", "src/users/Row.ts")
    );
    registry.registerCompiledPom(
      InvoicesPage,
      reachingRow("InvoicesPage", "src/orders/Row.ts")
    );

    session.register(OrdersPage);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    session.register(UsersPage);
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

    session.register(InvoicesPage);
    expect(registry.listRegisteredPoms().map(({ id }) => id)).toEqual([
      "OrdersPage",
      "InvoicesPage",
    ]);

    // Unregistering releases the name. InvoicesPage reaches the same Row
    // as OrdersPage, so UsersPage waits for both.
    session.unregister(OrdersPage);
    expect(registry.listRegisteredPoms().map(({ id }) => id)).toEqual([
      "InvoicesPage",
    ]);
    session.unregister(InvoicesPage);
    expect(registry.listRegisteredPoms().map(({ id }) => id)).toEqual([
      "UsersPage",
    ]);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it("rejects a Page Object that reaches two different classes with one name", async () => {
    const { registry, session } = await setup();

    class Row {}
    registry.registerCompiledPom(Row, {
      ...emptyManifest("Row"),
      components: [
        { className: "Row", members: [], tools: [action("Row.open")] },
      ],
    });

    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    session.register(Row);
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

  it("lets an HMR update of a shared child remount its Page Objects one by one", async () => {
    const { registry, session } = await setup();

    const compile = (className: string, rowTool: string, rowFile: string) => {
      const PomClass = { [className]: class {} }[className]!;
      registry.registerCompiledPom(PomClass, {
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
    session.register(Orders);
    session.register(Invoices);

    // Editing Row gives it a new tool. OrdersPage remounts with it while
    // InvoicesPage still holds the old Row, from the same file.
    session.unregister(Orders);
    const UpdatedOrders = compile("OrdersPage", "remove", "src/Row.ts");
    session.register(UpdatedOrders);
    const registered = () =>
      registry.listRegisteredPoms().map(({ instance }) => instance.constructor);
    expect(registered()).toEqual([Invoices, UpdatedOrders]);

    // A Row from another file still clashes.
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    session.register(compile("UsersPage", "open", "src/users/Row.ts"));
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
    const { registry, session } = await setup();

    const reachingRow = (className: string, rowFile?: string) => {
      const PomClass = { [className]: class {} }[className]!;
      registry.registerCompiledPom(PomClass, {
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
    session.register(reachingRow("LegacyPage"));
    session.register(reachingRow("OrdersPage", "src/orders/Row.ts"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    session.register(reachingRow("UsersPage", "src/users/Row.ts"));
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
    const { registry, session } = await setup();

    const reaching = (
      className: string,
      ...components: { className: string; file?: string; description: string }[]
    ) => {
      const PomClass = { [className]: class {} }[className]!;
      registry.registerCompiledPom(PomClass, {
        ...emptyManifest(className),
        components: components.map((component) => ({
          ...component,
          members: [],
          tools: [],
        })),
      });
      return PomClass;
    };
    // An HMR update of Row: one file, two shapes, so A and B match by file.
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
    session.register(A);
    session.register(B);
    session.register(C);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    session.register(D);
    expect(logged).toHaveBeenCalledOnce();
    // Without A, C's Row no longer matches B's, but D still clashes with
    // C's Badge.
    session.unregister(A);
    expect(registry.listRegisteredPoms().map(({ id }) => id)).toEqual([
      "B",
      "C",
    ]);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it("names both files when two top-level Page Objects share a name", async () => {
    const { registry, session } = await setup();

    const FirstDialog = class Dialog {};
    const SecondDialog = class Dialog {};
    registry.registerCompiledPom(FirstDialog, {
      ...emptyManifest("Dialog"),
      file: "src/a/Dialog.ts",
    });
    registry.registerCompiledPom(SecondDialog, {
      ...emptyManifest("Dialog"),
      file: "src/b/Dialog.ts",
    });
    session.register(FirstDialog);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    session.register(SecondDialog);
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

  it("registers an HMR-updated Page Object after its old class is gone", async () => {
    const { registry, session } = await setup();

    const OldPage = class SettingsPage {};
    const NewPage = class SettingsPage {};
    registry.registerCompiledPom(OldPage, emptyManifest("SettingsPage"));
    registry.registerCompiledPom(NewPage, {
      ...emptyManifest("SettingsPage"),
      tools: [{ ...action("save"), toolName: "SettingsPage.save" }],
    });

    session.register(OldPage);
    session.unregister(OldPage);
    session.register(NewPage);
    await vi.runOnlyPendingTimersAsync();
    expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
      "SettingsPage.save",
    ]);
  });

  it("keeps a registered class's tools when another build of its file declares a different root, before that build registers anything", async () => {
    const { registry, session, ayme, rootOf } = await setup();
    // A Session loads a rebuilt bundle before it knows the build is good,
    // and while the classes it replaces are still registered.
    const compile = (rooted: boolean) => {
      const Basket = class Basket {
        root = brandedLocator();
        add() {}
      };
      if (rooted) ayme({ root: rootOf })(Basket);
      registry.registerCompiledPom(Basket, {
        ...emptyManifest("Basket"),
        file: "Basket.ts",
        members: [{ memberName: "root", kind: "locator", access: "field" }],
        tools: [action("Basket.add")],
      });
      const Shop = class Shop {
        basket = new Basket();
      };
      registry.registerCompiledPom(Shop, {
        ...emptyManifest("Shop"),
        file: "Shop.ts",
        members: [
          {
            memberName: "basket",
            kind: "component",
            access: "field",
            componentClassName: "Basket",
            collection: false,
          },
        ],
        components: [
          {
            className: "Basket",
            file: "Basket.ts",
            members: [{ memberName: "root", kind: "locator", access: "field" }],
            tools: [action("Basket.add")],
          },
        ],
      });
      return { Basket, Shop };
    };
    const rootedNow = () =>
      registry
        .listRegisteredPomTools()
        .map(({ tool }) => [tool.name, tool.rooted]);
    const installed = compile(true);
    session.register(installed.Basket);
    await vi.runOnlyPendingTimersAsync();
    expect(rootedNow()).toEqual([["Basket.add", true]]);
    session.unregister(installed.Basket);
    session.register(installed.Shop);
    await vi.runOnlyPendingTimersAsync();
    expect(rootedNow()).toEqual([["Basket.add", true]]);

    compile(false);
    pageChanges();
    await vi.runOnlyPendingTimersAsync();

    expect(rootedNow()).toEqual([["Basket.add", true]]);
    session.unregister(installed.Shop);
    session.register(installed.Basket);
    await vi.runOnlyPendingTimersAsync();
    expect(rootedNow()).toEqual([["Basket.add", true]]);
  });

  describe("builds of Board.ts, where Board reaches Card", () => {
    type Order = "board-first" | "card-first";
    type Register = (PomClass: object, manifest: PomManifest) => void;
    const card = {
      className: "Card",
      file: "Board.ts",
      members: [
        { memberName: "root", kind: "locator", access: "field" } as const,
      ],
      tools: [action("Card.open")],
      components: [],
    };
    const board: PomManifest = {
      ...emptyManifest("Board"),
      file: "Board.ts",
      members: [
        {
          memberName: "card",
          kind: "component",
          access: "field",
          componentClassName: "Card",
          collection: false,
        },
      ],
      components: [card],
    };
    /** A Card class, rooted when `rooted`. */
    function cardClass(
      { ayme, rootOf }: Awaited<ReturnType<typeof setup>>,
      rooted: boolean
    ) {
      const Card = class Card {
        root = brandedLocator();
        open() {}
      };
      if (rooted) ayme({ root: rootOf })(Card);
      return Card;
    }
    /** One build of Board.ts through `register`, a build's own unless
     * given, its classes registered in `order`, as the compiler registers
     * them in the order the file declares them. */
    function compile(
      setUp: Awaited<ReturnType<typeof setup>>,
      cardRooted: boolean,
      order: Order,
      register: Register = setUp.registry.buildRegistration()
    ) {
      const Card = cardClass(setUp, cardRooted);
      const Board = class Board {
        card = new Card();
      };
      if (order === "card-first") register(Card, card);
      register(Board, board);
      if (order === "board-first") register(Card, card);
      return Board;
    }
    const takesId = async (setUp: Awaited<ReturnType<typeof setup>>) => {
      const { pageObjectToolTakesId } = await import("../../runtime");
      return pageObjectToolTakesId(setUp.session.ayme, "Card.open");
    };

    it.each([
      ["board-first", true],
      ["card-first", true],
      ["board-first", false],
      ["card-first", false],
    ] as const)(
      "makes Card's tools take an id as a rebuild swapped in declares its root (%s, rooted: %s)",
      async (order, rootedAfter) => {
        const setUp = await setup();
        const { replacePageObjects } = await import("../../runtime");
        const running = compile(setUp, !rootedAfter, order);
        setUp.session.register(running);
        await vi.runOnlyPendingTimersAsync();
        expect(await takesId(setUp)).toBe(!rootedAfter);

        const rebuilt = compile(setUp, rootedAfter, order);
        replacePageObjects(setUp.session.ayme, [running], [rebuilt]);

        expect(await takesId(setUp)).toBe(rootedAfter);
      }
    );

    it.each(["board-first", "card-first"] as const)(
      "keeps Card's tools as the running build declares its root after a candidate is loaded and refused (%s)",
      async (order) => {
        const setUp = await setup();
        setUp.session.register(compile(setUp, true, order));
        await vi.runOnlyPendingTimersAsync();
        expect(await takesId(setUp)).toBe(true);

        // A Session loads a candidate before it checks it; this one it
        // refuses, so nothing is swapped.
        compile(setUp, false, order);
        pageChanges();
        await vi.runOnlyPendingTimersAsync();

        expect(await takesId(setUp)).toBe(true);
      }
    );

    it("reads Card's root from the rebuild when a class new to it registers before Card", async () => {
      const setUp = await setup();
      const { replacePageObjects, pageObjectToolTakesId } =
        await import("../../runtime");
      const running = compile(setUp, true, "board-first");
      setUp.session.register(running);
      await vi.runOnlyPendingTimersAsync();

      const register = setUp.registry.buildRegistration();
      const Header = class Header {
        card = {};
      };
      register(Header, { ...board, className: "Header" });
      compile(setUp, false, "board-first", register);
      replacePageObjects(setUp.session.ayme, [running], [Header]);

      expect(pageObjectToolTakesId(setUp.session.ayme, "Card.open")).toBe(
        false
      );
    });

    it("keeps Card's tools as the running build declares its root after a candidate whose load spans turns is loaded and refused", async () => {
      const setUp = await setup();
      // As a Session loads a build whose Board.ts waits at its top level
      // after Card.ts registered, while another build loads.
      const loadAcrossTurns = async (cardRooted: boolean) => {
        const register = setUp.registry.buildRegistration();
        const Card = cardClass(setUp, cardRooted);
        register(Card, card);
        await Promise.resolve();
        const Board = class Board {
          card = new Card();
        };
        register(Board, board);
        return Board;
      };
      const running = loadAcrossTurns(true);
      const candidate = loadAcrossTurns(false);
      setUp.session.register(await running);
      await candidate;
      await vi.runOnlyPendingTimersAsync();

      expect(await takesId(setUp)).toBe(true);
    });

    it("reads the root of a shared class, as of an installed package a rebuild does not load again, and keeps it once a candidate registers a class of that file and name", async () => {
      const setUp = await setup();
      const Card = cardClass(setUp, true);
      setUp.registry.registerCompiledPom(Card, card);
      const register = setUp.registry.buildRegistration();
      const Board = class Board {
        card = new Card();
      };
      register(Board, board);

      setUp.session.register(Board);
      // Before any read of the page, so no instance says it either.
      const before = await takesId(setUp);
      // The candidate builds Card from its edited source instead.
      setUp.registry.buildRegistration()(cardClass(setUp, false), card);
      pageChanges();
      await vi.runOnlyPendingTimersAsync();

      expect([before, await takesId(setUp)]).toEqual([true, true]);
    });

    it("reads the root of a shared class that registers after the class that reaches it, as in an import cycle without a Session", async () => {
      const setUp = await setup();
      const Card = cardClass(setUp, true);
      const Board = class Board {
        card = new Card();
      };
      setUp.registry.registerCompiledPom(Board, board);
      await Promise.resolve();
      setUp.registry.registerCompiledPom(Card, card);

      setUp.session.register(Board);

      // Before any read of the page, so no instance says it either.
      expect(await takesId(setUp)).toBe(true);
    });

    it("keeps the root a class first read for a shared class it reaches when that class registers again", async () => {
      const setUp = await setup();
      const Board = compile(
        setUp,
        true,
        "card-first",
        setUp.registry.registerCompiledPom
      );
      setUp.session.register(Board);
      await vi.runOnlyPendingTimersAsync();
      expect(await takesId(setUp)).toBe(true);

      setUp.registry.registerCompiledPom(cardClass(setUp, false), card);
      pageChanges();
      await vi.runOnlyPendingTimersAsync();

      expect(await takesId(setUp)).toBe(true);
    });

    it("reads one declaration of Card's root for its refusal and its tools when two registered builds declare it differently", async () => {
      const setUp = await setup();
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      // Card reached from two places in each build, which refuses a rootless
      // Card.
      const twice: PomManifest = {
        ...board,
        members: [
          ...board.members,
          { ...board.members[0]!, memberName: "other" } as const,
        ],
      };
      const build = (rooted: boolean, className: string) => {
        const register = setUp.registry.buildRegistration();
        const Card = cardClass(setUp, rooted);
        register(Card, card);
        const Owner = class {
          card = new Card();
          other = new Card();
        };
        register(Owner, { ...twice, className });
        return Owner;
      };
      setUp.session.register(build(true, "Board"));
      setUp.session.register(build(false, "Shelf"));
      await vi.runOnlyPendingTimersAsync();

      expect([
        await takesId(setUp),
        logged.mock.calls.flat().map(String).join("\n"),
      ]).toEqual([true, ""]);
      logged.mockRestore();
    });

    it("reads Card's root from the running build once Card registers there, though a candidate's installed Card of that file and name answered first", async () => {
      const setUp = await setup();
      const register = setUp.registry.buildRegistration();
      const Card = cardClass(setUp, true);
      // Board imports Card lazily, so Card is not registered yet.
      const Board = class Board {
        card = new Card();
      };
      register(Board, board);
      setUp.session.register(Board);
      // A candidate loads an installed rootless Card that compiles to the
      // same file key, which registers with the shared classes.
      setUp.registry.registerCompiledPom(cardClass(setUp, false), card);
      pageChanges();
      await vi.runOnlyPendingTimersAsync();

      register(Card, card);
      pageChanges();
      await vi.runOnlyPendingTimersAsync();

      expect(await takesId(setUp)).toBe(true);
    });

    it("reads Card's root as Board's build declared it when Board registered, though an older copy of Card registers later in the same build", async () => {
      const setUp = await setup();
      const register = setUp.registry.buildRegistration();
      // Board.ts imports Card from Card.ts, which registers first.
      const fromCardTs = { ...card, file: "Card.ts" };
      const Card = cardClass(setUp, true);
      register(Card, fromCardTs);
      const Board = class Board {
        card = new Card();
      };
      register(Board, { ...board, components: [fromCardTs] });
      // The entry imports an older compiled copy of Card.ts for its side
      // effects.
      register(cardClass(setUp, false), fromCardTs);

      setUp.session.register(Board);
      await vi.runOnlyPendingTimersAsync();

      expect(await takesId(setUp)).toBe(true);
    });

    it.each([
      ["below a collection, rootless", true, false, false],
      ["once, rootless", false, false, true],
      ["below a collection, rooted", true, true, true],
    ] as const)(
      "lists Card's tools as Card's root and place in a rebuild say once the rebuild's lazily imported Card registers after the Swap (Card %s)",
      async (_, collection, cardRooted, listed) => {
        const setUp = await setup();
        const logged = vi.spyOn(console, "error").mockImplementation(() => {});
        const { replacePageObjects } = await import("../../runtime");
        const reaching: PomManifest = {
          ...board,
          members: [{ ...board.members[0]!, collection } as const],
        };
        // The running build registers Card eagerly, before Board.
        const runningRegister = setUp.registry.buildRegistration();
        const RunningCard = cardClass(setUp, cardRooted);
        runningRegister(RunningCard, card);
        const Running = class Board {
          card = collection ? [new RunningCard()] : new RunningCard();
        };
        runningRegister(Running, reaching);
        setUp.session.register(Running);
        await vi.runOnlyPendingTimersAsync();

        const register = setUp.registry.buildRegistration();
        const Card = cardClass(setUp, cardRooted);
        const Rebuilt = class Board {
          card = collection ? [new Card()] : new Card();
        };
        register(Rebuilt, reaching);
        replacePageObjects(setUp.session.ayme, [Running], [Rebuilt]);
        register(Card, card);
        pageChanges();
        await vi.runOnlyPendingTimersAsync();

        expect(
          setUp.registry
            .listRegisteredPomTools()
            .map(({ tool }) => tool.name)
            .includes("Card.open")
        ).toBe(listed);
        logged.mockRestore();
      }
    );

    it("withholds the tools of a rootless Card reached twice once Card registers after Board was admitted", async () => {
      const setUp = await setup();
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const register = setUp.registry.buildRegistration();
      const Card = cardClass(setUp, false);
      // Board imports Card lazily, and the compiler cannot tell its root
      // from options held in a variable.
      const Board = class Board {
        card = new Card();
        other = new Card();
      };
      register(Board, {
        ...board,
        members: [
          ...board.members,
          { ...board.members[0]!, memberName: "other" } as const,
        ],
      });
      setUp.session.register(Board);
      await vi.runOnlyPendingTimersAsync();

      register(Card, card);
      pageChanges();
      await vi.runOnlyPendingTimersAsync();

      expect([
        setUp.registry.listAvailablePomTools().map(({ name }) => name),
        logged.mock.calls.flat().map(String).join("\n"),
      ]).toEqual([[], expect.stringContaining('"Card" declares no root')]);
      logged.mockRestore();
    });
  });

  describe("a Host's Page Objects replaced by a rebuild", () => {
    /** A compiled class named `className`, as a rebuild loads it, whose
     * constructor runs `made`. */
    function compiled(
      registry: { registerCompiledPom(model: object, manifest: object): void },
      className: string,
      made: () => void = () => {}
    ) {
      const PomClass = {
        [className]: class {
          constructor() {
            made();
          }
        },
      }[className]!;
      registry.registerCompiledPom(PomClass, {
        ...emptyManifest(className),
        tools: [{ ...action("open"), toolName: `${className}.open` }],
      });
      return PomClass;
    }

    it("replaces them all at once, and its subscribers hear of it once", async () => {
      const { registry, session } = await setup();
      const { replacePageObjects } = await import("../../runtime");
      const running = [compiled(registry, "Shop"), compiled(registry, "Cart")];
      for (const model of running) session.register(model);
      const rebuilt = [compiled(registry, "Shop"), compiled(registry, "Cart")];
      const heard = vi.fn();
      registry.subscribeToRegisteredPoms(heard);

      replacePageObjects(session.ayme, running, rebuilt);

      expect(
        registry
          .listRegisteredPoms()
          .map(({ instance }) => instance.constructor)
      ).toEqual(rebuilt);
      expect(heard).toHaveBeenCalledOnce();
    });

    it("changes nothing when a rebuilt class cannot be made, also once another was", async () => {
      const { registry, session } = await setup();
      const { replacePageObjects } = await import("../../runtime");
      const running = [compiled(registry, "Shop"), compiled(registry, "Cart")];
      for (const model of running) session.register(model);
      const made = vi.fn();
      const rebuilt = [
        compiled(registry, "Shop", made),
        compiled(registry, "Cart", () => {
          throw new Error("Cart could not be made.");
        }),
      ];
      const heard = vi.fn();
      registry.subscribeToRegisteredPoms(heard);

      expect(() => replacePageObjects(session.ayme, running, rebuilt)).toThrow(
        "Cart could not be made."
      );

      expect(made).toHaveBeenCalledOnce();
      expect(
        registry
          .listRegisteredPoms()
          .map(({ instance }) => instance.constructor)
      ).toEqual(running);
      expect(heard).not.toHaveBeenCalled();
    });

    it("says a tool takes a Page Object Id while its class, as registered now, declares a root", async () => {
      const { registry, session, ayme, rootOf } = await setup();
      const { replacePageObjects, pageObjectToolTakesId } =
        await import("../../runtime");
      const rooted = compiled(registry, "Panel");
      ayme({ root: rootOf })(rooted);
      registry.registerCompiledPom(rooted, {
        ...emptyManifest("Panel"),
        tools: [{ ...action("open"), toolName: "Panel.open" }],
      });
      session.register(rooted);
      expect(pageObjectToolTakesId(session.ayme, "Panel.open")).toBe(true);

      replacePageObjects(session.ayme, [rooted], [compiled(registry, "Panel")]);

      expect(pageObjectToolTakesId(session.ayme, "Panel.open")).toBe(false);
      expect(pageObjectToolTakesId(session.ayme, "Basket.add")).toBe(false);
    });

    it("lists the rebuilt classes' tools once a read of the page that began after the Swap ends", async () => {
      const { registry, session } = await setup();
      const { replacePageObjects, observePageObjects } =
        await import("../../runtime");
      const running = [compiled(registry, "Shop")];
      session.register(running[0]!);
      await vi.runOnlyPendingTimersAsync();
      replacePageObjects(session.ayme, running, [compiled(registry, "Shop")]);
      expect(registry.listAvailablePomTools()).toEqual([]);

      let read = false;
      const observed = observePageObjects(session.ayme).then(
        () => (read = true)
      );
      await Promise.resolve();
      expect(read).toBe(false);
      await vi.runOnlyPendingTimersAsync();
      await observed;

      expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
        "Shop.open",
      ]);
    });

    it("tells its subscribers nothing when it changes nothing, also after a change", async () => {
      const { registry, session } = await setup();
      const { replacePageObjects } = await import("../../runtime");
      const running = [compiled(registry, "Shop")];
      session.register(running[0]!);
      const heard = vi.fn();
      registry.subscribeToRegisteredPoms(heard);

      replacePageObjects(session.ayme, [], []);
      expect(heard).not.toHaveBeenCalled();
      replacePageObjects(session.ayme, running, [compiled(registry, "Shop")]);
      replacePageObjects(session.ayme, [], []);

      expect(heard).toHaveBeenCalledOnce();
    });

    it("stops observing the page once it replaces every class with none", async () => {
      const { registry, session } = await setup();
      const { replacePageObjects } = await import("../../runtime");
      const running = [compiled(registry, "Shop")];
      session.register(running[0]!);
      expect(pageObjectProbe.source).toBeTypeOf("function");

      replacePageObjects(session.ayme, running, []);

      expect(pageObjectProbe.source).toBeUndefined();
    });

    it("makes a rebuilt class listed twice once", async () => {
      const { registry, session } = await setup();
      const { replacePageObjects } = await import("../../runtime");
      const running = [compiled(registry, "Shop")];
      session.register(running[0]!);
      const made = vi.fn();
      const rebuilt = compiled(registry, "Shop", made);

      replacePageObjects(session.ayme, running, [rebuilt, rebuilt]);

      expect(made).toHaveBeenCalledOnce();
    });

    it("registers only the rebuilt classes when the session starts again", async () => {
      const { registry, session } = await setup();
      const { replacePageObjects } = await import("../../runtime");
      const running = [compiled(registry, "Shop")];
      session.register(running[0]!);
      const rebuilt = [compiled(registry, "Shop")];
      replacePageObjects(session.ayme, running, rebuilt);

      session.stop();
      started = { ...session, stop: await session.ayme.start() };

      expect(
        registry
          .listRegisteredPoms()
          .map(({ instance }) => instance.constructor)
      ).toEqual(rebuilt);
    });

    it("says a tool takes a Page Object Id among the tools of other classes", async () => {
      const { registry, session, ayme, rootOf } = await setup();
      const { pageObjectToolTakesId } = await import("../../runtime");
      session.register(compiled(registry, "Basket"));
      const rooted = compiled(registry, "Panel");
      ayme({ root: rootOf })(rooted);
      registry.registerCompiledPom(rooted, {
        ...emptyManifest("Panel"),
        tools: [{ ...action("open"), toolName: "Panel.open" }],
      });
      session.register(rooted);

      expect(pageObjectToolTakesId(session.ayme, "Panel.open")).toBe(true);
      expect(pageObjectToolTakesId(session.ayme, "Basket.open")).toBe(false);
    });

    it("lets go of the instances of the classes it replaced", async () => {
      const { registry, session } = await setup();
      const { replacePageObjects } = await import("../../runtime");
      const running = [compiled(registry, "Shop")];
      session.register(running[0]!);
      const instance = session.ayme.pom.get(running[0]!);
      const rebuilt = [compiled(registry, "Shop")];

      replacePageObjects(session.ayme, running, rebuilt);

      expect(session.ayme.pom.get(running[0]!)).not.toBe(instance);
    });
  });

  it("reports an observation error for a manifest-declared locator without a brand", async () => {
    const { registry, session } = await setup();

    class UnbrandedLocatorPage {
      readonly link = { count: async () => 1 };
    }
    registry.registerCompiledPom(UnbrandedLocatorPage, {
      ...emptyManifest("UnbrandedLocatorPage"),
      members: [{ memberName: "link", kind: "locator", access: "field" }],
    });
    session.register(UnbrandedLocatorPage);

    await vi.runOnlyPendingTimersAsync();

    const poms = registry.listRegisteredPoms();
    const observations = poms[0]?.memberObservations ?? [];
    const linkObs = observations.find((o) => o.memberName === "link");
    expect(linkObs).toBeDefined();
    expect(linkObs?.count).toBe(0);
    expect(linkObs?.error).toMatch(/not a browser locator/);
  });

  it("lists no Page Object's tools before its first observation, whatever its kind", async () => {
    const { registry, session, ayme, rootOf } = await setup();

    class RootedPage {
      readonly root = brandedLocator({ count: async () => 1 });
      save() {}
    }
    ayme({ root: rootOf })(RootedPage);
    class RootlessPage {
      open() {}
    }
    class PredicatePage {
      close() {}
    }
    ayme.action({ available: () => "Nothing to close" })(
      PredicatePage.prototype,
      "close",
      Object.getOwnPropertyDescriptor(PredicatePage.prototype, "close")!
    );
    registry.registerCompiledPom(RootedPage, {
      ...emptyManifest("RootedPage"),
      members: [{ memberName: "root", kind: "locator", access: "field" }],
      tools: [action("save")],
    });
    registry.registerCompiledPom(RootlessPage, {
      ...emptyManifest("RootlessPage"),
      tools: [action("open")],
    });
    registry.registerCompiledPom(PredicatePage, {
      ...emptyManifest("PredicatePage"),
      tools: [action("close")],
    });
    session.register(RootedPage);
    session.register(RootlessPage);
    session.register(PredicatePage);
    const listed = () =>
      registry
        .listRegisteredPomTools()
        .map(({ tool, present, available, reason }) => [
          tool.name,
          { present, available, reason },
        ]);

    expect(listed()).toEqual([
      ["save", { present: false, available: false, reason: undefined }],
      ["open", { present: false, available: false, reason: undefined }],
      ["close", { present: false, available: false, reason: undefined }],
    ]);

    await vi.runOnlyPendingTimersAsync();
    expect(listed()).toEqual([
      ["save", { present: true, available: true, reason: undefined }],
      ["open", { present: true, available: true, reason: undefined }],
      [
        "close",
        { present: true, available: false, reason: "Nothing to close" },
      ],
    ]);
  });

  it("lists a Page Object's tools once its own observation completes, while another's is still pending", async () => {
    const { registry, session, ayme, rootOf } = await setup();

    class StuckPage {
      // A root that never answers how many elements it matches.
      readonly root = brandedLocator({ count: () => new Promise(() => {}) });
      save() {}
    }
    ayme({ root: rootOf })(StuckPage);
    class Toolbar {
      reset() {}
    }
    registry.registerCompiledPom(StuckPage, {
      ...emptyManifest("StuckPage"),
      members: [{ memberName: "root", kind: "locator", access: "field" }],
      tools: [action("save")],
    });
    registry.registerCompiledPom(Toolbar, {
      ...emptyManifest("Toolbar"),
      tools: [action("reset")],
    });
    session.register(StuckPage);
    session.register(Toolbar);
    const listed = () =>
      registry
        .listRegisteredPomTools()
        .map(({ tool, present, available }) => [
          tool.name,
          { present, available },
        ]);

    await vi.runOnlyPendingTimersAsync();
    expect(listed()).toEqual([
      ["save", { present: false, available: false }],
      ["reset", { present: true, available: true }],
    ]);
  });

  it("ends a probe only once every observation has, even when a subscriber throws", async () => {
    const { registry, session, ayme, rootOf } = await setup();

    let answering = false;
    const pendingCounts: ((count: number) => void)[] = [];
    class SlowPage {
      readonly root = brandedLocator({
        count: () =>
          answering
            ? Promise.resolve(1)
            : new Promise<number>((resolve) => pendingCounts.push(resolve)),
      });
      save() {}
    }
    ayme({ root: rootOf })(SlowPage);
    class Toolbar {
      reset() {}
    }
    registry.registerCompiledPom(SlowPage, {
      ...emptyManifest("SlowPage"),
      members: [{ memberName: "root", kind: "locator", access: "field" }],
      tools: [action("save")],
    });
    registry.registerCompiledPom(Toolbar, {
      ...emptyManifest("Toolbar"),
      tools: [action("reset")],
    });
    session.register(SlowPage);
    session.register(Toolbar);
    const unsubscribe = registry.subscribeToRegisteredPoms(() => {
      throw new Error("subscriber failed");
    });

    let settled = false;
    const probe = registry.probeRegisteredPomMembers().finally(() => {
      settled = true;
    });
    probe.catch(() => {});
    await vi.waitFor(() =>
      expect(
        registry.listRegisteredPomTools().map(({ tool }) => tool.name)
      ).toContain("reset")
    );
    await vi.waitFor(() => expect(pendingCounts).not.toHaveLength(0));
    // Toolbar's commit made the subscriber throw; SlowPage is still observing.
    expect(settled).toBe(false);

    // SlowPage's root answers now, so its observation ends.
    answering = true;
    for (const answer of pendingCounts) answer(1);
    await expect(probe).rejects.toThrow("subscriber failed");

    unsubscribe();
  });

  it("keeps tools inactive when a declared root is missing", async () => {
    const { registry, session, ayme, rootOf } = await setup();

    class MissingRootPage {
      declare readonly root: Locator;
      readonly save = vi.fn();
    }
    ayme({ root: rootOf })(MissingRootPage);
    registry.registerCompiledPom(MissingRootPage, {
      ...emptyManifest("MissingRootPage"),
      tools: [action("save")],
    });
    session.register(MissingRootPage);

    await vi.runOnlyPendingTimersAsync();

    expect(registry.listAvailablePomTools()).toEqual([]);
    expect(
      registry
        .listRegisteredPomTools()
        .map(({ tool, available }) => [tool.name, available])
    ).toEqual([["save", false]]);
  });

  it("names the failure of a Page Object whose present predicate threw as why its tools are absent, and none for one that is simply absent", async () => {
    const { registry, session, ayme } = await setup();

    class PresentThrows {
      save() {}
    }
    ayme({
      present: () => {
        throw new Error("no URLPattern");
      },
    })(PresentThrows);
    registry.registerCompiledPom(PresentThrows, {
      ...emptyManifest("PresentThrows"),
      tools: [action("PresentThrows.save")],
    });
    class Absent {
      save() {}
    }
    ayme({ present: () => false })(Absent);
    registry.registerCompiledPom(Absent, {
      ...emptyManifest("Absent"),
      tools: [action("Absent.save")],
    });
    session.register(PresentThrows);
    session.register(Absent);
    await vi.runOnlyPendingTimersAsync();

    const [threw, absent] = registry.listRegisteredPomTools();
    expect(threw).toMatchObject({ present: false });
    expect(absent).toMatchObject({ present: false });
    expect(registry.whyAbsent("PresentThrows")).toBe(
      "PresentThrows: its present predicate threw no URLPattern."
    );
    expect(registry.whyAbsent("Absent")).toBeUndefined();
  });

  it("refuses a call of a tool whose Page Object no read has observed yet, as not on the page", async () => {
    const { registry, session, ayme } = await setup();
    class Unseen {
      save() {}
    }
    ayme({})(Unseen);
    registry.registerCompiledPom(Unseen, {
      ...emptyManifest("Unseen"),
      tools: [action("Unseen.save")],
    });
    session.register(Unseen);

    await expect(
      registry
        .listRegisteredPomTools()[0]!
        .tool.execute({ args: {} }, pomRunContext())
    ).rejects.toThrow(
      "Unseen.save is unavailable: its Page Object is not on the page."
    );
  });

  it("lists a root's tools absent once the probe that follows a change finds its element left the page", async () => {
    const { registry, session, ayme, rootOf } = await setup();
    const element = { isConnected: true } as Element;
    let count = 1;

    class RootedPage {
      readonly root = brandedLocator({ count: async () => count }, element);
      save() {}
    }
    ayme({ root: rootOf })(RootedPage);
    registry.registerCompiledPom(RootedPage, {
      ...emptyManifest("RootedPage"),
      members: [{ memberName: "root", kind: "locator", access: "field" }],
      tools: [action("save")],
    });
    session.register(RootedPage);
    await vi.runOnlyPendingTimersAsync();
    expect(registry.listAvailablePomTools()).toHaveLength(1);

    count = 0;
    pageChanges();
    await vi.runOnlyPendingTimersAsync();
    expect(registry.listRegisteredPomTools()).toEqual([
      expect.objectContaining({ present: false, available: false }),
    ]);
  });

  it("does not notify when a probe observes the same present root again", async () => {
    const { registry, session, ayme, rootOf } = await setup();

    class RootedPage {
      readonly root = brandedLocator({
        count: async () => 1,
        isVisible: async () => true,
        evaluate: async () => ({ present: true, available: true }),
      });
      save() {}
    }
    ayme({ root: rootOf })(RootedPage);
    registry.registerCompiledPom(RootedPage, {
      ...emptyManifest("RootedPage"),
      members: [{ memberName: "root", kind: "locator", access: "field" }],
      tools: [action("save")],
    });
    session.register(RootedPage);
    const subscriber = vi.fn();
    registry.subscribeToRegisteredPoms(subscriber);

    await vi.runOnlyPendingTimersAsync();
    expect(registry.listRegisteredPomTools()).toEqual([
      expect.objectContaining({ present: true, available: true }),
    ]);
    expect(subscriber).toHaveBeenCalledOnce();

    pageChanges();
    await vi.runOnlyPendingTimersAsync();
    expect(subscriber).toHaveBeenCalledOnce();
  });

  it("lists an obstructed root's tools unavailable, naming what is in the way by its role and name", async () => {
    rootMeasure.current = () => ({
      present: true,
      available: false,
      inTheWay: 'dialog "Delete"',
    });
    const { registry, session, ayme, rootOf } = await setup();

    class CoveredPage {
      readonly root = brandedLocator({ count: async () => 1 });
      save() {}
    }
    ayme({ root: rootOf })(CoveredPage);
    registry.registerCompiledPom(CoveredPage, {
      ...emptyManifest("CoveredPage"),
      members: [{ memberName: "root", kind: "locator", access: "field" }],
      tools: [action("save")],
    });
    session.register(CoveredPage);
    await vi.runOnlyPendingTimersAsync();

    expect(registry.listRegisteredPomTools()).toEqual([
      expect.objectContaining({
        present: true,
        available: false,
        reason: 'a click would not reach it; dialog "Delete" is in the way',
      }),
    ]);
  });

  it("bounds recursive component manifests to the current component path", async () => {
    const { registry, session, rooted } = await setup();

    class RecursivePage {
      readonly node = rooted(brandedLocator({ count: async () => 1 }), {
        open: vi.fn(),
      });
    }
    registry.registerCompiledPom(RecursivePage, {
      className: "RecursivePage",
      tools: [],
      members: [
        {
          memberName: "node",
          kind: "component",
          access: "field",
          componentClassName: "Node",
          collection: false,
        },
      ],
      components: [
        {
          className: "Node",
          members: [
            { memberName: "root", kind: "locator", access: "field" },
            {
              memberName: "child",
              kind: "component",
              access: "field",
              componentClassName: "Node",
              collection: false,
            },
          ],
          tools: [action("Node.open")],
        },
      ],
    });

    session.register(RecursivePage);
    await vi.runOnlyPendingTimersAsync();

    expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
      "Node.open",
    ]);
  });

  it("lists tools for live singular and nested component roots", async () => {
    const { registry, session, rooted } = await setup();

    let dialogRootCount = 1;
    let panelRootCount = 0;
    const dialogElement = { isConnected: true } as Element;
    const panelElement = { isConnected: true } as Element;
    resolvesTo("e21", dialogElement);
    resolvesTo("e22", panelElement);
    const confirm = vi.fn();
    const save = vi.fn();
    class NestedPage {
      readonly dialog = rooted(
        brandedLocator({ count: async () => dialogRootCount }, dialogElement),
        {
          confirm,
          panel: rooted(
            brandedLocator({ count: async () => panelRootCount }, panelElement),
            {
              save,
            }
          ),
        }
      );
    }
    registry.registerCompiledPom(NestedPage, {
      className: "NestedPage",
      tools: [],
      members: [
        {
          memberName: "dialog",
          kind: "component",
          access: "field",
          componentClassName: "Dialog",
          collection: false,
        },
      ],
      components: [
        {
          className: "Dialog",
          members: [
            { memberName: "root", kind: "locator", access: "field" },
            {
              memberName: "panel",
              kind: "component",
              access: "field",
              componentClassName: "Panel",
              collection: false,
            },
          ],
          tools: [action("Dialog.confirm")],
        },
        {
          className: "Panel",
          members: [{ memberName: "root", kind: "locator", access: "field" }],
          tools: [action("Panel.save")],
        },
      ],
    });
    session.register(NestedPage);

    await vi.runOnlyPendingTimersAsync();
    expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
      "Dialog.confirm",
    ]);

    const confirmTool = registry.listAvailablePomTools()[0];
    await confirmTool?.execute(
      { id: await idOf(registry, "e21") },
      pomRunContext()
    );
    expect(confirm).toHaveBeenCalledOnce();

    panelRootCount = 1;
    pageChanges();
    await vi.runOnlyPendingTimersAsync();
    expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
      "Dialog.confirm",
      "Panel.save",
    ]);

    const nestedTool = registry.listAvailablePomTools()[1];
    await nestedTool?.execute(
      { id: await idOf(registry, "e22") },
      pomRunContext()
    );
    expect(save).toHaveBeenCalledOnce();

    dialogRootCount = 0;
    panelRootCount = 0;
    pageChanges();
    await vi.runOnlyPendingTimersAsync();
    expect(registry.listAvailablePomTools()).toHaveLength(0);
  });

  it("lists collection tools as available only for their direct available roots", async () => {
    const { registry, session, rooted } = await setup();

    let rootCount = 0;
    class ItemsPage {
      readonly addItem = vi.fn();
      readonly items = [
        rooted(brandedLocator({ count: async () => rootCount }), {
          child: rooted(brandedLocator({ count: async () => 1 }), {}),
          archive: vi.fn(),
        }),
      ];
    }
    registry.registerCompiledPom(ItemsPage, {
      className: "ItemsPage",
      tools: [action("ItemsPage.addItem")],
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
            { memberName: "root", kind: "locator", access: "field" },
            {
              memberName: "child",
              kind: "component",
              access: "field",
              componentClassName: "Child",
              collection: false,
            },
          ],
          tools: [action("Item.archive")],
        },
        {
          className: "Child",
          members: [{ memberName: "root", kind: "locator", access: "field" }],
          tools: [],
        },
      ],
    });
    session.register(ItemsPage);

    // Nothing is listed before the first observation has run.
    expect(registry.listAvailablePomTools()).toEqual([]);

    await vi.runOnlyPendingTimersAsync();
    expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
      "ItemsPage.addItem",
    ]);
    const flags = () =>
      registry
        .listRegisteredPomTools()
        .map(({ tool, available }) => [tool.name, available]);
    // Every registered tool stays listed, flagged.
    expect(flags()).toEqual([
      ["ItemsPage.addItem", true],
      ["Item.archive", false],
    ]);

    rootCount = 1;
    pageChanges();
    await vi.runOnlyPendingTimersAsync();
    expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
      "ItemsPage.addItem",
      "Item.archive",
    ]);
    expect(flags()).toEqual([
      ["ItemsPage.addItem", true],
      ["Item.archive", true],
    ]);

    rootCount = 0;
    pageChanges();
    await vi.runOnlyPendingTimersAsync();
    expect(registry.listAvailablePomTools().map(({ name }) => name)).toEqual([
      "ItemsPage.addItem",
    ]);
  });

  it("resolves method-backed collections from the current returned array", async () => {
    const { registry, session, rooted } = await setup();

    const firstElement = { isConnected: true } as Element;
    const secondElement = { isConnected: true } as Element;
    const replacementElement = { isConnected: true } as Element;
    const firstArchive = vi.fn(() => "first");
    const secondArchive = vi.fn(() => "second");
    const replacementArchive = vi.fn(() => "replacement");
    const first = rooted(
      brandedLocator({ count: async () => 1 }, firstElement),
      { archive: firstArchive }
    );
    const second = rooted(
      brandedLocator({ count: async () => 1 }, secondElement),
      { archive: secondArchive }
    );
    const replacement = rooted(
      brandedLocator({ count: async () => 1 }, replacementElement),
      { archive: replacementArchive }
    );
    resolvesTo("e2", secondElement);
    resolvesTo("e3", replacementElement);
    let currentItems = [first, second];
    const getItems = vi.fn(async () => currentItems.slice());
    class ItemsPage {
      readonly items = getItems;
    }

    registry.registerCompiledPom(ItemsPage, {
      className: "ItemsPage",
      tools: [],
      members: [
        {
          memberName: "items",
          kind: "component",
          access: "method",
          componentClassName: "Item",
          collection: true,
        },
      ],
      components: [
        {
          className: "Item",
          members: [{ memberName: "root", kind: "locator", access: "field" }],
          tools: [action("Item.archive")],
        },
      ],
    });
    session.register(ItemsPage);

    await vi.runOnlyPendingTimersAsync();
    const tool = registry.listAvailablePomTools()[0];
    if (!tool) throw new Error("Expected a collection tool.");

    await expect(
      tool.execute(
        { id: await idOf(registry, "e2"), args: {} },
        pomRunContext()
      )
    ).resolves.toEqual({
      settled: true,
      result: "second",
    });
    expect(secondArchive).toHaveBeenCalledOnce();
    expect(firstArchive).not.toHaveBeenCalled();

    currentItems = [replacement];
    pageChanges();
    await registry.probeRegisteredPomMembers();
    await expect(
      tool.execute(
        { id: await idOf(registry, "e3"), args: {} },
        pomRunContext()
      )
    ).resolves.toEqual({
      settled: true,
      result: "replacement",
    });
    expect(replacementArchive).toHaveBeenCalledOnce();
    // Each observation read the collection once; the calls read nothing.
    expect(getItems).toHaveBeenCalledTimes(2);
  });

  it("refuses a collection call on an item the last observation did not find, rather than running it", async () => {
    const { registry, session, rooted } = await setup();

    const knownElement = { isConnected: true } as Element;
    const addedElement = { isConnected: true } as Element;
    const addedArchive = vi.fn();
    const items = [
      rooted(brandedLocator({ count: async () => 1 }, knownElement), {}),
    ];
    resolvesTo("e2", addedElement);
    class ItemsPage {
      readonly items = items;
    }
    registry.registerCompiledPom(ItemsPage, {
      className: "ItemsPage",
      tools: [],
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
          members: [{ memberName: "root", kind: "locator", access: "field" }],
          tools: [action("Item.archive")],
        },
      ],
    });
    session.register(ItemsPage);
    await vi.runOnlyPendingTimersAsync();
    const tool = registry.listAvailablePomTools()[0];
    if (!tool) throw new Error("Expected a collection tool.");
    // Held by the Page Object since the last observation.
    items.push(
      rooted(brandedLocator({ count: async () => 1 }, addedElement), {
        archive: addedArchive,
      }) as never
    );
    const addedId = await idAt(registry, "Item", "e2");

    await expect(
      tool.execute({ id: addedId, args: {} }, pomRunContext())
    ).rejects.toThrow(
      `Cannot call Item.archive on Page Object "${addedId}": it is not an Item on the page.`
    );
    expect(addedArchive).not.toHaveBeenCalled();
  });

  it("refuses a call whose root no longer resolves to the one element the observation found, rather than running it", async () => {
    const { registry, session, ayme, rootOf } = await setup();
    const rootElement = { isConnected: true } as Element;
    const save = vi.fn();
    let matches = 1;
    class RootedPage {
      readonly root = brandedLocator(
        { count: async () => matches },
        rootElement
      );
      save() {
        save();
      }
    }
    ayme({ root: rootOf })(RootedPage);
    registry.registerCompiledPom(RootedPage, {
      ...emptyManifest("RootedPage"),
      members: [{ memberName: "root", kind: "locator", access: "field" }],
      tools: [action("save")],
    });
    const page = session.register(RootedPage);
    await vi.runOnlyPendingTimersAsync();
    const tool = registry.listAvailablePomTools()[0];
    if (!tool) throw new Error("Expected the Page Object Tool.");
    resolvesTo("e5", rootElement);
    const id = await idAt(registry, "RootedPage", "e5");
    // A second element now matches the root's locator, after the first.
    matches = 2;
    locatorElements.set(page.root, [
      rootElement,
      { isConnected: true } as Element,
    ]);

    await expect(
      tool.execute({ id, args: {} }, pomRunContext())
    ).rejects.toThrow(
      `Cannot call save on Page Object "${id}": it is not a RootedPage on the page.`
    );
    expect(save).not.toHaveBeenCalled();
  });

  it("lets an instance tool omit args only when its action needs no input", async () => {
    const { registry, session, rooted } = await setup();

    const element = { isConnected: true } as Element;
    const archive = vi.fn(() => "archived");
    const rename = vi.fn();
    const item = rooted(brandedLocator({ count: async () => 1 }, element), {
      archive,
      pin: vi.fn(),
      rename,
    });
    resolvesTo("e2", element);
    class ItemsPage {
      readonly items = [item];
    }

    registry.registerCompiledPom(ItemsPage, {
      className: "ItemsPage",
      tools: [],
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
          members: [{ memberName: "root", kind: "locator", access: "field" }],
          tools: [
            action("Item.archive"),
            {
              ...action("Item.pin"),
              parameters: [
                { name: "top", optional: true, schema: { type: "boolean" } },
              ],
            },
            {
              ...action("Item.rename"),
              parameters: [
                { name: "name", optional: false, schema: { type: "string" } },
              ],
            },
          ],
        },
      ],
    });
    session.register(ItemsPage);

    await vi.runOnlyPendingTimersAsync();
    const tool = (name: string) => {
      const found = registry
        .listAvailablePomTools()
        .find((candidate) => candidate.name === name);
      if (!found) throw new Error(`Expected ${name}.`);
      return found;
    };
    const archiveTool = tool("Item.archive");
    const renameTool = tool("Item.rename");

    expect(archiveTool.inputSchema.required).toEqual(["id"]);
    await expect(
      archiveTool.execute({ id: await idOf(registry, "e2") }, pomRunContext())
    ).resolves.toMatchObject({ result: "archived" });
    expect(archive).toHaveBeenCalledOnce();

    expect(tool("Item.pin").inputSchema.required).toEqual(["id"]);

    expect(renameTool.inputSchema.required).toEqual(["id", "args"]);
    // The runtime checks a Run's input against this schema before execute.
    expect(() =>
      checkedToolInput(renameTool.inputSchema, { id: "po1" })
    ).toThrow("Input property args is required.");
  });

  describe("a rooted tool called by Page Object id", () => {
    /** Two items on the page, named `e1` and `e2`, each with its own archive. */
    async function twoItems() {
      const { registry, session, rooted } = await setup();
      const elements = [
        { isConnected: true } as Element,
        { isConnected: true } as Element,
      ];
      const archives = [vi.fn(() => "first"), vi.fn(() => "second")];
      let present = [1, 1];
      resolvesTo("e1", elements[0]!);
      resolvesTo("e2", elements[1]!);
      class ItemsPage {
        readonly items = elements.map((element, index) =>
          rooted(
            brandedLocator({ count: async () => present[index]! }, element),
            { archive: archives[index]! }
          )
        );
      }
      registry.registerCompiledPom(ItemsPage, {
        className: "ItemsPage",
        tools: [],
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
            members: [{ memberName: "root", kind: "locator", access: "field" }],
            tools: [action("Item.archive")],
          },
        ],
      });
      session.register(ItemsPage);
      await vi.runOnlyPendingTimersAsync();
      const tool = registry.listAvailablePomTools()[0];
      if (!tool) throw new Error("Expected the collection tool.");
      return {
        registry,
        tool,
        archives,
        async remove(index: number) {
          present = present.map((count, at) => (at === index ? 0 : count));
          pageChanges();
          await vi.runOnlyPendingTimersAsync();
        },
      };
    }

    it("runs on the Page Object the id names", async () => {
      const { registry, tool, archives } = await twoItems();
      expect(await registry.pageObjectIdsOf(items("e1", "e2"))).toEqual([
        "po1",
        "po2",
      ]);

      await expect(
        tool.execute({ id: "po2" }, pomRunContext())
      ).resolves.toMatchObject({ result: "second" });
      await expect(
        tool.execute({ id: "po1", args: {} }, pomRunContext())
      ).resolves.toMatchObject({ result: "first" });

      expect(archives[0]).toHaveBeenCalledOnce();
      expect(archives[1]).toHaveBeenCalledOnce();
    });

    it("takes the id and the action's arguments, and no Structural Ref", async () => {
      const { tool } = await twoItems();

      expect(tool.inputSchema).toMatchObject({
        properties: { id: { type: "string" }, args: { type: "object" } },
        required: ["id"],
        additionalProperties: false,
      });
      expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual([
        "id",
        "args",
      ]);
      expect(tool.parameters.map(({ name }) => name)).toEqual(["id", "args"]);
    });

    it("says the id is the one shown with the Page Object, and tells the agent nothing to do", async () => {
      const { tool } = await twoItems();

      expect(tool.inputSchema.properties?.id?.description).toBe(
        "The Page Object's id, written po<n>, as shown with the Page Object."
      );
    });

    it("refuses a Structural Ref of the root as wrong input", async () => {
      const { tool, archives } = await twoItems();

      // The runtime checks a Run's input against the schema before execute.
      expect(() =>
        checkedToolInput(tool.inputSchema, { ref: "e2", args: {} })
      ).toThrow(
        expect.objectContaining({
          name: "ToolInputError",
          message: expect.stringContaining("ref"),
        })
      );
      await expect(
        tool.execute({ ref: "e2", args: {} }, pomRunContext())
      ).rejects.toMatchObject({
        name: "ToolInputError",
        message: "Input property id is required.",
      });
      expect(archives[1]).not.toHaveBeenCalled();
    });

    it.each(["e1", "po0", "PO1", "po1 ", ""])(
      "refuses the malformed id %j as wrong input",
      async (id) => {
        const { registry, tool, archives } = await twoItems();
        await registry.pageObjectIdsOf(items("e1", "e2"));

        const call = tool.execute({ id }, pomRunContext());

        await expect(call).rejects.toMatchObject({
          name: "ToolInputError",
          message: `Input property id is not a Page Object id, written po<n>: ${JSON.stringify(id)}.`,
        });
        expect(archives[0]).not.toHaveBeenCalled();
      }
    );

    it("refuses an input without an id as wrong input", async () => {
      const { registry, tool, archives } = await twoItems();
      await registry.pageObjectIdsOf(items("e1", "e2"));

      await expect(
        tool.execute({ args: {} }, pomRunContext())
      ).rejects.toMatchObject({
        name: "ToolInputError",
        message: "Input property id is required.",
      });
      expect(archives[0]).not.toHaveBeenCalled();
    });

    it("fails with the reason alone once the Page Object is gone", async () => {
      const { registry, tool, archives, remove } = await twoItems();
      await registry.pageObjectIdsOf(items("e1", "e2"));
      await remove(0);
      // The element left the page: nothing names it any more.
      latestStandIn()!.keyedRefs = async (keys) =>
        keys.map((key) => (key === "e1" ? undefined : key));

      const call = tool.execute({ id: "po1" }, pomRunContext());

      await expect(call).rejects.toMatchObject({
        name: "RefResolutionError",
        message:
          'Cannot call Item.archive on Page Object "po1": it is not on the page.',
      });
      expect(archives[0]).not.toHaveBeenCalled();
      // The Page Object that stayed keeps its id.
      await expect(
        tool.execute({ id: "po2" }, pomRunContext())
      ).resolves.toMatchObject({ result: "second" });
    });

    it("fails with the reason alone for an id no Page Object was given", async () => {
      const { tool } = await twoItems();

      await expect(
        tool.execute({ id: "po7" }, pomRunContext())
      ).rejects.toMatchObject({
        name: "RefResolutionError",
        message:
          'Cannot call Item.archive on Page Object "po7": it is not on the page.',
      });
    });
  });
});
