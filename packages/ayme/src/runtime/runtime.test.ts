import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Locator } from "@playwright/test";
import { ayme } from "../page-objects/domain";
import { createPage, listRegisteredPoms } from "../page-objects/infrastructure";
import { registerCompiledPom } from "../page-objects/application";
import { getPageStateSession } from "../page-state/infrastructure";
import { RuntimeStateError } from "../shared";
import { pageObjectsTool } from "../tools/application";
import { loadInspector } from "./inspector";
import { DEMO_PAUSE_MS, demoModeOptions } from "../runs/infrastructure";
import * as pageState from "../page-state/infrastructure";
import {
  createAyme,
  measureReachWith,
  sessionReach,
  type AymePage,
} from "./runtime";
import { alwaysReaches } from "../../testing/reach.testSupport";
import * as registryModule from "../page-objects/infrastructure";

vi.mock(
  "../page-state/infrastructure/browserInPage",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    ...(
      await import("../../testing/pageOfDocument.testSupport")
    ).standInPageOfDocument(),
  })
);
vi.mock("./inspector", () => ({ loadInspector: vi.fn() }));
vi.mock("../page-objects/infrastructure/inPageDriver", async () =>
  (await import("../../testing/pageDriver.testSupport")).standInDriverModule()
);
vi.mock("../page-objects/infrastructure/browserPage", () => ({
  createPage: vi.fn(() => ({}) as AymePage),
}));
const page = { url: () => "factory page" } as unknown as AymePage;
const sessions: ReturnType<typeof createAyme>[] = [];
const stops: (() => void)[] = [];
class Model {
  constructor(readonly page: AymePage) {}
}
const manifest = { className: "Model", components: [], members: [], tools: [] };
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
function session() {
  const runtime = createAyme({ pageFactory: () => page });
  sessions.push(runtime);
  return runtime;
}
function start(runtime: ReturnType<typeof createAyme>) {
  const stop = runtime.start();
  stops.push(stop);
  return stop;
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("window", {});
  vi.stubGlobal("document", { documentElement: {} });
  vi.stubGlobal(
    "MutationObserver",
    class {
      observe() {}
      disconnect() {}
    }
  );
  registerCompiledPom(Model, manifest);
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  sessions.length = 0;
  pageState.configurePageStateIgnore(undefined);
  vi.unstubAllGlobals();
});

it("mounts the Inspector while a session with inspector is started", async () => {
  const dispose = vi.fn();
  const mountInspector = vi.fn(() => ({ dispose }));
  vi.mocked(loadInspector).mockResolvedValue({ mountInspector });
  start(session())();
  expect(loadInspector).not.toHaveBeenCalled();

  const runtime = createAyme({
    pageFactory: () => page,
    inspector: true,
  });
  sessions.push(runtime);
  const stop = start(runtime);
  await flush();
  expect(mountInspector).toHaveBeenCalledExactlyOnceWith();
  stop();
  expect(dispose).toHaveBeenCalledOnce();

  // Stopped before the Inspector loaded: nothing is mounted.
  start(runtime)();
  await flush();
  expect(mountInspector).toHaveBeenCalledOnce();
});

it("drops an Inspector load failure once the session has stopped", async () => {
  let failLoad!: (error: Error) => void;
  const failing = new Promise<never>((_, reject) => (failLoad = reject));
  vi.mocked(loadInspector).mockReturnValue(failing);
  const unhandled = vi.fn();
  process.on("unhandledRejection", unhandled);
  try {
    const runtime = createAyme({ pageFactory: () => page, inspector: true });
    sessions.push(runtime);
    start(runtime)();
    // As when a test's environment is torn down before the import ends.
    failLoad(new Error("Cannot load the package after teardown."));
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(unhandled).not.toHaveBeenCalled();
  } finally {
    process.off("unhandledRejection", unhandled);
  }
});

