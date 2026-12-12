import type { Page } from "@playwright/test";
import type {
  CallerAwarePomTool,
  PomRegistry,
} from "../page-objects/application";
import {
  constructPageObject,
  type CodeRun,
  type PageObjectConstructor,
} from "../page-objects/application";
import { getPomDefinitionsOf } from "../page-objects/infrastructure";
import {
  type PageObjectCodeFailure,
  pageObjectCodeBlock,
  pageObjectCodeSentence,
  renderPageObjectTree,
  requiredDescription,
} from "../page-objects/domain";
import { pageObjectsTool } from "../tools/application";
import { assertAvailable } from "../page-state/domain";
import {
  configurePageStateIgnoreOf,
  geometryReach,
  elementKeyOfLocator,
  type PageStateStore,
} from "../page-state/infrastructure";
import { type Reach } from "../page-state/application";
import {
  listTools,
  resolveTools,
  type ToolInfo,
  type ToolSources,
} from "./toolResolution";
import type { loadInspector } from "./inspector";
import {
  callerOf,
  createRunQueue,
  executeTopLevelRun,
  runLogOf,
  type ActionCalls,
  type AymeRuns,
  type RunContext,
  type StartChildRun,
  type ToolRunOptions,
} from "../runs/application";
import { instrumentedPage } from "../runs/infrastructure";
import type { loadWebMcpPublication } from "./webMcp";
import { InPageVersionError } from "../in-page";
import {
  answerPageObjectTool,
  type PageObjectToolAnswer,
} from "./pageObjectToolAnswer";
import type { ActionResult } from "../page-state/domain";
import {
  callers,
  checkedToolInput,
  RuntimeStateError,
  type Caller,
  type ElementFilter,
  type SessionFilter,
} from "../shared";
import { inspectorSetting } from "./runtimeOptions";

export type AymeWebMcpPublicationStatus = Readonly<{
  state:
    "disabled" | "waiting" | "active" | "unavailable" | "failed" | "disposed";
  message: string;
}>;
export type AymePage = ConstructorParameters<PageObjectConstructor>[0];

/**
 * A runtime session's WebMCP publication: its status, a subscription to status
 * changes, and an explicit retry. The status is `disabled` while publication
 * is off.
 */
export type AymeWebMcp = {
  readonly publicationStatus: AymeWebMcpPublicationStatus;
  /** Calls `listener` with the new status after each change. */
  subscribe(
    listener: (status: AymeWebMcpPublicationStatus) => void
  ): () => void;
  retryPublication(): Promise<void>;
};

export type { ToolInfo } from "./publishedTools";

