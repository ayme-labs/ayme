import type { Page } from "@playwright/test";
import type {
  CallerAwarePomTool,
  PomRegistry,
} from "../page-objects/application";
import {
  constructPageObject,
  compiledManifestOf,
  lastReadPhases,
  reachableClasses,
  type Constructed,
  type PageObjectConstructor,
} from "../page-objects/application";
import {
  type PageObjectCodeFailure,
  failuresIn,
  pageObjectCodeBlock,
  pageObjectCodeSentence,
  pageObjectTargets,
  renderPageObjectTree,
  renderPageObjectTreeChanges,
  type PageObjectTargets,
  type PageObjectTreeRead,
} from "../page-objects/domain";
import { pageObjectsTool } from "../tools/application";
import { assertAvailable, unavailableError } from "../page-state/domain";
import {
  configurePageStateIgnoreOf,
  geometryReach,
  elementKeyOfLocator,
  type PageStateStore,
} from "../page-state/infrastructure";
import { type Reach } from "../page-state/application";
import { listTools, resolveTools, type ToolInfo } from "./toolResolution";
import {
  callerOf,
  createRunQueue,
  executeTopLevelRun,
  markRefused,
  runLogOf,
  type ActionCalls,
  type AymeRuns,
  type RunContext,
  type StartChildRun,
  type ToolRunOptions,
} from "../runs/application";
import { instrumentedPage } from "../runs/infrastructure";
import { InPageVersionError } from "../in-page";
import {
  answerPageObjectTool,
  type PageObjectToolAnswer,
} from "./pageObjectToolAnswer";
import type { ActionResult } from "../page-state/domain";
import {
  checkedToolInput,
  RuntimeStateError,
  type Caller,
  type ElementFilter,
  type SessionFilter,
} from "../shared";

export type AymePage = ConstructorParameters<PageObjectConstructor>[0];

export type { ToolInfo } from "./toolResolution";

/** Every registered tool, by its name. */
export type AymeTools = {
  /**
   * Every tool, `page_objects` first, each with whether it is available
   * now. A Page Object Tool stays listed while its Page Object is
   * unavailable; a surface that offers only what can run filters on
   * `available`. The same array comes back until the list changes; empty
   * while the session is not started.
   */
  list(): readonly ToolInfo[];
  /**
   * Calls `listener` with the new list after it changes, including when a
   * tool's availability changes.
   */
  subscribe(listener: (tools: readonly ToolInfo[]) => void): () => void;
  /**
   * Starts a Run of an available tool for the Caller `by` names, `"app"`
   * by default. A Session starts a Page Object Tool's Run in the same
   * queue without coming through here, so the trees it reads around the
   * action share its turn. Runs take turns, one at a time
   * per page: an action's turn ends once the page has settled, a read's
   * without a settle wait. Throws ayme's errors, and `RuntimeStateError`
   * for an empty `by`, while the session is not started, when no tool has
   * the name, or when the tool is not available. `page_objects` resolves
   * with its text, a Page Object Tool, whose name is `Class.member`, with
   * its answer.
   */
  run(
    name: "page_objects",
    input: object,
    options?: ToolRunOptions
  ): Promise<string>;
  run(
    name: `${string}.${string}`,
    input: object,
    options?: ToolRunOptions
  ): Promise<PageObjectToolAnswer>;
  run(
    name: string,
    input: object,
    options?: ToolRunOptions
  ): Promise<string | PageObjectToolAnswer>;
};

/** The session's Page Objects: one instance per class. */
export type AymePom = {
  /** The session's instance of `model`, created on first use. */
  get<T extends object>(model: PageObjectConstructor<T>): T;
  /**
   * Counts a registration of `model` and returns its instance. Its tools are
   * listed while the session is started and the count is above zero. A
   * Page Object that reaches a different class with the same name as one
   * a registered Page Object reaches lists no tools, and the refusal is
   * logged to the console instead of thrown. It is registered once the
   * Page Object it clashes with is unregistered.
   */
  register<T extends object>(model: PageObjectConstructor<T>): T;
  /** Removes one registration of `model`. */
  unregister(model: PageObjectConstructor): void;
};

