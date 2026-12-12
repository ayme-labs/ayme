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
import { loadWebMcpPublication } from "./webMcp";
import { replacePageObjects } from "./session";

vi.mock(
  "../page-state/infrastructure/browserInPage",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    ...(
      await import("../../testing/pageOfDocument.testSupport")
    ).standInPageOfDocument(),
  })
);
vi.mock("./webMcp", () => ({ loadWebMcpPublication: vi.fn() }));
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
type StartWebMcpPublication = Awaited<
  ReturnType<typeof loadWebMcpPublication>
>["startWebMcpPublication"];
const retry = vi.fn<() => Promise<void>>();
const startWebMcpPublication = vi.fn<StartWebMcpPublication>(() => ({
  retry,
}));
/** The tool source and options the session last started publication with. */
function published() {
  const [tools, options] = startWebMcpPublication.mock.lastCall!;
  return { tools, options };
}
/**
 * Waits until the session has started publication `times` times in all: it
 * starts once the package has loaded and the Page Objects have been probed.
 */
const publicationStarts = (times = 1) =>
  vi.waitFor(() => expect(startWebMcpPublication).toHaveBeenCalledTimes(times));
class Model {
  constructor(readonly page: AymePage) {}
}
const manifest = { className: "Model", components: [], members: [], tools: [] };
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
function session(enabled = true) {
  const runtime = createAyme({
    pageFactory: () => page,
    webMCP: { enabled },
  });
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
  retry.mockResolvedValue(undefined);
  vi.mocked(loadWebMcpPublication).mockResolvedValue({
    startWebMcpPublication,
  });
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
  start(session(false))();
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

it.each([
  ["Inspector", { inspector: true }],
  ["WebMCP publication", { webMCP: { enabled: true } }],
] as const)(
  "drops a %s load failure once the session has stopped",
  async (_, option) => {
    let failLoad!: (error: Error) => void;
    const failing = new Promise<never>((_, reject) => (failLoad = reject));
    vi.mocked(loadInspector).mockReturnValue(failing);
    vi.mocked(loadWebMcpPublication).mockReturnValue(failing);
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const runtime = createAyme({ pageFactory: () => page, ...option });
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
  }
);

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
  const runtime = createAyme();
  expect(runtime.webMCP.publicationStatus).toEqual({
    state: "disabled",
    message: "WebMCP publication is disabled.",
  });
  expect(createPage).not.toHaveBeenCalled();
});

