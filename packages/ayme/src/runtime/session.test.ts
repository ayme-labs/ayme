import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Locator, Page, Selectors } from "@playwright/test";

import {
  registerCompiledPom,
  type PageObjectConstructor,
} from "../page-objects/application";
import * as pageState from "../page-state/infrastructure";
import { RuntimeStateError } from "../shared";
import { pageObjectsTool } from "../tools/application";
import { alwaysReaches } from "../../testing/reach.testSupport";
import { pageRegistry } from "../../testing/session.testSupport";
import { createNodeHost } from "./playwrightRuntime";
import {
  measureReachWith,
  observePageObjects,
  pageObjectCallerOf,
  pageObjectToolTakesId,
  replacePageObjects,
  sessionReach,
} from "./session";

// The classes a test says its Run brought onto the page, which this test's
// page cannot be read for: the answer's own rule has its own tests.
const appeared = vi.hoisted(() => ({
  classes: undefined as readonly string[] | undefined,
}));
vi.mock("./pageObjectToolAnswer", async (importOriginal) => {
  const original = (await importOriginal()) as object & {
    answerPageObjectTool: (...args: unknown[]) => Promise<unknown>;
  };
  return {
    ...original,
    answerPageObjectTool: (
      page: unknown,
      act: unknown,
      newClasses?: (classNames: readonly string[]) => void
    ) => {
      if (appeared.classes === undefined)
        return original.answerPageObjectTool(page, act, newClasses);
      newClasses?.(appeared.classes);
      return Promise.resolve({ settled: true });
    },
  };
});

vi.mock("../page-objects/infrastructure/inPageDriver", async () =>
  (await import("../../testing/pageDriver.testSupport")).standInDriverModule()
);

// What a Session of the `ayme` command reaches through a runtime session is
// refused on anything else, naming why.
const notASession = { tools: {} } as Parameters<typeof replacePageObjects>[0];

it.each([
  ["replacePageObjects", () => replacePageObjects(notASession, [], [])],
  ["observePageObjects", () => observePageObjects(notASession)],
  ["pageObjectToolTakesId", () => pageObjectToolTakesId(notASession, "a.b")],
  ["pageObjectCallerOf", () => pageObjectCallerOf(notASession, "app")],
])("%s refuses what is not an ayme runtime session", (_, call) => {
  expect(call).toThrow(
    new RuntimeStateError("This is not an ayme runtime session.")
  );
});