/** Every registered tool, by its unprefixed name, whether or not WebMCP publishes it. */
export type AymeTools = {
  /**
   * Every tool, in publication order, each with whether it is available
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
   * by default. WebMCP and a Session start a Page Object Tool's
   * Run in the same queue without coming through here, so the trees they
   * read around the action share its turn. Runs take turns, one at a time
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
  /**
   * The session's instance of `model`, created on first use. On the server,
   * an inert object with the model's prototype.
   */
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

/** The runtime object application setup creates. */
export type Ayme = {
  readonly webMCP: AymeWebMcp;
  readonly tools: AymeTools;
  /**
   * The document's Run log: the newest 200 top-level Runs started through
   * `tools.run`, by any Caller, each with the child Runs a tool started through the `run` in its
   * context, oldest first. A new document starts an empty one.
   */
  readonly runs: AymeRuns;
  readonly pom: AymePom;
  /**
   * Makes the session the owner of the document and turns on what its
   * options ask for; returns the function that stops it. One session owns
   * the document at a time: a second start while one is started throws
   * `RuntimeStateError` with `code: "active-owner"`. On the server, where
   * there is no document, it starts nothing.
   */
  start(): () => void;
};

/** The object form of the `inspector` option. */
export type InspectorOptions = {
  /** Asks for Demo Mode too. Off by default. */
  demo?: boolean;
};

export type AymeOptions = {
  /**
   * Builds the browser Page the session drives. Called at most once, lazily,
   * on the session's first use in the browser; `createPage()` when absent.
   */
  pageFactory?: () => AymePage;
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
  /** @experimental */
  webMCP?: AymeWebMcpOptions;
  /**
   * Turns the Inspector on while the session is started in the browser. Off
   * unless set. `true` mounts it in the page, from the optional
   * `@ayme-dev/inspector` package, with no demo; `{ demo: true }` also
   * pauses before each action and shows a click cue, for every call, whoever
   * makes it.
   */
  inspector?: boolean | InspectorOptions;
};

/** WebMCP publication, decided where the runtime starts (ADR-0030). */
export type AymeWebMcpOptions = {
  /** Publishes the tools through WebMCP. Off unless `true`. */
  enabled?: boolean;
  /**
   * Prepended to every published tool name; `""` by default. Applies at
   * publication only: the registry uses unprefixed names.
   */
  toolNamePrefix?: string;
};
type Registration = {
  count: number;
  active?: { dispose(): void };
};

// The key a session on the server stores its Runs under.
export const serverKey = {} as Page;

/** How a top-level Run of a Page Object Tool looks its tool up. */
type TopLevelRunOptions = {
  /** Look the tool up after the Run's first read of the page, as an agent
   * channel's call does, rather than by the last observation. */
  readsFirst?: boolean;
};

const noSuchTool = (name: string) =>
  new RuntimeStateError(`There is no tool "${name}".`);

const handedReaches = new WeakMap<Ayme, Reach>();

/**
 * Package-internal, for unit tests, which have no layout to measure: the
 * session `ayme` measures reach with `reach` from its next start, instead
 * of Chromium's geometry.
 */
export function measureReachWith(ayme: Ayme, reach: Reach): void {
  handedReaches.set(ayme, reach);
}

/**
 * Package-internal: the Reach the session `ayme` measures with, the one
 * place that picks it: the one a unit test handed it, else Chromium's
 * geometry, as for every session without one.
 */
export function sessionReach(ayme?: Ayme): Reach {
  return (ayme && handedReaches.get(ayme)) ?? geometryReach;
}

function createServerPageObject<T extends object>(
  model: PageObjectConstructor<T>
): T {
  const prototype = (model as unknown as { prototype: object }).prototype;
  return Object.create(prototype) as T;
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
let started: Ayme | undefined;
const startedListeners = new Set<(ayme: Ayme | undefined) => void>();

function setStarted(ayme: Ayme | undefined) {
  started = ayme;
  for (const listener of startedListeners) listener(ayme);
}

/** The session started in this document, if any, for the Inspector. */
export function getStartedAyme(): Ayme | undefined {
  return started;
}

/** Calls `listener` with the started session, or none, after a session starts or stops. */
export function subscribeToStartedAyme(
  listener: (ayme: Ayme | undefined) => void
) {
  startedListeners.add(listener);
  return () => {
    startedListeners.delete(listener);
  };
}

const NO_TOOLS: readonly ToolInfo[] = Object.freeze([]);

/**
 * Where a runtime session runs (ADR-0049): the document of the browser, over
 * Playwright Lite, or a real Playwright Page a Node host was handed. The
 * session code is the same; the target is how it reaches its Page, and
 * everything a session keeps is keyed by that Page.
 */
export type SessionTarget = {
  readonly kind: "browser" | "playwright";
  /**
   * Whether the session goes on in the document a full load brings, as a
   * Node host's does; the browser runtime's ends with its document.
   */
  readonly outlivesFullLoads: boolean;
  /** The Page the session's stores are keyed by, read when needed: a server renders without one. */
  key(): Page;
  /** The Page the Page Objects are built on and the Runs act on, before the Runs' instrumentation. */
  rawPage(): Page;
  /** The Page State Session and captures of the key's page. */
  pageState(): PageStateStore;
  /** The Page Object registry of the key's page. */
  registry(): PomRegistry;
  /** The project folder of a Session, the only Host that maps a failure's
   * stack to the source, so the one that gives it a location. */
  readonly projectDir?: string;
  readonly toolSources: ToolSources;
  /** Makes the session the registry's owner; throws while another is. */
  claim(page: Page): { dispose(): void };
  /**
   * Registers the options' `ignore`, a selector checked where the module
   * matches it, a function called with `page`, the session's Page: what
   * `start()` configures. Throws `ToolInputError` for a selector that does
   * not parse, and for a function that throws or returns no Locator.
   */
  prepare(options: AymeOptions, page: Page): PreparedOptions;
  /** What the Host decides about a Page Object Action's own Playwright
   * calls, when it decides: a Node host's Session does. */
  readonly actionCalls?: ActionCalls;
  /**
   * Lets the session's Pages pace and cue each call while anyone asks for
   * Demo Mode (`demo` is this session's own `inspector` option), until
   * `signal` aborts. A Node host has none.
   */
  feedback?(demo: boolean, signal: AbortSignal): void;
  /**
   * What only the browser runtime has: the optional WebMCP and Inspector
   * packages' loaders.
   */
  readonly surfaces?: {
    loadWebMcpPublication: typeof loadWebMcpPublication;
    loadInspector: typeof loadInspector;
    /**
     * Publishes the runtime's Inspector contract in the document's slot, for
     * an inline Inspector mounted by this session or by hand.
     */
    publishInspectorContract(): void;
  };
};

/** What a session configures on start: its registered filter. */
export type PreparedOptions = {
  ignore: SessionFilter | undefined;
};

/**
 * The runtime session over `target`: the browser's, or a Node host's over a
 * Playwright Page.
 */
export function createAymeOn(
  target: SessionTarget,
  options: AymeOptions = {}
): Ayme {
  const onServer = () =>
    target.kind === "browser" && typeof window === "undefined";
  const surfaces = target.surfaces;
  const runLog = () => runLogOf(target.key());
  const sources = target.toolSources;
  let resolvedPage: AymePage | undefined;
  const getPage = () =>
    (resolvedPage ??= instrumentedPage(
      target.rawPage(),
      runLog().interact,
      target.actionCalls,
      (locator) => elementKeyOfLocator(target.rawPage(), locator)
    ));
  // Publication is decided once, when the session is created.
  const enabled = options.webMCP?.enabled === true;
  const initialStatus: AymeWebMcpPublicationStatus = {
    state: enabled ? "waiting" : "disabled",
    message: enabled
      ? "Waiting for the WebMCP driver."
      : "WebMCP publication is disabled.",
  };
  let status = Object.freeze(initialStatus);
  const subscribers = new Set<(status: AymeWebMcpPublicationStatus) => void>();
  const instances = new Map<PageObjectConstructor, object>();
  // The classes of `options.pageObjects` whose constructor threw as the
  // session was made, left out of it, which every read of the page lists
  // until a Swap makes the classes again.
  const droppedClasses: PageObjectCodeFailure[] = [];
  const registrations = new Map<PageObjectConstructor, Registration>();
  let tools = NO_TOOLS;
  let toolsKey = "[]";
  const toolListeners = new Set<(tools: readonly ToolInfo[]) => void>();
  let unsubscribeFromPoms: (() => void) | undefined;
  let owner: { dispose(): void } | undefined;
  // The Reach the started session measures with, picked on start.
  let reach: Reach = geometryReach;
  let controller: AbortController | undefined;
  // The started session's WebMCP publication; while its package loads, the
  // attempt that starts it and the retry that waits for that attempt.
  let publication: { retry(): Promise<void> } | undefined;
  let loading: Promise<typeof publication> | undefined;
  let retryingLoad: Promise<void> | undefined;
  // One top-level Run at a time on this page, whoever its Caller.
  const takeTurn = createRunQueue();

  const setStatus = (next: AymeWebMcpPublicationStatus) => {
    status = Object.freeze(next);
    for (const listener of subscribers) listener(status);
  };
  const refreshTools = () => {
    const next = owner ? listTools(sources) : NO_TOOLS;
    const key = JSON.stringify(next);
    if (key === toolsKey) return;
    tools = next;
    toolsKey = key;
    for (const listener of toolListeners) listener(tools);
  };
  // The parts of the last page_objects answer: a listing hands a Session the
  // tree and the block of Page Object Code that threw apart, read together.
  let lastPageObjectsAnswer:
    { readonly tree: string; readonly threw: string | undefined } | undefined;
  /**
   * The Page Object Tree now, its element children read from one capture
   * of the page that keeps each of them as a node.
   */
  const readPageObjectTreeNow = async () => {
    const read = await target
      .registry()
      .readPageObjectTree((keep) => target.pageState().session.look({ keep }));
    return { ...read, threw: [...droppedClasses, ...read.threw] };
  };
  /**
   * The session's tools as the `@ayme-dev/webmcp` package reaches them, its
   * calls as `webmcp` Runs. The package publishes every one of them.
   */
  const webMcpTools = {
    list: () =>
      ayme.tools.list().map((tool) => ({
        ...tool,
        description: requiredDescription(tool),
      })),
    subscribe: (listener: () => void) => ayme.tools.subscribe(listener),
    run: (name: string, input: unknown) =>
      // A Page Object Tool's call looks its tool up as an agent's does.
      resolveTools(sources).get(name)?.group === "pageObject"
        ? queueTopLevelRun(name, input, callers.webmcp, { readsFirst: true })
        : ayme.tools.run(name, input as never, { by: callers.webmcp }),
  };

  /**
   * Loads the WebMCP package and starts publication, until `signal` aborts,
   * once a probe has made the Page Objects' tools current. Failing to load or
   * start is a failed publication, which a retry starts again.
   */
  function startPublication(signal: AbortSignal) {
    const attempt: Promise<typeof publication> = Promise.all([
      surfaces!.loadWebMcpPublication(),
      target.registry().probeRegisteredPomMembers(),
    ])
      .then(([{ startWebMcpPublication }]) => {
        if (signal.aborted) return undefined;
        publication = startWebMcpPublication(webMcpTools, {
          toolNamePrefix: options.webMCP?.toolNamePrefix,
          signal,
          onStatus: setStatus,
        });
        return publication;
      })
      .catch((error: unknown) => {
        if (signal.aborted) return undefined;
        setStatus({
          state: "failed",
          message: `WebMCP publication failed: ${error instanceof Error ? error.message : String(error)}`,
        });
        return undefined;
      })
      .finally(() => {
        if (loading === attempt) loading = undefined;
      });
    loading = attempt;
    return attempt;
  }

  function retryPublication(): Promise<void> {
    if (!enabled || !owner) return Promise.resolve();
    if (publication) return publication.retry();
    if (!loading) setStatus(initialStatus);
    retryingLoad ??= (loading ?? startPublication(controller!.signal))
      .then((started) => started?.retry())
      .finally(() => {
        retryingLoad = undefined;
      });
    return retryingLoad;
  }

  function stop() {
    if (!owner) return;
    controller?.abort();
    publication = undefined;
    loading = undefined;
    retryingLoad = undefined;
    unsubscribeFromPoms?.();
    unsubscribeFromPoms = undefined;
    for (const registration of registrations.values()) {
      registration.active?.dispose();
      registration.active = undefined;
    }
    owner.dispose();
    owner = undefined;
    const key = target.key();
    configurePageStateIgnoreOf(key, undefined);
    if (started === ayme) setStarted(undefined);
    refreshTools();
    setStatus({ state: "disposed", message: "The ayme runtime was disposed." });
  }

  const webMCP: AymeWebMcp = {
    get publicationStatus() {
      return status;
    },
    subscribe(listener) {
      subscribers.add(listener);
      return () => {
        subscribers.delete(listener);
      };
    },
    retryPublication,
  };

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
        if (!owner || resolveTools(sources).get(name)?.group !== "pageObject")
          return execute();
        // The read before the action probes the page. Application code's
        // call goes by the last observation, so it looks its tool up first;
        // an agent channel's goes by the page as that read finds it.
        const lookedUp = readsFirst ? undefined : observedNow(name, input);
        return answerPageObjectTool(
          {
            readPageObjectTree: readPageObjectTreeNow,
            url: () => target.rawPage().url(),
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
    if (!owner)
      throw new RuntimeStateError(
        `Cannot run the tool "${name}": the ayme runtime session is not started.`
      );
    const entry = resolveTools(sources).get(name);
    if (!entry) throw noSuchTool(name);
    const checkedInput = checkedToolInput(entry.tool.inputSchema, input);
    if (!(
      entry.group === "pageObject" && (entry.tool as CallerAwarePomTool).rooted
    ))
      assertAvailable(name, entry);
    return { tool: entry.tool, checkedInput };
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
        pomDefinitions: (...names) =>
          getPomDefinitionsOf(target.registry(), ...names),
        pageObjectTree: async () => {
          const { objects, threw } = await readPageObjectTreeNow();
          const answer = {
            tree: renderPageObjectTree(objects),
            threw: pageObjectCodeBlock(threw),
          };
          lastPageObjectsAnswer = answer;
          return answer.threw === undefined
            ? answer.tree
            : `${answer.threw}\n${answer.tree}`;
        },
        pageStateSession: target.pageState().session,
        reach,
        outlivesFullLoads: target.outlivesFullLoads,
        ...(target.actionCalls ? { actionCalls: target.actionCalls } : {}),
      });
    } finally {
      // A turn taken now starts once every child started so far has ended.
      await takeChildTurn(async () => {});
    }
  }

  /** The session's one instance of `model`, made when first asked for. */
  function instanceOf<T extends object>(
    model: PageObjectConstructor<T>
  ): CodeRun<T> {
    const kept = instances.get(model) as T | undefined;
    if (kept) return { value: kept };
    // Server rendering gets an inert Page Object and never runs the
    // factory; it is still the session's one instance of the class.
    const made: CodeRun<T> = onServer()
      ? { value: createServerPageObject(model) }
      : constructPageObject(model, getPage(), target.projectDir);
    // Stryker disable next-line ConditionalExpression: equivalent, a failure would keep no value, which reads as no instance.
    if (!made.failure) instances.set(model, made.value);
    return made;
  }

  /** The sentence of `failure`, which the console gets as it happens. */
  function reported(failure: PageObjectCodeFailure): string {
    const sentence = pageObjectCodeSentence(failure);
    console.error(sentence);
    return sentence;
  }

  /** Registers each class of `options.pageObjects` that could be made; a
   * class whose constructor threw leaves the session, and no other. */
  function registerFirstClasses() {
    for (const model of options.pageObjects ?? []) {
      const made = instanceOf(model);
      if (made.failure) {
        reported(made.failure);
        droppedClasses.push(made.failure);
      } else pom.register(model);
    }
  }

  /** Every class of `rebuilt` made, each once, before any is swapped in;
   * the first constructor that throws refuses them all. */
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
      if (constructed.failure) throw new Error(reported(constructed.failure));
      made.set(model, constructed.value);
    }
    return made;
  }

  const pom: AymePom = {
    get<T extends object>(model: PageObjectConstructor<T>): T {
      const made = instanceOf(model);
      if (made.failure) throw new Error(pageObjectCodeSentence(made.failure));
      return made.value;
    },
    register<T extends object>(model: PageObjectConstructor<T>): T {
      const instance = pom.get(model);
      if (onServer()) return instance;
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
    webMCP,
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
      if (onServer()) return () => {};
      if (owner)
        throw new RuntimeStateError(
          "The ayme runtime already has an active owner.",
          { code: "active-owner" }
        );
      // Registered before anything starts: a filter that cannot be throws here.
      const prepared = target.prepare(options, getPage());
      const key = target.key();
      owner = target.claim(getPage());
      reach = sessionReach(ayme);
      // Creating the page's Page State Session binds its in-page module.
      void target.pageState().session;
      configurePageStateIgnoreOf(key, prepared.ignore);
      controller = new AbortController();
      try {
        const registry = target.registry();
        for (const [model, registration] of registrations)
          registration.active = registry.registerPageObject(
            model,
            pom.get(model)
          );
        unsubscribeFromPoms = registry.subscribeToRegisteredPoms(refreshTools);
        refreshTools();
        setStatus(initialStatus);
        if (target.kind === "browser") setStarted(ayme);
        if (enabled && surfaces) startPublication(controller.signal);
        const inspector = inspectorSetting(options);
        target.feedback?.(inspector.demo, controller.signal);
        // The inline Inspector, mounted by this session or by hand, reads the
        // runtime's contract from the slot the session publishes it in.
        surfaces?.publishInspectorContract();
        if (inspector.on && surfaces)
          mountInspectorUntil(surfaces.loadInspector, controller.signal);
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
      droppedClasses.length = 0;
    },
    takesId: (tool) =>
      target
        .registry()
        .listRegisteredPomTools()
        .some((listed) => listed.tool.name === tool && listed.tool.rooted),
    observe: () => target.registry().probeRegisteredPomMembers(),
  });
  pageObjectCallers.set(ayme.tools, (by) => ({
    run(name, input) {
      if (resolveTools(sources).get(name)?.group === "pageObject")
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
            throw noSuchTool(name);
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
        const { tree, threw } = lastPageObjectsAnswer!;
        const page = target.rawPage();
        return {
          pageObjectTree: tree,
          pageObjectCodeThrew: threw,
          tools: ayme.tools.list(),
          url: page.url(),
          title: await page.title(),
        };
      }),
  }));
  return ayme;
}

// A load failure while the session runs stays an unhandled rejection, so it
// reaches the console. Once the session has stopped, nothing would mount,
// so the failure is dropped, such as an import cut short by a teardown.
function mountInspectorUntil(
  loadInspector: SessionTarget["surfaces"] extends infer S
    ? S extends { loadInspector: infer L }
      ? L
      : never
    : never,
  signal: AbortSignal
) {
  void loadInspector().then(
    ({ mountInspector }) => {
      if (signal.aborted) return;
      const inspector = mountInspector();
      signal.addEventListener("abort", () => inspector.dispose(), {
        once: true,
      });
    },
    (error: unknown) => {
      if (!signal.aborted) throw error;
    }
  );
}