it("builds the default page with createPage() and no options, once", () => {
  const runtime = session(false);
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
  const first = createAyme({ pageFactory: factory, webMCP: { enabled: true } });
  const second = createAyme({ pageFactory: factory });
  sessions.push(first, second);
  const instance = first.pom.register(Model);
  const stopFirst = start(first);
  // A second render session is no owner conflict.
  const stopSecond = start(second);
  expect(first.webMCP.publicationStatus.state).toBe("waiting");
  expect(second.webMCP.publicationStatus.state).toBe("disabled");
  expect(first.tools.list()).toEqual([]);
  expect(listRegisteredPoms()).toHaveLength(0);
  first.pom.unregister(Model);
  stopFirst();
  stopSecond();
  expect(first.webMCP.publicationStatus.state).toBe("waiting");
  expect(instance).toBeInstanceOf(Model);
  expect(factory).not.toHaveBeenCalled();
  expect(createPage).not.toHaveBeenCalled();
  expect(loadWebMcpPublication).not.toHaveBeenCalled();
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
  const runtime = session(false);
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

it("exposes publication status and retry only under its webMCP member", () => {
  const runtime = session(false);
  expect(runtime.webMCP.publicationStatus.state).toBe("disabled");
  expect(typeof runtime.webMCP.retryPublication).toBe("function");
  for (const member of [
    "publicationStatus",
    "retryPublication",
    "getSnapshot",
    "subscribe",
    "construct",
    "register",
    "page",
  ])
    expect(runtime).not.toHaveProperty(member);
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

it("runs a tool as the application while publication is unavailable", async () => {
  const { execute, restore } = recordingTool();
  try {
    const runtime = session();
    start(runtime);
    await publicationStarts();
    published().options.onStatus({
      state: "unavailable",
      message: "The WebMCP driver is unavailable.",
    });
    expect(runtime.webMCP.publicationStatus.state).toBe("unavailable");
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
    const runtime = session(false);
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
    expect(sessionReach(session(false))).toBe(pageState.geometryReach);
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
  const runtime = session(false);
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
  expect(loadWebMcpPublication).not.toHaveBeenCalled();
});

it("shares one instance between registrations and withdraws it with the last", () => {
  const runtime = session(false);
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
  const runtime = session(false);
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
  const runtime = session(false);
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
  const first = session(false);
  const second = session(false);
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

it("publishes while a session with webMCP.enabled is started, under its toolNamePrefix", async () => {
  start(session(false))();
  await flush();
  expect(loadWebMcpPublication).not.toHaveBeenCalled();

  const runtime = createAyme({
    pageFactory: () => page,
    webMCP: { enabled: true, toolNamePrefix: "ayme_" },
  });
  sessions.push(runtime);
  const stop = start(runtime);
  expect(runtime.webMCP.publicationStatus).toEqual({
    state: "waiting",
    message: "Waiting for the WebMCP driver.",
  });
  await publicationStarts();
  const { options } = published();
  expect(options).toEqual({
    toolNamePrefix: "ayme_",
    signal: expect.any(AbortSignal),
    onStatus: expect.any(Function),
  });
  expect(options.signal.aborted).toBe(false);

  stop();
  expect(options.signal.aborted).toBe(true);
  expect(runtime.webMCP.publicationStatus).toEqual({
    state: "disposed",
    message: "The ayme runtime was disposed.",
  });
});

it("probes the Page Objects before it publishes", async () => {
  let finishProbe!: () => void;
  const probe = vi
    .spyOn(registryModule, "probeRegisteredPomMembers")
    .mockReturnValueOnce(new Promise((resolve) => (finishProbe = resolve)));
  try {
    start(session());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(probe).toHaveBeenCalledOnce();
    expect(loadWebMcpPublication).toHaveBeenCalledOnce();
    expect(startWebMcpPublication).not.toHaveBeenCalled();

    finishProbe();

    await publicationStarts();
  } finally {
    probe.mockRestore();
  }
});

it("shows a failed probe as failed publication", async () => {
  const probe = vi
    .spyOn(registryModule, "probeRegisteredPomMembers")
    .mockRejectedValueOnce(new Error("The probe failed."));
  try {
    const runtime = session();
    start(runtime);
    await vi.waitFor(() =>
      expect(runtime.webMCP.publicationStatus).toEqual({
        state: "failed",
        message: "WebMCP publication failed: The probe failed.",
      })
    );
    expect(startWebMcpPublication).not.toHaveBeenCalled();
  } finally {
    probe.mockRestore();
  }
});

it("loads nothing while webMCP.enabled is unset", async () => {
  const runtime = createAyme({
    pageFactory: () => page,
    webMCP: { toolNamePrefix: "ayme_" },
  });
  sessions.push(runtime);
  start(runtime);
  await runtime.webMCP.retryPublication();
  await flush();

  expect(loadWebMcpPublication).not.toHaveBeenCalled();
  expect(runtime.webMCP.publicationStatus).toEqual({
    state: "disabled",
    message: "WebMCP publication is disabled.",
  });
});

it("hands publication the session's tools, and runs an agent's call as a webmcp Run", async () => {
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
  await publicationStarts();
  const { tools } = published();
  const names = () => tools.list().map(({ name }) => name);
  expect(names()).toEqual(runtime.tools.list().map(({ name }) => name));
  expect(names()).toContain("page_objects");

  const listener = vi.fn();
  const unsubscribe = tools.subscribe(listener);
  runtime.pom.register(Saver);
  // Its tools are listed once the first observation has run.
  expect(names()).not.toContain("Saver.save");
  await registryModule.probeRegisteredPomMembers();
  expect(listener).toHaveBeenCalledOnce();
  // WebMCP refuses a tool without a description, so a bare action has one.
  expect(tools.list().find(({ name }) => name === "Saver.save")).toMatchObject({
    description: "Run save.",
  });
  unsubscribe();
  runtime.pom.unregister(Saver);
  expect(listener).toHaveBeenCalledOnce();

  const run = vi.spyOn(runtime.tools, "run").mockResolvedValue("ran" as never);
  await expect(tools.run("page_objects", {})).resolves.toBe("ran");
  expect(run).toHaveBeenCalledExactlyOnceWith(
    "page_objects",
    {},
    { by: "webmcp" }
  );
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
  const runtime = session(false);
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

it("shows each status publication reports, frozen, and tells subscribers", async () => {
  const runtime = session();
  const listener = vi.fn();
  const unsubscribe = runtime.webMCP.subscribe(listener);
  start(runtime);
  await publicationStarts();
  expect(listener).toHaveBeenLastCalledWith({
    state: "waiting",
    message: "Waiting for the WebMCP driver.",
  });

  published().options.onStatus({
    state: "active",
    message: "Registered 17 WebMCP tools and watching for changes.",
  });

  expect(runtime.webMCP.publicationStatus).toEqual({
    state: "active",
    message: "Registered 17 WebMCP tools and watching for changes.",
  });
  expect(Object.isFrozen(runtime.webMCP.publicationStatus)).toBe(true);
  expect(listener).toHaveBeenLastCalledWith(runtime.webMCP.publicationStatus);
  unsubscribe();
});

it("shares the retries made while the package loads, resolving once the publication's attempt ends", async () => {
  let finishAttempt!: () => void;
  retry.mockReturnValueOnce(
    new Promise<void>((resolve) => (finishAttempt = resolve))
  );
  const runtime = session();
  start(runtime);
  let retried = false;

  const pending = runtime.webMCP.retryPublication();
  expect(runtime.webMCP.retryPublication()).toBe(pending);
  const retrying = pending.then(() => {
    retried = true;
  });
  await vi.waitFor(() => expect(retry).toHaveBeenCalledOnce());
  expect(retried).toBe(false);
  finishAttempt();
  await retrying;

  expect(loadWebMcpPublication).toHaveBeenCalledOnce();
  expect(startWebMcpPublication).toHaveBeenCalledOnce();
});

it("shows a load failure as failed publication, and loads again on a retry", async () => {
  vi.mocked(loadWebMcpPublication).mockRejectedValueOnce(
    new Error(
      "The webMCP option could not load @ayme-dev/webmcp. Cause: Cannot find package."
    )
  );
  const runtime = session();
  start(runtime);
  await flush();
  expect(runtime.webMCP.publicationStatus).toEqual({
    state: "failed",
    message:
      "WebMCP publication failed: The webMCP option could not load @ayme-dev/webmcp. Cause: Cannot find package.",
  });
  expect(startWebMcpPublication).not.toHaveBeenCalled();

  const retrying = runtime.webMCP.retryPublication();
  expect(runtime.webMCP.publicationStatus.state).toBe("waiting");
  await retrying;

  expect(loadWebMcpPublication).toHaveBeenCalledTimes(2);
  expect(startWebMcpPublication).toHaveBeenCalledOnce();
  expect(published().options.signal.aborted).toBe(false);
  expect(retry).toHaveBeenCalledOnce();
});

it("shows a publication that throws as it starts as failed, and starts it again on a retry", async () => {
  startWebMcpPublication.mockImplementationOnce(() => {
    throw new Error("A status listener threw.");
  });
  const runtime = session();
  start(runtime);
  await publicationStarts();
  await flush();
  expect(runtime.webMCP.publicationStatus).toEqual({
    state: "failed",
    message: "WebMCP publication failed: A status listener threw.",
  });

  await runtime.webMCP.retryPublication();

  expect(startWebMcpPublication).toHaveBeenCalledTimes(2);
  expect(retry).toHaveBeenCalledOnce();
});

it("ignores a load that ends after its session stopped, leaving a later start's publication alone", async () => {
  let finishLoad!: (loaded: {
    startWebMcpPublication: StartWebMcpPublication;
  }) => void;
  let failLoad!: (error: Error) => void;
  vi.mocked(loadWebMcpPublication)
    .mockReturnValueOnce(new Promise((resolve) => (finishLoad = resolve)))
    .mockReturnValueOnce(new Promise((_, reject) => (failLoad = reject)));
  const runtime = session();
  // Two starts stop before their loads end; the third publishes.
  start(runtime)();
  start(runtime)();
  start(runtime);
  await publicationStarts();
  published().options.onStatus({ state: "active", message: "Published." });

  finishLoad({ startWebMcpPublication });
  failLoad(new Error("Cannot load the package after teardown."));
  // What the late loads set off runs in promise callbacks, before a timer.
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(startWebMcpPublication).toHaveBeenCalledOnce();
  expect(runtime.webMCP.publicationStatus).toEqual({
    state: "active",
    message: "Published.",
  });
});

const BOOM_THROWN = new Error("boom");

function throwingClass(className: string) {
  const Throwing = class {
    constructor(readonly page: AymePage) {
      throw BOOM_THROWN;
    }
  };
  Object.defineProperty(Throwing, "name", { value: className });
  registerCompiledPom(Throwing, { ...manifest, className });
  return Throwing;
}

const BOOM = "Bad: its constructor threw boom.";

it("drops only the class of the pageObjects option whose constructor throws, logging its sentence once, and lists it in page_objects until a Swap makes the classes again", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const Bad = throwingClass("Bad");
  const runtime = createAyme({
    pageFactory: () => page,
    pageObjects: [Bad, Model],
  });
  sessions.push(runtime);

  start(runtime);
  // This test's page cannot be captured: the registry's read answers a tree
  // of no Page Objects, which is all the block is read against.
  const read = vi
    .spyOn(registryModule.browserRegistry(), "readPageObjectTree")
    .mockResolvedValue({ objects: [], tree: {} as never, threw: [] });

  expect(listRegisteredPoms().map(({ id }) => id)).toEqual(["Model"]);
  expect(logged.mock.calls.filter(([text]) => text === BOOM)).toHaveLength(1);
  expect(String(await runtime.tools.run("page_objects", {}))).toContain(
    `Page Object Code threw on this Tab, so ayme leaves out what it reads:\n- ${BOOM}\n`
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
  const runtime = session(false);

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

it("refuses a whole Swap when a rebuilt class's constructor throws, naming the class and the error, and keeps the classes it has", () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const runtime = createAyme({ pageFactory: () => page, pageObjects: [Model] });
  sessions.push(runtime);
  start(runtime);
  const kept = runtime.pom.get(Model);

  expect(() =>
    replacePageObjects(runtime, [Model], [Model, throwingClass("Bad")])
  ).toThrow(new Error(BOOM));

  expect(listRegisteredPoms().map(({ instance }) => instance)).toEqual([kept]);
  expect(logged).toHaveBeenCalledWith(BOOM);
  logged.mockRestore();
});

it("keeps the instance of a class a Swap rebuilds as it is, and makes the instance of one it does not", () => {
  const runtime = createAyme({ pageFactory: () => page, pageObjects: [Model] });
  sessions.push(runtime);
  start(runtime);
  const kept = runtime.pom.get(Model);
  const Added = class {
    constructor(readonly page: AymePage) {}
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
    constructor(readonly page: AymePage) {
      if (fail) throw BOOM_THROWN;
    }
  };
  Object.defineProperty(Flaky, "name", { value: "Bad" });
  registerCompiledPom(Flaky, { ...manifest, className: "Bad" });
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const runtime = createAyme({ pageFactory: () => page, pageObjects: [Flaky] });
  sessions.push(runtime);
  start(runtime);
  const read = vi
    .spyOn(registryModule.browserRegistry(), "readPageObjectTree")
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