/** A runtime session over a page. */
export type Ayme = {
  readonly tools: AymeTools;
  /**
   * The page's Run log: the newest 200 top-level Runs started through
   * `tools.run`, by any Caller, each with the child Runs a tool started through the `run` in its
   * context, oldest first.
   */
  readonly runs: AymeRuns;
  readonly pom: AymePom;
  /**
   * Makes the session the owner of its page and turns on what its options
   * ask for; returns the function that stops it. One session owns a page at
   * a time: a second start while one is started throws `RuntimeStateError`
   * with `code: "active-owner"`.
   */
  start(): () => void;
};

/** What a session is created with: the options a Session's project gives its Page Objects in. */
export type AymeOptions = {
  /**
   * The elements an agent does not see, and everything under them: a CSS
   * selector, or a function `start()` calls once with the session's Page,
   * returning the Locator of them, which each capture resolves again. A
   * function that throws or returns no Locator makes `start()` throw a
   * `ToolInputError`.
   */
  ignore?: ElementFilter;
  /**
   * Page Objects registered for the session's lifetime, as one
   * `pom.register` each when the session is created.
   */
  pageObjects?: readonly PageObjectConstructor[];
};

type Registration = {
  count: number;
  active?: { dispose(): void };
};

/** How a top-level Run of a Page Object Tool looks its tool up. */
type TopLevelRunOptions = {
  /** Look the tool up after the Run's first read of the page, as an agent
   * channel's call does, rather than by the last observation. */
  readsFirst?: boolean;
};

const noSuchTool = (name: string) =>
  new RuntimeStateError(`There is no tool "${name}".`);

// Keyed by the session's `tools`, which a Node host's session object
// shares with the core one it spreads.
const handedReaches = new WeakMap<object, Reach>();

/**
 * Package-internal, for unit tests, which have no layout to measure: the
 * session `ayme` measures reach with `reach` from its next start, instead
 * of Chromium's geometry.
 */
export function measureReachWith(
  ayme: Pick<Ayme, "tools">,
  reach: Reach
): void {
  handedReaches.set(ayme.tools, reach);
}

/**
 * Package-internal: the Reach the session `ayme` measures with, the one
 * place that picks it: the one a unit test handed it, else Chromium's
 * geometry, as for every session without one.
 */
export function sessionReach(ayme?: Pick<Ayme, "tools">): Reach {
  return (ayme && handedReaches.get(ayme.tools)) ?? geometryReach;
}

/**
 * A session's Page Object Tools as one Caller that offers no other tools
 * reaches them, such as a Session of the `ayme` command.
 */
export type PageObjectCaller = {
  /**
   * Runs the Page Object Tool `name`, answered as every Caller is answered.
   * Any other tool is refused as one there is not.
   */
  run(name: string, input: unknown): Promise<unknown>;
  /**
   * Reads what a listing shows in one turn on the page's queue, so it waits
   * for the Run under way and no Run starts before it is complete: the Page
   * Object Tree as text, read as a Run of the Caller, every tool then, and
   * the page's URL and title.
   */
  listing(): Promise<{
    readonly pageObjectTree: string;
    /**
     * The block that lists the Page Object Code that threw in the read the
     * Tree was built from; undefined while none did.
     */
    readonly pageObjectCodeThrew: string | undefined;
    /** The failures that block lists, one for each. */
    readonly pageObjectCodeFailures: readonly PageObjectCodeFailure[];
    readonly tools: readonly ToolInfo[];
    readonly url: string;
    readonly title: string;
  }>;
};

// Keyed by the session's `tools`, which a Node host's session object
// shares with the core one it spreads.
const pageObjectCallers = new WeakMap<
  object,
  (by: Caller) => PageObjectCaller
>();

// What a Session of the `ayme` command does with a Node Host's Page
// Objects, keyed by the session's `tools`, as `pageObjectCallers` is.
const hostedPageObjects = new WeakMap<
  object,
  {
    replace(
      running: readonly PageObjectConstructor[],
      rebuilt: readonly PageObjectConstructor[]
    ): void;
    takesId(tool: string): boolean;
    observe(): Promise<void>;
    reads: PageObjectReads;
  }
>();

const hostedPageObjectsOf = (ayme: Pick<Ayme, "tools">) => {
  const hosted = hostedPageObjects.get(ayme.tools);
  if (!hosted)
    throw new RuntimeStateError("This is not an ayme runtime session.");
  return hosted;
};