it("mounts the Inspector in demo mode when inspector asks for it", async () => {
  const mountInspector = vi.fn(() => ({ dispose: vi.fn() }));
  vi.mocked(loadInspector).mockResolvedValue({ mountInspector });

  const demoWhileStarted: boolean[] = [];
  for (const demo of [true, false]) {
    const runtime = createAyme({
      pageFactory: () => page,
      inspector: { demo },
    });
    sessions.push(runtime);
    const stop = start(runtime);
    await flush();
    // Demo Mode is the runtime's: it paces the session's own Pages while its
    // `inspector` option asks, and the panel is mounted the same way.
    demoWhileStarted.push(demoModeOptions().beforeActionMs === DEMO_PAUSE_MS);
    stop();
    expect(demoModeOptions()).toEqual({});
  }

  expect(demoWhileStarted).toEqual([true, false]);
  expect(mountInspector.mock.calls).toEqual([[], []]);
});

it("threads ignore to page state capture for the session lifetime", () => {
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
    const runtime = createAyme({ pageFactory: () => page, ignore });
    expect(configureIgnore).not.toHaveBeenCalled();
    expect(ignore).not.toHaveBeenCalled();
    const stop = start(runtime);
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

it("creates the default browser page lazily", () => {
  vi.stubGlobal("window", undefined);
  createAyme();
  expect(createPage).not.toHaveBeenCalled();
});

it("builds the default page with createPage() and no options, once", () => {
  const runtime = session();
  const defaultRuntime = createAyme();
  sessions.push(defaultRuntime);
  expect(createPage).not.toHaveBeenCalled();
  start(defaultRuntime);
  expect(createPage).toHaveBeenCalledOnce();
  expect(createPage).toHaveBeenCalledWith();
  expect(runtime.pom.get(Model).page.url()).toBe(page.url());
  expect(createPage).toHaveBeenCalledOnce();
});

it("never calls the page factory on the server", () => {
  vi.stubGlobal("window", undefined);
  const factory = vi.fn(() => page);
  const runtime = createAyme({ pageFactory: factory });
  sessions.push(runtime);
  const instance = runtime.pom.get(Model);
  expect(instance).toBeInstanceOf(Model);
  expect(instance.page).toBeUndefined();
  // One instance per class on the server too, as in the browser.
  expect(runtime.pom.get(Model)).toBe(instance);
  expect(runtime.pom.register(Model)).toBe(instance);
  expect(runtime.tools.list()).toEqual([]);
  expect(factory).not.toHaveBeenCalled();
  expect(createPage).not.toHaveBeenCalled();
});

it("never runs a presence predicate on the server", () => {
  vi.stubGlobal("window", undefined);
  vi.stubGlobal("document", undefined);
  const present = vi.fn(() => true);
  class RoutedModel {
    constructor(readonly page: AymePage) {}
  }
  ayme({ present })(RoutedModel);
  registerCompiledPom(RoutedModel, { ...manifest, className: "RoutedModel" });
  const runtime = createAyme({ pageFactory: () => page });
  sessions.push(runtime);
  runtime.pom.register(RoutedModel);
  start(runtime);
  expect(runtime.tools.list()).toEqual([]);
  expect(present).not.toHaveBeenCalled();
});

it("C9: starts and registers nothing for concurrent render sessions on the server", () => {
  vi.stubGlobal("window", undefined);
  vi.stubGlobal("document", undefined);
  const factory = vi.fn(() => page);
  const first = createAyme({ pageFactory: factory });
  const second = createAyme({ pageFactory: factory });
  sessions.push(first, second);
  const instance = first.pom.register(Model);
  const stopFirst = start(first);
  // A second render session is no owner conflict.
  const stopSecond = start(second);
  expect(first.tools.list()).toEqual([]);
  expect(listRegisteredPoms()).toHaveLength(0);
  first.pom.unregister(Model);
  stopFirst();
  stopSecond();
  expect(instance).toBeInstanceOf(Model);
  expect(factory).not.toHaveBeenCalled();
  expect(createPage).not.toHaveBeenCalled();
});

it("calls the page factory at most once, lazily, on first use", () => {
  const factory = vi.fn(() => page);
  const runtime = createAyme({ pageFactory: factory });
  sessions.push(runtime);
  expect(factory).not.toHaveBeenCalled();
  expect(runtime.pom.get(Model).page.url()).toBe(page.url());
  expect(factory).toHaveBeenCalledOnce();
  const stop = start(runtime);
  stop();
  start(runtime);
  expect(factory).toHaveBeenCalledOnce();
  expect(createPage).not.toHaveBeenCalled();
});

it("rejects a run before start, after stop and for a tool that does not exist", async () => {
  const runtime = session();
  await expect(runtime.tools.run("Missing.tool", {})).rejects.toThrow(
    'Cannot run the tool "Missing.tool": the ayme runtime session is not started.'
  );
  const stop = start(runtime);
  await expect(runtime.tools.run("Missing.tool", {})).rejects.toThrow(
    'There is no tool "Missing.tool".'
  );
  stop();
  await expect(runtime.tools.run("Unknown.tool", {})).rejects.toBeInstanceOf(
    RuntimeStateError
  );
});

it("lists the live tools while started, keeping the array until the set changes", () => {
  const runtime = createAyme({ pageFactory: () => page });
  sessions.push(runtime);
  const listener = vi.fn();
  runtime.tools.subscribe(listener);
  expect(runtime.tools.list()).toEqual([]);
  const stop = start(runtime);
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
    start(runtime);
    const input = {};
    await expect(runtime.tools.run("page_objects", input)).resolves.toBe(
      "recorded"
    );
    expect(execute).toHaveBeenCalledExactlyOnceWith(input, {
      run: expect.any(Function),
      page: expect.any(Object),
      pomDefinitions: expect.any(Function),
      pageObjectTree: expect.any(Function),
      pageStateSession: getPageStateSession(document),
      // A session handed no Reach measures Chromium's geometry.
      reach: pageState.geometryReach,
      outlivesFullLoads: false,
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
    start(runtime);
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

it("registers the pageObjects option for the session's lifetime", () => {
  const runtime = createAyme({ pageFactory: () => page, pageObjects: [Model] });
  sessions.push(runtime);
  expect(listRegisteredPoms()).toHaveLength(0);
  start(runtime);
  expect(listRegisteredPoms()[0]?.instance).toBe(runtime.pom.get(Model));
  // A component's registration on top ends without withdrawing the tools.
  runtime.pom.register(Model);
  runtime.pom.unregister(Model);
  expect(listRegisteredPoms()).toHaveLength(1);
});

it("gets without activation and handles registration before owner startup and replay", () => {
  const runtime = session();
  const instance = runtime.pom.get(Model);
  expect(instance.page.url()).toBe(page.url());
  expect(listRegisteredPoms()).toHaveLength(0);
  expect(runtime.pom.register(Model)).toBe(instance);
  expect(listRegisteredPoms()).toHaveLength(0);
  const stop = start(runtime);
  expect(listRegisteredPoms()[0]?.instance).toBe(instance);
  stop();
  expect(listRegisteredPoms()).toHaveLength(0);
  start(runtime);
  expect(listRegisteredPoms()[0]?.instance).toBe(instance);
  runtime.pom.unregister(Model);
  expect(listRegisteredPoms()).toHaveLength(0);
});

it("shares one instance between registrations and withdraws it with the last", () => {
  const runtime = session();
  start(runtime);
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

it("registers a refused class once the class it clashed with is unregistered, logging the refusal once", () => {
  const OtherModel = class Model {
    constructor(readonly page: AymePage) {}
  };
  registerCompiledPom(OtherModel, manifest);
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const runtime = session();
  start(runtime);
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

it("logs a same-named class instead of throwing, at start and at registration", () => {
  const OtherModel = class Model {
    constructor(readonly page: AymePage) {}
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
  const stop = start(runtime);
  expect(logged).toHaveBeenCalledWith(refusal);
  expect(
    listRegisteredPoms().map(({ instance }) => instance.constructor)
  ).toEqual([Model]);
  stop();
  runtime.pom.unregister(OtherModel);
  logged.mockClear();
  start(runtime);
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

it("C3: rejects concurrent owners with the active-owner code and permits a fresh owner after disposal", () => {
  const first = session();
  const second = session();
  const stop = start(first);
  expect(() => second.start()).toThrow(
    expect.objectContaining({
      name: "RuntimeStateError",
      message: "The ayme runtime already has an active owner.",
      code: "active-owner",
    })
  );
  stop();
  start(second);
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
  start(runtime);
  runtime.pom.register(Saver);
  await registryModule.probeRegisteredPomMembers();
  // This test's page cannot be read, and the session knows the read by the tool itself.
  const read = vi
    .spyOn(pageObjectsTool, "execute")
    .mockResolvedValue("ListPage");
  const probe = vi.spyOn(registryModule, "probeRegisteredPomMembers");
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