// The session over a stand-in Page, as a Node Host composes it: a page each
// test, which nothing drives, and selectors that register its engine nowhere.
const selectors = { register: async () => {} } as unknown as Selectors;
let page: Page;
const stops: (() => void)[] = [];
class Model {
  constructor(readonly page: Page) {}
}
const manifest = { className: "Model", components: [], members: [], tools: [] };
const listRegisteredPoms = () => pageRegistry(page).listRegisteredPoms();
function session(pageObjects?: readonly PageObjectConstructor[]) {
  return createNodeHost(
    { page, ...(pageObjects ? { pageObjects } : {}) },
    selectors
  );
}
async function start(runtime: ReturnType<typeof session>) {
  const stop = await runtime.start();
  stops.push(stop);
  return stop;
}
beforeEach(() => {
  vi.clearAllMocks();
  page = { url: () => "the Host's page" } as unknown as Page;
  registerCompiledPom(Model, manifest);
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

it("threads ignore to page state capture for the session lifetime", async () => {
  const configureIgnore = vi.spyOn(pageState, "configurePageStateIgnoreOf");
  try {
    // What a Locator can do, as the session tells one: nothing here runs it.
    const locator = Object.fromEntries(
      ["evaluateAll", "count", "nth", "last", "locator"].map((method) => [
        method,
        () => {},
      ])
    ) as unknown as Locator;
    const ignore = vi.fn(() => locator);
    const runtime = createNodeHost({ page, ignore }, selectors);
    expect(configureIgnore).not.toHaveBeenCalled();
    expect(ignore).not.toHaveBeenCalled();
    const stop = await start(runtime);
    expect(ignore).toHaveBeenCalledOnce();
    expect(configureIgnore).toHaveBeenLastCalledWith(expect.anything(), {
      locator,
    });
    stop();
    expect(configureIgnore).toHaveBeenLastCalledWith(
      expect.anything(),
      undefined
    );
  } finally {
    configureIgnore.mockRestore();
  }
});

it("rejects a run before start, after stop and for a tool that does not exist", async () => {
  const runtime = session();
  await expect(runtime.tools.run("Missing.tool", {})).rejects.toThrow(
    'Cannot run the tool "Missing.tool": the ayme runtime session is not started.'
  );
  const stop = await start(runtime);
  await expect(runtime.tools.run("Missing.tool", {})).rejects.toThrow(
    'There is no tool "Missing.tool".'
  );
  stop();
  await expect(runtime.tools.run("Unknown.tool", {})).rejects.toBeInstanceOf(
    RuntimeStateError
  );
});

it("lists the live tools while started, keeping the array until the set changes", async () => {
  const runtime = session();
  const listener = vi.fn();
  runtime.tools.subscribe(listener);
  expect(runtime.tools.list()).toEqual([]);
  const stop = await start(runtime);
  const tools = runtime.tools.list();
  expect(tools.map(({ name }) => name)).toContain("page_objects");
  expect(tools.find(({ name }) => name === "page_objects")?.group).toBe(
    "agent"
  );
  expect(listener).toHaveBeenCalledExactlyOnceWith(tools);
  runtime.pom.register(Model);
  expect(runtime.tools.list()).toBe(tools);
  expect(listener).toHaveBeenCalledOnce();
  stop();
  expect(runtime.tools.list()).toEqual([]);
  expect(listener).toHaveBeenLastCalledWith([]);
  expect(listener).toHaveBeenCalledTimes(2);
});

it("hands an application's Run of a tool the session's page, Page State Session and Reach", async () => {
  const { execute, restore } = recordingTool();
  try {
    const runtime = session();
    await start(runtime);
    const input = {};
    await expect(runtime.tools.run("page_objects", input)).resolves.toBe(
      "recorded"
    );
    expect(execute).toHaveBeenCalledExactlyOnceWith(input, {
      run: expect.any(Function),
      page: expect.any(Object),
      pageObjectTree: expect.any(Function),
      pageStateSession: pageState.pageStateOf(page, undefined as never).session,
      // A session handed no Reach measures Chromium's geometry.
      reach: pageState.geometryReach,
    });
  } finally {
    restore();
  }
});

it("hands its Runs the Reach a test handed the session", async () => {
  const { execute, restore } = recordingTool();
  try {
    const runtime = session();
    const reach = alwaysReaches();
    measureReachWith(runtime, reach);
    expect(sessionReach(runtime)).toBe(reach);
    await start(runtime);
    const input = {};
    await runtime.tools.run("page_objects", input);
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      input,
      expect.objectContaining({ reach })
    );
    expect(sessionReach(session())).toBe(pageState.geometryReach);
  } finally {
    restore();
  }
});

/**
 * The `page_objects` tool, whose `execute` records what its Run hands it and
 * answers `"recorded"`: this test's page cannot be read.
 */
function recordingTool() {
  const execute = vi
    .spyOn(pageObjectsTool, "execute")
    .mockResolvedValue("recorded");
  return { execute, restore: () => execute.mockRestore() };
}

it("registers the pageObjects option for the session's lifetime", async () => {
  const runtime = session([Model]);
  expect(listRegisteredPoms()).toHaveLength(0);
  await start(runtime);
  expect(listRegisteredPoms()[0]?.instance).toBe(runtime.pom.get(Model));
  // A component's registration on top ends without withdrawing the tools.
  runtime.pom.register(Model);
  runtime.pom.unregister(Model);
  expect(listRegisteredPoms()).toHaveLength(1);
});

it("gets without activation and handles registration before owner startup and replay", async () => {
  const runtime = session();
  const instance = runtime.pom.get(Model);
  expect(instance.page.url()).toBe(page.url());
  expect(listRegisteredPoms()).toHaveLength(0);
  expect(runtime.pom.register(Model)).toBe(instance);
  expect(listRegisteredPoms()).toHaveLength(0);
  const stop = await start(runtime);
  expect(listRegisteredPoms()[0]?.instance).toBe(instance);
  stop();
  expect(listRegisteredPoms()).toHaveLength(0);
  await start(runtime);
  expect(listRegisteredPoms()[0]?.instance).toBe(instance);
  runtime.pom.unregister(Model);
  expect(listRegisteredPoms()).toHaveLength(0);
});

it("shares one instance between registrations and withdraws it with the last", async () => {
  const runtime = session();
  await start(runtime);
  const first = runtime.pom.register(Model);
  expect(runtime.pom.register(Model)).toBe(first);
  expect(listRegisteredPoms()).toHaveLength(1);
  runtime.pom.unregister(Model);
  expect(listRegisteredPoms()).toHaveLength(1);
  runtime.pom.unregister(Model);
  expect(listRegisteredPoms()).toHaveLength(0);
  runtime.pom.unregister(Model);
  expect(runtime.pom.register(Model)).toBe(first);
  expect(listRegisteredPoms()).toHaveLength(1);
});

it("registers a refused class once the class it clashed with is unregistered, logging the refusal once", async () => {
  const OtherModel = class Model {
    constructor(readonly page: Page) {}
  };
  registerCompiledPom(OtherModel, manifest);
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const runtime = session();
  await start(runtime);
  runtime.pom.register(Model);
  runtime.pom.register(OtherModel);
  expect(logged).toHaveBeenCalledOnce();
  runtime.pom.unregister(Model);
  expect(
    listRegisteredPoms().map(({ instance }) => instance.constructor)
  ).toEqual([OtherModel]);
  expect(logged).toHaveBeenCalledOnce();
  logged.mockRestore();
});

it("logs a same-named class instead of throwing, at start and at registration", async () => {
  const OtherModel = class Model {
    constructor(readonly page: Page) {}
  };
  registerCompiledPom(OtherModel, manifest);
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const refusal = expect.objectContaining({
    code: "same-named-class",
    message: expect.stringContaining('Cannot register the Page Object "Model"'),
  });
  const runtime = session();
  runtime.pom.register(Model);
  runtime.pom.register(OtherModel);
  const stop = await start(runtime);
  expect(logged).toHaveBeenCalledWith(refusal);
  expect(
    listRegisteredPoms().map(({ instance }) => instance.constructor)
  ).toEqual([Model]);
  stop();
  runtime.pom.unregister(OtherModel);
  logged.mockClear();
  await start(runtime);
  runtime.pom.register(OtherModel);
  expect(logged).toHaveBeenCalledWith(refusal);
  runtime.pom.unregister(Model);
  runtime.pom.register(OtherModel);
  expect(
    listRegisteredPoms().map(({ instance }) => instance.constructor)
  ).toEqual([OtherModel]);
  runtime.pom.unregister(OtherModel);
  expect(listRegisteredPoms()).toHaveLength(1);
  runtime.pom.unregister(OtherModel);
  expect(listRegisteredPoms()).toHaveLength(0);
  logged.mockRestore();
});

it("C3: rejects concurrent owners of a page with the active-owner code and permits a fresh owner after disposal", async () => {
  const first = session();
  const second = session();
  const stop = await start(first);
  await expect(second.start()).rejects.toThrow(
    expect.objectContaining({
      name: "RuntimeStateError",
      message: "The ayme runtime already has an active owner.",
      code: "active-owner",
    })
  );
  stop();
  await start(second);
});

it("probes the Page Objects after an action's Run, and not after a page_objects read", async () => {
  class Saver {
    save() {}
  }
  registerCompiledPom(Saver, {
    className: "Saver",
    components: [],
    members: [],
    tools: [
      {
        methodName: "save",
        toolName: "Saver.save",
        parameters: [],
        returnPoms: ["Saver"],
      },
    ],
  });
  const runtime = session();
  await start(runtime);
  runtime.pom.register(Saver);
  const registry = pageRegistry(page);
  await registry.probeRegisteredPomMembers();
  // This test's page cannot be read, and the session knows the read by the tool itself.
  const read = vi
    .spyOn(pageObjectsTool, "execute")
    .mockResolvedValue("ListPage");
  const probe = vi.spyOn(registry, "probeRegisteredPomMembers");
  try {
    await runtime.tools.run("page_objects", {});
    expect(probe).not.toHaveBeenCalled();
    await runtime.tools.run("Saver.save", {}).catch(() => {});
    expect(probe).toHaveBeenCalledOnce();
  } finally {
    probe.mockRestore();
    read.mockRestore();
    runtime.pom.unregister(Saver);
  }
});

it("answers the Session's Caller with the tools of each class its Run brought onto the page, and records the answer without them", async () => {
  class Dialog {
    fill() {}
    submit() {}
  }
  registerCompiledPom(Dialog, {
    className: "Dialog",
    components: [],
    members: [],
    tools: [
      { methodName: "fill", toolName: "Dialog.fill", parameters: [] },
      { methodName: "submit", toolName: "Dialog.submit", parameters: [] },
    ],
  });
  const runtime = session();
  await start(runtime);
  runtime.pom.register(Dialog);
  const caller = pageObjectCallerOf(runtime, "ayme-command");
  try {
    appeared.classes = ["Dialog"];
    expect(await caller.run("Dialog.fill", {})).toEqual({
      settled: true,
      newTools: ["Dialog.fill", "Dialog.submit"],
    });
    expect(runtime.runs.list().at(-1)?.result).toEqual({ settled: true });

    appeared.classes = ["Elsewhere"];
    expect(await caller.run("Dialog.fill", {})).toEqual({ settled: true });
    await expect(caller.run("page_objects", {})).rejects.toThrow(
      'There is no tool "page_objects".'
    );
  } finally {
    appeared.classes = undefined;
    runtime.pom.unregister(Dialog);
  }
});

const BOOM_THROWN = new Error("boom");

function throwingClass(className: string) {
  const Throwing = class {
    constructor(readonly page: Page) {
      throw BOOM_THROWN;
    }
  };
  Object.defineProperty(Throwing, "name", { value: className });
  registerCompiledPom(Throwing, {
    ...manifest,
    className,
    members: [
      {
        memberName: "part",
        kind: "component",
        access: "getter",
        componentClassName: "Part",
        collection: false,
      },
    ],
    tools: [{ methodName: "go", toolName: `${className}.go`, parameters: [] }],
    // `Product` is no member of any class, only what an action returns.
    components: [
      {
        className: "Part",
        members: [],
        tools: [{ methodName: "stop", toolName: "Part.stop", parameters: [] }],
      },
      {
        className: "Product",
        members: [],
        tools: [
          { methodName: "save", toolName: "Product.save", parameters: [] },
        ],
      },
    ],
  });
  return Throwing;
}

const BOOM = "Bad: its constructor threw boom.";

it("drops only the class of the pageObjects option whose constructor throws, logging its sentence once, and lists it in page_objects until a Swap makes the classes again", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const Bad = throwingClass("Bad");
  const runtime = session([Bad, Model]);

  await start(runtime);
  // This test's page cannot be captured: the registry's read answers a tree
  // of no Page Objects, which is all the block is read against.
  const read = vi
    .spyOn(pageRegistry(page), "readPageObjectTree")
    .mockResolvedValue({ objects: [], tree: {} as never, threw: [] });

  expect(listRegisteredPoms().map(({ id }) => id)).toEqual(["Model"]);
  expect(logged.mock.calls.filter(([text]) => text === BOOM)).toHaveLength(1);
  expect(String(await runtime.tools.run("page_objects", {}))).toContain(
    `Page Object Code threw on this Tab, so ayme leaves out what it reads:\n- ${BOOM}\n`
  );

  // Its tools, which no registry lists, are refused with the same sentence,
  // and a tool no class has is not.
  for (const tool of ["Bad.go", "Part.stop"])
    await expect(runtime.tools.run(tool as never, {})).rejects.toThrow(
      `${tool} is unavailable: ${BOOM}`
    );
  for (const tool of ["Other.go", "Product.save"])
    await expect(runtime.tools.run(tool as never, {})).rejects.toThrow(
      `There is no tool "${tool}".`
    );

  // Asked for again, it throws again, and stays listed.
  expect(() => runtime.pom.get(Bad)).toThrow(BOOM);
  expect(String(await runtime.tools.run("page_objects", {}))).toContain(BOOM);

  replacePageObjects(runtime, [Bad, Model], [Model]);

  expect(String(await runtime.tools.run("page_objects", {}))).not.toContain(
    "threw"
  );
  read.mockRestore();
  logged.mockRestore();
});