/**
 * Replaces the Page Object classes `running`, which the session registered,
 * with `rebuilt`, as one change, the way a Session swaps a rebuild in on a
 * Node Host: every rebuilt class is made first, so one whose constructor
 * throws changes nothing and the error is thrown; the registry's
 * subscribers then hear of the whole change once. The replaced classes'
 * instances are let go.
 */
export function replacePageObjects(
  ayme: Pick<Ayme, "tools">,
  running: readonly PageObjectConstructor[],
  rebuilt: readonly PageObjectConstructor[]
): void {
  hostedPageObjectsOf(ayme).replace(running, rebuilt);
}

/**
 * SPIKE (recorder Page Objects): the Page Object Tree as a Recorder reads it
 * beside a recording, outside any Run's turn, so a read never waits for a
 * Run and no Run waits for a read.
 */
export type PageObjectReads = {
  /** Reads the tree now. `id` names the read in `changes`; `tree` is the
   * text `page_objects` answers; `actions` lists each class's Page Object
   * Tools on the page, by class name. */
  read(): Promise<{
    readonly id: string;
    readonly tree: string;
    readonly actions: Readonly<Record<string, readonly string[]>>;
    /** Who holds each element of the page: a Page Object member, a Page
     * Object Root, or nobody. A Recorder finds a step's target in it. */
    readonly targets: PageObjectTargets;
    /** How long each part of the read took: the spike's measurements. */
    readonly phases?: Readonly<Record<string, number>>;
  }>;
  /** How the tree changed from the read `before` to the read `after`, in
   * the notation of a Page Object Tool's `changes`: "" when nothing
   * changed, null when either read is no longer kept. */
  changes(before: string, after: string): string | null;
};

// The reads a host keeps to compare: a typed text is compared with the read
// before its first key, so a few steps back are needed, and each holds a
// capture of the whole page, so not many are kept.
const KEPT_READS = 12;

// The most Page Objects a read for a Recorder may find. A read asks the page
// about each one (0.2 s for 45 and 2.3 s for 125 on the spike's fixture), and a read that
// began cannot be stopped: past this, it would still be loading the page
// when the person makes their next steps.
// This file loads in a page too, where there is no `process`: the
// Inspector's component tests failed to load on it.
const RECORDER_READ_LIMIT = Number(
  globalThis.process?.env["AYME_SPIKE_PAGE_OBJECT_LIMIT"] ?? 80
);

/** The session's reads of its Page Object Tree for a Recorder. */
export function pageObjectReadsOf(ayme: Pick<Ayme, "tools">): PageObjectReads {
  return hostedPageObjectsOf(ayme).reads;
}

/** Resolves once the session's registered Page Objects were read on the
 * page as it is now: a probe that began after this call. */
export function observePageObjects(ayme: Pick<Ayme, "tools">): Promise<void> {
  return hostedPageObjectsOf(ayme).observe();
}

/** Whether the session's Page Object Tool `tool` takes a Page Object Id,
 * as the classes registered now declare: its class declares a root. */
export function pageObjectToolTakesId(
  ayme: Pick<Ayme, "tools">,
  tool: string
): boolean {
  return hostedPageObjectsOf(ayme).takesId(tool);
}

/** The session's Page Object Tools as `by` reaches them, its Runs started as `by`. */
export function pageObjectCallerOf(
  ayme: Pick<Ayme, "tools">,
  by: string
): PageObjectCaller {
  const caller = pageObjectCallers.get(ayme.tools);
  if (!caller)
    throw new RuntimeStateError("This is not an ayme runtime session.");
  return caller(by as Caller);
}

const NO_TOOLS: readonly ToolInfo[] = Object.freeze([]);

/**
 * Where a runtime session runs (ADR-0049): the Playwright Page a Node host
 * was handed. The target is how the session reaches its Page, and everything
 * a session keeps is keyed by that Page.
 */
export type SessionTarget = {
  /**
   * The Page the session's stores are keyed by, which the Page Objects are
   * built on and the Runs act on, before the Runs' instrumentation.
   */
  readonly page: Page;
  /** The Page State Session and captures of the key's page. */
  pageState(): PageStateStore;
  /** The Page Object registry of the key's page. */
  registry(): PomRegistry;
  /** The project folder of a Session, the only Host that maps a failure's
   * stack to the source, so the one that gives it a location. */
  readonly projectDir?: string;
  /**
   * The options' `ignore`, registered: a selector checked where the module
   * matches it, a function called with the session's Page. Throws
   * `ToolInputError` for a selector that does not parse, and for a function
   * that throws or returns no Locator.
   */
  prepare(): PreparedOptions;
  /** What the Host decides about a Page Object Action's own Playwright
   * calls, when it decides: a Node host's Session does. */
  readonly actionCalls?: ActionCalls;
};

/** What a session configures on start: its registered filter. */
export type PreparedOptions = {
  ignore: SessionFilter | undefined;
};

/** The runtime session over `target`, a Node host's over a Playwright Page. */
export function createAymeOn(
  target: SessionTarget,
  options: AymeOptions = {}
): Ayme {
  const runLog = () => runLogOf(target.page);
  let resolvedPage: AymePage | undefined;
  const getPage = () =>
    (resolvedPage ??= instrumentedPage(
      target.page,
      runLog().interact,
      target.actionCalls,
      (locator) => elementKeyOfLocator(target.page, locator)
    ));
  const instances = new Map<PageObjectConstructor, object>();
  // The classes of `options.pageObjects` whose constructor threw as the
  // session was made, left out of it: every read of the page lists them,
  // until the class is made after all or a Swap makes the classes again.
  const droppedClasses = new Map<
    PageObjectConstructor,
    PageObjectCodeFailure
  >();
  const registrations = new Map<PageObjectConstructor, Registration>();
  let tools = NO_TOOLS;
  let toolsKey = "[]";
  const toolListeners = new Set<(tools: readonly ToolInfo[]) => void>();
  let unsubscribeFromPoms: (() => void) | undefined;
  // Releases the registry this session owns while it is started.
  let owner: (() => void) | undefined;
  // The Reach the started session measures with, picked on start.
  let reach: Reach = geometryReach;
  // One top-level Run at a time on this page, whoever its Caller.
  const takeTurn = createRunQueue();

  const refreshTools = () => {
    const next = owner ? listTools(target.registry()) : NO_TOOLS;
    const key = JSON.stringify(next);
    if (key === toolsKey) return;
    tools = next;
    toolsKey = key;
    for (const listener of toolListeners) listener(tools);
  };
  // The parts of the last page_objects answer: a listing hands a Session the
  // tree and the block of Page Object Code that threw apart, read together.
  let lastPageObjectsAnswer:
    | {
        readonly tree: string;
        readonly threw: string | undefined;
        readonly failures: readonly PageObjectCodeFailure[];
      }
    | undefined;
  /**
   * The Page Object Tree now, its element children read from one capture
   * of the page that keeps each of them as a node.
   */
  const readPageObjectTreeNow = async (limit?: number) => {
    const read = await target
      .registry()
      .readPageObjectTree(
        (keep) => target.pageState().session.look({ keep }),
        limit
      );
    return { ...read, threw: [...droppedClasses.values(), ...read.threw] };
  };
  /** SPIKE: the reads a Recorder takes, the last few kept by id. */
  function recorderReads(): PageObjectReads {
    const kept = new Map<string, PageObjectTreeRead>();
    let taken = 0;
    return {
      async read() {
        const read = await readPageObjectTreeNow(RECORDER_READ_LIMIT);
        const id = `r${++taken}`;
        kept.set(id, read);
        for (const old of kept.keys()) {
          if (kept.size <= KEPT_READS) break;
          kept.delete(old);
        }
        const actions: Record<string, string[]> = {};
        for (const { tool } of target.registry().listRegisteredPomTools())
          (actions[tool.className] ??= []).push(tool.methodName);
        return {
          id,
          tree: renderPageObjectTree(read.objects),
          actions,
          targets: pageObjectTargets(read),
          phases: { ...lastReadPhases },
        };
      },
      changes(before, after) {
        const [from, to] = [kept.get(before), kept.get(after)];
        if (!from || !to) return null;
        return renderPageObjectTreeChanges(from, to) ?? "";
      },
    };
  }
  function stop() {
    // Stryker disable next-line ConditionalExpression: equivalent, start() calls stop only once it owns the registry, and its returned stop only while that ownership lasts.
    if (!owner) return;
    unsubscribeFromPoms?.();
    unsubscribeFromPoms = undefined;
    for (const registration of registrations.values()) {
      registration.active?.dispose();
      registration.active = undefined;
    }
    owner();
    owner = undefined;
    const key = target.page;
    configurePageStateIgnoreOf(key, undefined);
    refreshTools();
  }

  async function run(
    name: string,
    input: unknown,
    options?: ToolRunOptions
  ): Promise<unknown> {
    return queueTopLevelRun(name, input, callerOf(options));
  }

  /**
   * Queues a top-level Run of the tool `name` for `by`, which runs in
   * its turn on the page's queue. After an action, within the Run's turn,
   * the Page Objects are probed, so the tools' availability is current and
   * `tools.subscribe` listeners have heard of any change. `name` is resolved
   * when the turn starts, against the tools available then.
   */
  function queueTopLevelRun(
    name: string,
    input: unknown,
    by: Caller,
    options?: TopLevelRunOptions
  ): Promise<unknown> {
    return takeTurn(() => recordTopLevelRun(name, input, by, options));
  }

  /** The Run log's options for a Run its Host may stop. */
  function stoppedRun() {
    const stopped = target.actionCalls?.stopped();
    return stopped ? { stopped } : undefined;
  }

  /** A probe of the Page Objects after an action, which never fails the Run. */
  function probeAfterAction(): Promise<void> {
    return target
      .registry()
      .probeRegisteredPomMembers()
      .catch(() => {});
  }

  /**
   * Records a top-level Run of the tool `name` for `by` in the log and
   * executes it, in its turn.
   */
  async function recordTopLevelRun(
    name: string,
    input: unknown,
    by: Caller,
    { readsFirst = false }: TopLevelRunOptions = {}
  ): Promise<unknown> {
    const stopped = target.actionCalls?.stopped();
    return runLog().record(
      name,
      input,
      { by },
      (id) => {
        const execute = ({ tool, checkedInput } = lookUpRun(name, input)) => {
          return executeTopLevelRun(
            {
              reads: tool === pageObjectsTool,
            },
            () =>
              executeWithChildRuns(id, (context): Promise<unknown> =>
                tool.execute(checkedInput, context)
              ),
            probeAfterAction
          );
        };
        // A Page Object Tool's Run answers, and records, how the Page Object
        // Tree changed, so every Caller and the Run log get one answer.
        if (!owner || !isPageObjectTool(name)) return execute();
        // The read before the action probes the page. Application code's
        // call goes by the last observation, so it looks its tool up first;
        // an agent channel's goes by the page as that read finds it.
        const lookedUp = readsFirst ? undefined : observedNow(name, input);
        return answerPageObjectTool(
          {
            readPageObjectTree: () => readPageObjectTreeNow(),
            url: () => target.page.url(),
          },
          () => execute(lookedUp) as Promise<ActionResult>
        );
      },
      stopped ? { stopped } : undefined
    );
  }

  /**
   * The tool `name` looked up for a Run of application code, which judges
   * the call by the observation as it is before the Run's first read.
   */
  function observedNow(name: string, input: unknown) {
    const { tool, checkedInput } = lookUpRun(name, input);
    return {
      tool: (tool as CallerAwarePomTool).observedNow(),
      checkedInput,
    };
  }

  /**
   * Looks up the tool `name` for a Run and checks the Run's `input` against
   * the tool's input schema, missing input as `{}`, before it asks whether
   * the tool is available: what is wrong with an input does not depend on
   * the page. Throws inside the Run that asked, so the log records that Run
   * as failed.
   */
  function lookUpRun(name: string, input: unknown) {
    try {
      if (!owner)
        throw new RuntimeStateError(
          `Cannot run the tool "${name}": the ayme runtime session is not started.`
        );
      const entry = resolveTools(target.registry()).get(name);
      if (!entry) {
        const dropped = whyDropped(name);
        throw dropped === undefined
          ? missingTool(name)
          : unavailableError(name, { present: false, reason: dropped });
      }
      const checkedInput = checkedToolInput(entry.tool.inputSchema, input);
      if (!(
        entry.group === "pageObject" &&
        (entry.tool as CallerAwarePomTool).rooted
      ))
        // Only a Page Object Tool is ever absent.
        assertAvailable(
          name,
          entry.present
            ? entry
            : {
                ...entry,
                reason: target
                  .registry()
                  .whyAbsent((entry.tool as CallerAwarePomTool).className),
              }
        );
      return { tool: entry.tool, checkedInput };
    } catch (error) {
      throw markRefused(error);
    }
  }

  /**
   * Executes the Run `id` with a context whose `run` starts its child Runs,
   * and ends once every child Run it started has ended, even when it fails
   * first, so no child outlives its parent's turn. Each child runs the available
   * tool it names inside the parent's turn, never on the page's queue, and
   * starts its own children the same way. The parent's children run one
   * after the other, in the order it starts them, so two started together
   * never act on the page at once. A child Run adds no settle wait of its
   * own; the parent's turn ends with the parent's.
   */
  async function executeWithChildRuns<T>(
    id: string,
    execute: (context: RunContext) => Promise<T>
  ): Promise<T> {
    const takeChildTurn = createRunQueue();
    const run: StartChildRun = (name, input) =>
      takeChildTurn(() =>
        runLog().record(
          name,
          input,
          { parent: id },
          (childId) =>
            executeWithChildRuns(childId, (context): Promise<unknown> => {
              const { tool, checkedInput } = lookUpRun(name, input);
              return tool.execute(checkedInput, context);
            }),
          stoppedRun()
        )
      );
    try {
      return await execute({
        run,
        page: getPage(),
        pageObjectTree: async () => {
          const { objects, threw } = await readPageObjectTreeNow();
          const answer = {
            tree: renderPageObjectTree(objects),
            threw: pageObjectCodeBlock(threw),
            failures: failuresIn(threw),
          };
          lastPageObjectsAnswer = answer;
          return answer.threw === undefined
            ? answer.tree
            : `${answer.threw}\n${answer.tree}`;
        },
        pageStateSession: target.pageState().session,
        reach,
        ...(target.actionCalls ? { actionCalls: target.actionCalls } : {}),
      });
    } finally {
      // A turn taken now starts once every child started so far has ended.
      await takeChildTurn(async () => {});
    }
  }

  function instanceOf<T extends object>(
    model: PageObjectConstructor<T>
  ): Constructed<T> {
    const kept = instances.get(model) as T | undefined;
    if (kept) return { value: kept };
    const made = constructPageObject(model, getPage(), target.projectDir);
    if (made.failure) return made;
    instances.set(model, made.value);
    droppedClasses.delete(model);
    return made;
  }

  /** A dropped class has no registered tools, so its tools are found by the
   * names its compiled manifest gives them. */
  function whyDropped(toolName: string): string | undefined {
    for (const [model, failure] of droppedClasses) {
      for (const { tools } of reachableClasses(compiledManifestOf(model)))
        if (tools.some((tool) => tool.toolName === toolName))
          return pageObjectCodeSentence(failure);
    }
    return undefined;
  }

  /** A tool of a refused class is answered with the refusal, the reason
   * otherwise only in the log; raised afresh, as each call's own error. */
  function missingTool(name: string) {
    const refusal = target.registry().refusalOf(name);
    return refusal ? new RuntimeStateError(refusal.message) : noSuchTool(name);
  }

  const isPageObjectTool = (name: string) =>
    resolveTools(target.registry()).get(name)?.group === "pageObject" ||
    whyDropped(name) !== undefined;

  function reported(failure: PageObjectCodeFailure): string {
    const sentence = pageObjectCodeSentence(failure);
    console.error(sentence);
    return sentence;
  }

  function registerFirstClasses() {
    for (const model of options.pageObjects ?? []) {
      const made = instanceOf(model);
      if (made.failure) {
        reported(made.failure);
        droppedClasses.set(model, made.failure);
      } else pom.register(model);
    }
  }

  function madeAll(rebuilt: readonly PageObjectConstructor[]) {
    const made = new Map<PageObjectConstructor, object>();
    for (const model of rebuilt) {
      if (made.has(model)) continue;
      const kept = instances.get(model);
      if (kept) {
        made.set(model, kept);
        continue;
      }
      const constructed = constructPageObject(
        model,
        getPage(),
        target.projectDir
      );
      // Every class is made before any is swapped in, so one that throws changes nothing.
      if (constructed.failure) throw new Error(reported(constructed.failure));
      made.set(model, constructed.value);
    }
    return made;
  }

  const pom: AymePom = {
    get<T extends object>(model: PageObjectConstructor<T>): T {
      const made = instanceOf(model);
      if (made.failure)
        throw new Error(pageObjectCodeSentence(made.failure), {
          cause: made.thrown,
        });
      return made.value;
    },
    register<T extends object>(model: PageObjectConstructor<T>): T {
      const instance = pom.get(model);
      const registration = registrations.get(model) ?? { count: 0 };
      if (owner && !registration.active)
        registration.active = target
          .registry()
          .registerPageObject(model, instance);
      registration.count += 1;
      registrations.set(model, registration);
      return instance;
    },
    unregister(model) {
      const registration = registrations.get(model);
      if (!registration) return;
      registration.count -= 1;
      if (registration.count > 0) return;
      registration.active?.dispose();
      registrations.delete(model);
    },
  };
  registerFirstClasses();

  const ayme: Ayme = {
    tools: {
      list: () => tools,
      subscribe(listener) {
        toolListeners.add(listener);
        return () => {
          toolListeners.delete(listener);
        };
      },
      run: run as AymeTools["run"],
    },
    runs: {
      list: () => runLog().list(),
      subscribe: (listener) => runLog().subscribe(listener),
    },
    pom,
    start() {
      if (owner)
        throw new RuntimeStateError(
          "The ayme runtime already has an active owner.",
          { code: "active-owner" }
        );
      // Registered before anything starts: a filter that cannot be throws here.
      const prepared = target.prepare();
      const key = target.page;
      owner = target.registry().claim();
      reach = sessionReach(ayme);
      // Creating the page's Page State Session binds its in-page module.
      void target.pageState().session;
      configurePageStateIgnoreOf(key, prepared.ignore);
      try {
        const registry = target.registry();
        for (const [model, registration] of registrations)
          registration.active = registry.registerPageObject(
            model,
            pom.get(model)
          );
        unsubscribeFromPoms = registry.subscribeToRegisteredPoms(refreshTools);
        refreshTools();
      } catch (error) {
        stop();
        throw error;
      }
      const startedOwner = owner;
      return () => {
        if (owner === startedOwner) stop();
      };
    },
  };

  hostedPageObjects.set(ayme.tools, {
    replace(running, rebuilt) {
      const made = madeAll(rebuilt);
      target.registry().inOneChange(() => {
        // Every old class leaves before a rebuilt one registers: a rebuilt
        // class keeps its name, and the registry holds back a second class
        // of one name, logging the clash, until the first one leaves.
        for (const model of running) {
          registrations.get(model)?.active?.dispose();
          registrations.delete(model);
          instances.delete(model);
        }
        for (const model of rebuilt) {
          instances.set(model, made.get(model)!);
          pom.register(model);
        }
      });
      droppedClasses.clear();
    },
    takesId: (tool) =>
      target
        .registry()
        .listRegisteredPomTools()
        .some((listed) => listed.tool.name === tool && listed.tool.rooted),
    observe: () => target.registry().probeRegisteredPomMembers(),
    reads: recorderReads(),
  });
  pageObjectCallers.set(ayme.tools, (by) => ({
    run(name, input) {
      if (isPageObjectTool(name))
        return queueTopLevelRun(name, input, by, { readsFirst: true });
      // A Session offers Page Object Tools alone: any other is refused in
      // a Run of its own, as a tool there is not is, after the read a Page
      // Object Tool's Run starts with, so a page of another in-page version
      // is named first, as it is for one.
      return takeTurn(() =>
        runLog().record(
          name,
          input,
          { by },
          async () => {
            await readPageObjectTreeNow().catch((error: unknown) => {
              if (error instanceof InPageVersionError) throw error;
            });
            throw missingTool(name);
          },
          stoppedRun()
        )
      );
    },
    listing: () =>
      takeTurn(async () => {
        await recordTopLevelRun("page_objects", {}, by);
        // The Run just answered it, in this turn, so no other read came
        // between.
        const { tree, threw, failures } = lastPageObjectsAnswer!;
        const page = target.page;
        return {
          pageObjectTree: tree,
          pageObjectCodeThrew: threw,
          pageObjectCodeFailures: failures,
          tools: ayme.tools.list(),
          url: page.url(),
          title: await page.title(),
        };
      }),
  }));
  return ayme;
}