function thrownBy(call: () => unknown): unknown {
  try {
    call();
  } catch (error) {
    return error;
  }
  return undefined;
}

it("throws the sentence to an application that asks pom.get or pom.register for a class whose constructor throws, with what the constructor threw as its cause, and keeps no instance of it", () => {
  const Bad = throwingClass("Bad");
  const runtime = session();

  for (const ask of [
    () => runtime.pom.get(Bad),
    () => runtime.pom.register(Bad),
  ]) {
    const error = thrownBy(ask);
    expect(error).toEqual(new Error(BOOM));
    expect((error as Error).cause).toBe(BOOM_THROWN);
  }
  expect(listRegisteredPoms()).toHaveLength(0);
});

it("refuses a whole Swap when a rebuilt class's constructor throws, naming the class and the error, and keeps the classes it has", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const runtime = session([Model]);
  await start(runtime);
  const kept = runtime.pom.get(Model);

  expect(() =>
    replacePageObjects(runtime, [Model], [Model, throwingClass("Bad")])
  ).toThrow(new Error(BOOM));

  expect(listRegisteredPoms().map(({ instance }) => instance)).toEqual([kept]);
  expect(logged).toHaveBeenCalledWith(BOOM);
  logged.mockRestore();
});

it("keeps the instance of a class a Swap rebuilds as it is, and makes the instance of one it does not", async () => {
  const runtime = session([Model]);
  await start(runtime);
  const kept = runtime.pom.get(Model);
  const Added = class {
    constructor(readonly page: Page) {}
  };
  registerCompiledPom(Added, { ...manifest, className: "Added" });

  replacePageObjects(runtime, [Model], [Model, Added]);

  expect(runtime.pom.get(Model)).toBe(kept);
  expect(runtime.pom.get(Added)).toBeInstanceOf(Added);
  expect(listRegisteredPoms().map(({ id }) => id)).toEqual(["Model", "Added"]);
});

it("stops listing a class left out at the start once the application registers it, as its constructor no longer throws", async () => {
  let fail = true;
  const Flaky = class {
    constructor(readonly page: Page) {
      if (fail) throw BOOM_THROWN;
    }
  };
  Object.defineProperty(Flaky, "name", { value: "Bad" });
  registerCompiledPom(Flaky, { ...manifest, className: "Bad" });
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const runtime = session([Flaky]);
  await start(runtime);
  const read = vi
    .spyOn(pageRegistry(page), "readPageObjectTree")
    .mockResolvedValue({ objects: [], tree: {} as never, threw: [] });
  expect(String(await runtime.tools.run("page_objects", {}))).toContain(BOOM);

  fail = false;
  runtime.pom.register(Flaky);

  expect(String(await runtime.tools.run("page_objects", {}))).not.toContain(
    BOOM
  );
  expect(listRegisteredPoms().map(({ id }) => id)).toEqual(["Bad"]);
  read.mockRestore();
  logged.mockRestore();
});
