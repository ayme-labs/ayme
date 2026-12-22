import type { Locator, Page, Request, Selectors } from "@playwright/test";
import {
  aymeRefEngine,
  callInPage,
  callOnInPage,
  installInPage,
} from "virtual:ayme-in-page";
import {
  SETTLED_PAGE_DEADLINE_MS,
  selectorForRef,
} from "@ayme-dev/core/structural-observation";

import { version as packageVersion } from "../../../package.json";
import {
  AymeError,
  RuntimeStateError,
  type ActionOutcome,
  type Capture,
  type DocumentToken,
  type FilterCheck,
} from "../../shared";
import type { CallName, CallResult } from "../page/call";
import type { CallOnName, CallOnResult } from "../page/callOn";
import type {
  Begun,
  Bound,
  ChangeState,
  ElementInputs,
  HostKey,
  HostMessage,
  ReachAnswer,
  ReachMeasurement,
  ReachRequest,
  RootState,
  Settled,
} from "../page/install";

export type {
  Bound,
  Capture,
  DocumentToken,
  ElementInputs,
  HostKey,
  ReachMeasurement,
  RootState,
} from "../page/install";

const gone: ReachMeasurement = { present: false, available: false };
const reached: ReachMeasurement = { present: true, available: true };

/** The document runs another version's in-page module, so this host cannot use it. */
export class InPageVersionError extends AymeError {
  override readonly name = "InPageVersionError";
  readonly kind = "runtime";
}

/** The in-page module of the document a Page shows, as one host sees it. */
export type InPage = {
  /** Installs the module, or binds to the one there, and says what is there. */
  bound(): Promise<Bound>;
  /**
   * A capture of the document the Page shows now, binding to its module
   * first when needed. Records nothing.
   */
  capture(options?: CaptureOptions): Promise<Capture>;
  /** Checks a selector filter as a registration does: whether it parses in the page. */
  checkFilter(filter: { selector: string }): Promise<FilterCheck>;
  /**
   * Hands the module the elements `target` matches now, as this host's
   * matches of `key`: the filter data `{ matches: key }` reads them in its
   * captures from now on, until it hands that key's matches again. One call
   * into the page. The elements of a Locator into a frame count as none: a
   * capture reads the Page's own document alone.
   */
  match(target: Locator, key: string): Promise<void>;
  /**
   * Drops the matches this host handed under `keys` in the document it last
   * bound, whose captures read them. Never installs the module: a document
   * without one holds none.
   */
  forget(keys: readonly string[]): Promise<void>;
  /**
   * Reach (ADR-0062) of the element `ref` names, measured in the page: what
   * a click would reach, and what blocks or takes it, named by its role
   * and name. An element that is gone is absent. With `atCall`, the element is
   * scrolled into view first, as the call that clicks it scrolls, and the
   * hit test is where the click lands.
   */
  measureReach(
    ref: string,
    options?: { atCall?: boolean }
  ): Promise<ReachMeasurement>;
  /**
   * Page Object Root `root`: how many elements its Locator matches, and
   * whether it is on the page (Page Object Presence) and a click would reach
   * it (Page Object Availability), measured with the Locator resolved in one
   * task in the page, never scrolling or sending input (ADR-0061,
   * ADR-0062). Called inside a probe run of `watch`, it also labels this
   * host's roots with `label` in its later captures.
   */
  probe(root: Locator, label: string): Promise<RootState>;
  /**
   * Runs `probe` now and after every change of the page, one run at a time;
   * changes during a run coalesce into one follow-up. The run follows the
   * page across full loads. Its `signal` aborts when the returned function,
   * which stops watching, is called. One watch per InPage: a second throws.
   */
  watch(probe: (signal: AbortSignal) => Promise<void>): () => void;
  /**
   * Makes a probe run due for a change the page did not make, such as a
   * Page Object registered. Without a watch it does nothing.
   */
  refresh(): void;
  /**
   * Resolves once the document has finished parsing and no probe run is due:
   * the running one and at most one follow-up, so a page that never rests
   * can still be read. Rejects with
   * what a run it awaited failed with. Without a watch it resolves at once.
   */
  probed(): Promise<void>;
  /**
   * The Structural Ref of each element `target` matches, one the module has
   * not named yet named now.
   */
  mint(target: Locator): Promise<string[]>;
  /**
   * The ref each of `refs` names its element by now, in the order given: one
   * a probe or a reach gave before a capture marked the element gives way to
   * the capture's. Undefined for a ref whose element left the document.
   */
  currentRefs(refs: readonly string[]): Promise<(string | undefined)[]>;
  /**
   * The key of the element each of `refs`, now or before, names, and the ref
   * it has now, in the order given: a key names its element for as long as
   * it lives, however often captures rename it, and never an element of
   * another document. Undefined for a ref whose element left the document.
   */
  elementKeys(
    refs: readonly string[]
  ): Promise<({ key: string; ref: string } | undefined)[]>;
  /**
   * The ref the element each of `keys` names has now, in the order given.
   * Undefined once it left the document, and for a key of another document.
   */
  keyedRefs(keys: readonly string[]): Promise<(string | undefined)[]>;
  /**
   * Whether `ref`, now or before, names the one element `target` matches:
   * what tells that a root found earlier is still the root, although a
   * capture since has marked it, or its name has changed.
   */
  names(target: Locator, ref: string): Promise<boolean>;
  /**
   * Begins an action: arms the watch for a full load the action starts, one
   * call into the page.
   */
  begin(): Promise<InPageAction>;
};

/** An action begun on a document. */
export type InPageAction = {
  /** The document the action began in. */
  readonly document: DocumentToken;
  /**
   * Calls `perform` once, then waits in the page for a Settled Page: one
   * call into the page, held while the page goes quiet.
   * A full load the action starts is answered once its new document
   * commits; one that ends without a document, as a download does, leaves
   * the page to settle. Never throws what `perform` throws: that comes back
   * as `threw`, once the page settled.
   *
   * It waits for nothing else, so an action's own waits are the only ones a
   * Page Object author reasons about: waiting for the screen an action
   * leads to belongs to whoever drives the browser. A Playwright-style wait
   * for the navigation or load an action started made every eval arm
   * several seconds slower, and the answers no better.
   */
  perform<T>(perform: () => T | Promise<T>): Promise<ActionOutcome<T>>;
};

export type CaptureOptions = {
  /** The refs of elements the capture keeps as nodes of their own (`Capture.kept`). */
  keep?: readonly string[];
  /** The host's inputs, plain data (`ElementInputs`). */
  elements?: ElementInputs;
};

/** A host: one side that drives pages through Playwright's Page. */
export type InPageHost = {
  /** The in-page module as this host sees it on `page`: one per Page. */
  inPage(page: Page): InPage;
};

/** A full load an action started: where to. */
type LoadStarted = { url: string };

/**
 * A host of `version`, this package's unless given. A host has one binding
 * in each Page, through which the module calls it.
 */
export function createInPageHost(version = packageVersion): InPageHost {
  const host = hostKey();
  const binding = `__ayme_${host}`;
  const pages = new WeakMap<Page, InPage>();

  const versionError = (found: string) =>
    new InPageVersionError(
      `This document runs ayme's in-page module ${found}; this host is ${version}.`
    );

  function forPage(page: Page): InPage {
    let exposed: Promise<unknown> | undefined;
    // The document this host last bound in the Page.
    let current: DocumentToken | undefined;
    const watcher = createWatcher();
    // Loads the module told of, by document and action, until the action's
    // perform takes them, or this host leaves the document.
    const loads = new Map<string, LoadStarted>();
    const loadListeners = new Map<string, (load: LoadStarted) => void>();

    const entered = (document: DocumentToken) => {
      if (document === current) return;
      current = document;
      for (const key of loads.keys())
        if (!key.startsWith(`${document} `)) loads.delete(key);
    };

    /** What the module tells this host about a document; another document's news is dropped. */
    function hear(document: DocumentToken, message: HostMessage) {
      if (message.kind === "change") {
        if (document === current) watcher.heard(document, message);
        return;
      }
      const key = `${document} ${message.action}`;
      const load = { url: message.url };
      const listener = loadListeners.get(key);
      if (listener) listener(load);
      else loads.set(key, load);
    }

    // Once per Page. A Playwright Lite window has one binding per name, so a
    // second Page of this host in it shares the first one's: the one failure
    // to expose it that the host passes over.
    const expose = () =>
      (exposed ??= page
        .exposeFunction(binding, hear)
        .catch((error: unknown) => {
          if (!alreadyRegistered(error, binding)) throw error;
        }));

    async function bound(): Promise<Bound> {
      await expose();
      const result = await page.evaluate(installInPage, {
        version,
        host,
        binding,
      });
      if (result.kind === "version") throw versionError(result.found);
      entered(result.bound.document);
      return result.bound;
    }

    /** The module's `name` in the document the Page shows, installed there first when it is missing. */
    const call = <T>(name: CallName, args: unknown[]) =>
      throughModule<T>(() =>
        page.evaluate(callInPage, {
          version,
          host,
          binding,
          token: current,
          name,
          args,
        })
      );

    /**
     * Sends a call of the module, binding to the document's first when it has
     * none. A call on a Locator's elements that still finds no module once it
     * is installed ran in a frame, whose document the Page's module never
     * reads: it answers `inFrame()` when given.
     */
    async function throughModule<T>(
      send: () => Promise<CallResult<unknown> | CallOnResult<unknown>>,
      inFrame?: () => T
    ): Promise<T> {
      await expose();
      for (let installed = false; ; installed = true) {
        const result = await send();
        if (result.kind === "ok") {
          if ("entered" in result && result.entered)
            entered(result.entered.document);
          return result.value as T;
        }
        if (result.kind === "version") throw versionError(result.found);
        if (installed) {
          if (inFrame && "framed" in result && result.framed) return inFrame();
          throw new RuntimeStateError(
            "The document lost ayme's in-page module right after it was installed."
          );
        }
        await bound();
      }
    }

    /**
     * The Settled Page after `action` in `document`, or the load that ended
     * it. Only a document that went away is a load: the context the call ran
     * in was destroyed, or the Page shows a document other than the action's,
     * one the old document never saw start, such as one the host started
     * itself. Anything else rejects.
     */
    async function settle(
      document: DocumentToken,
      action: number
    ): Promise<Settled> {
      let result;
      try {
        result = await page.evaluate(callInPage, {
          version,
          host,
          binding,
          token: document,
          strict: true,
          name: "settle" as const,
          args: [action],
        });
      } catch (error) {
        // Real Playwright reports a load as the context it destroyed.
        if (page.isClosed() || !contextDestroyed(error)) throw error;
        return { loading: page.url() };
      }
      // Any answer but the module's is another document's: its token, no
      // module yet, or another version's.
      return result.kind === "ok"
        ? (result.value as Settled)
        : { loading: page.url() };
    }

    function action({ action }: Begun, document: DocumentToken): InPageAction {
      let performed = false;
      const key = `${document} ${action}`;
      const loading = ({ url }: LoadStarted) =>
        ({ kind: "loading", url }) as const;
      return {
        document,
        async perform<T>(perform: () => T | Promise<T>) {
          if (performed)
            throw new RuntimeStateError("An action performs only once.");
          performed = true;
          let told = loads.get(key);
          loadListeners.set(key, (load) => (told = load));
          // Before the action, so no end of its navigation goes unheard.
          const ends = navigationEnds(page);
          try {
            let done:
              | { kind: "settled"; result: T }
              | { kind: "threw"; error: unknown };
            try {
              done = { kind: "settled", result: await perform() };
            } catch (error) {
              done = { kind: "threw", error };
            }
            // Playwright holds a call to the page back while its navigation
            // waits for a response, so the settle may never answer.
            const settled = await Promise.race([
              settle(document, action),
              ends.overdue(SETTLED_PAGE_DEADLINE_MS),
            ]);
            if ("loading" in settled)
              return loading(told ?? { url: settled.loading });
            // The old page goes on while its navigation is under way, so it
            // can settle first: a load counts once a new document commits,
            // and one still under way past the deadline may yet, as before.
            if (told && !(await ends.dropped(SETTLED_PAGE_DEADLINE_MS)))
              return loading(told);
            return { ...done, stable: settled.stable };
          } finally {
            ends.stop();
            loadListeners.delete(key);
            loads.delete(key);
          }
        },
      };
    }

    /** The module's `name` on the elements `target` matches, installed first when it is missing. */
    const callOn = <T>(
      target: Locator,
      name: CallOnName,
      inputs?: unknown,
      inFrame?: () => T
    ) =>
      throughModule<T>(
        () => target.evaluateAll(callOnInPage, { version, host, name, inputs }),
        inFrame
      );

    const inPage: InPage = {
      bound,
      capture: ({ elements, keep } = {}) =>
        call<Capture>("capture", [elements, keep && { keep }]),
      checkFilter: (filter) => call<FilterCheck>("check", [filter]),
      async match(target, key) {
        // A Locator into a frame matches in the frame's document, which no
        // capture reads: its matches count as none.
        await callOn<void>(target, "match", key, () => undefined);
      },
      async forget(keys) {
        await page.evaluate(callInPage, {
          version,
          host,
          binding,
          token: current,
          strict: true,
          name: "forget" as const,
          args: [keys],
        });
      },
      async begin() {
        const begun = await call<Begun>("begin", []);
        // Set: the call bound this host to the document it ran in.
        return action(begun, current!);
      },
      async measureReach(ref, { atCall = false } = {}) {
        const measure = (stage: ReachRequest["stage"]) =>
          call<ReachAnswer>("measure", [{ ref, stage }]);
        const answered = (answer: ReachAnswer): ReachMeasurement =>
          answer.kind === "measured" && answer.measurement !== "scroll"
            ? answer.measurement
            : gone;
        if (!atCall) return answered(await measure("current"));
        const before = await measure("before-scroll");
        if (before.kind !== "measured" || before.measurement !== "scroll")
          return answered(before);
        // A scroll that fails leaves the measurement to the action, whose
        // own error says why.
        try {
          await page.locator(selectorForRef(ref)).scrollIntoViewIfNeeded();
        } catch {
          return reached;
        }
        return answered(await measure("after-scroll"));
      },
      async probe(root, label) {
        const round = watcher.round;
        const request = { label, ...(round !== undefined && { round }) };
        return callOn<RootState>(root, "probe", request);
      },
      mint: (target) => callOn<string[]>(target, "mint"),
      async currentRefs(refs) {
        if (refs.length === 0) return [];
        return call<(string | undefined)[]>("currentRefs", [refs]);
      },
      async elementKeys(refs) {
        if (refs.length === 0) return [];
        return call<({ key: string; ref: string } | undefined)[]>(
          "elementKeys",
          [refs]
        );
      },
      async keyedRefs(keys) {
        if (keys.length === 0) return [];
        return call<(string | undefined)[]>("keyedRefs", [keys]);
      },
      names: (target, ref) => callOn<boolean>(target, "names", ref),
      watch(probe) {
        return watcher.start({
          probe,
          watching: (on) => call<ChangeState>("watch", [{ binding, on }]),
          changes: () => call<ChangeState>("changes", []),
          endRound: async (round) => {
            await call("endRound", [round]);
          },
          loads: (listener) => {
            page.on("domcontentloaded", listener);
            return () => page.off("domcontentloaded", listener);
          },
        });
      },
      refresh: () => watcher.refresh(),
      async probed() {
        // A read can start while the document is still parsing, before the
        // app renders; past the page's navigation timeout it reads anyway.
        await page.waitForLoadState("domcontentloaded").catch(() => {});
        return watcher.probed();
      },
    };
    return inPage;
  }

  return {
    inPage(page) {
      let found = pages.get(page);
      if (!found) pages.set(page, (found = forPage(page)));
      return found;
    },
  };
}

type WatcherPage = {
  probe(signal: AbortSignal): Promise<void>;
  /** Whether the document tells this host of changes, and where they stand. */
  watching(on: boolean): Promise<ChangeState>;
  changes(): Promise<ChangeState>;
  endRound(round: number): Promise<void>;
  /** Calls `listener` when a document has loaded, until the returned function is called. */
  loads(listener: () => void): () => void;
};

/**
 * One InPage's watch: probe runs one at a time, a follow-up when the page
 * changed during one, over every document the Page shows.
 */
function createWatcher() {
  type Run = {
    page: WatcherPage;
    signal: AbortSignal;
    /** What the watch heard of changes, and where the latest run began. */
    known?: ChangeState;
    began?: ChangeState;
    /** Whether a change the page did not make is waiting for a run. */
    refreshed?: boolean;
    running?: Promise<void>;
    timer?: ReturnType<typeof setTimeout>;
  };
  let watch: (Run & { controller: AbortController }) | undefined;
  let round: number | undefined;
  let rounds = 0;

  const moved = (from: ChangeState | undefined, to: ChangeState | undefined) =>
    to !== undefined &&
    (from === undefined || from.document !== to.document || to.seq > from.seq);
  const isDue = (run: Run) =>
    run.refreshed === true || moved(run.began, run.known);

  function note(run: Run, state: ChangeState): void {
    if (!run.known || moved(run.known, state)) run.known = state;
  }

  function schedule(run: Run): void {
    if (run.running || run.timer !== undefined || run.signal.aborted) return;
    // Changes that come together are one run.
    run.timer = setTimeout(() => {
      run.timer = undefined;
      void start(run).catch(() => {});
    }, 0);
  }

  function start(run: Run): Promise<void> {
    if (run.running) return run.running;
    if (run.timer !== undefined) clearTimeout(run.timer);
    run.timer = undefined;
    run.refreshed = false;
    const mine = (round = ++rounds);
    run.running = (async () => {
      try {
        run.began = await run.page.watching(true);
        note(run, run.began);
        await run.page.probe(run.signal);
        if (!run.signal.aborted) await run.page.endRound(mine);
      } finally {
        run.running = undefined;
        if (round === mine) round = undefined;
        if (!run.signal.aborted && isDue(run)) schedule(run);
      }
    })();
    return run.running;
  }

  return {
    /** The probe run in progress: what a `probe` belongs to. */
    get round() {
      return round;
    },
    heard(document: DocumentToken, message: HostMessage): void {
      if (!watch || message.kind !== "change") return;
      note(watch, { document, seq: message.seq });
      if (isDue(watch)) schedule(watch);
    },
    refresh(): void {
      if (!watch) return;
      watch.refreshed = true;
      schedule(watch);
    },
    start(page: WatcherPage): () => void {
      if (watch) throw new RuntimeStateError("This Page is watched already.");
      const controller = new AbortController();
      const run: Run & { controller: AbortController } = {
        page,
        signal: controller.signal,
        controller,
      };
      watch = run;
      // A full load ends the document the module was watching in.
      // A load during a run leaves the new document unwatched until another
      // run, so it makes one due.
      const stopListening = page.loads(() => {
        run.refreshed = true;
        schedule(run);
      });
      schedule(run);
      return () => {
        if (watch !== run) return;
        watch = undefined;
        controller.abort();
        stopListening();
        if (run.timer !== undefined) clearTimeout(run.timer);
        run.timer = undefined;
        // Best effort: the document may be gone.
        void page.watching(false).catch(() => {});
      };
    },
    async probed(): Promise<void> {
      const run = watch;
      if (!run) return;
      // Changes made in this very task have not been told yet.
      note(run, await run.page.changes());
      await run.running;
      if (!run.began || isDue(run)) await start(run);
      // At most one follow-up.
      if (watch === run && isDue(run)) await start(run);
    },
  };
}

/**
 * How long an aborted navigation waits for a newer one before it counts as
 * dropped: Chromium reports the abort of a replaced load about 1 ms before
 * the request of the load that replaces it.
 */
const REPLACED_LOAD_MS = 50;

/**
 * Whether the latest navigation of `page`'s main frame, heard from now until
 * `stop`, ends with its request aborted, as Chromium aborts it for a
 * download, a 204 or a `mailto:` link, none of which loads a document. A
 * request that fails otherwise loads the browser's error page, a new
 * document. Chromium also aborts a navigation that a newer one replaces,
 * which is why only the latest counts.
 */
function navigationEnds(page: Page) {
  let latest: Request | undefined;
  /** Unset while the latest navigation is under way. */
  let wasDropped: boolean | undefined;
  let heard = () => {};
  let overdueTimer: ReturnType<typeof setTimeout> | undefined;
  /** Counts the time a navigation may stay under way, once `overdue` asks. */
  let count = () => {};
  const started = (request: Request) => {
    if (!request.isNavigationRequest() || request.frame() !== page.mainFrame())
      return;
    latest = request;
    wasDropped = undefined;
    count();
  };
  const failed = (request: Request) => {
    // `requestfailed` comes only with a failure.
    if (
      request !== latest ||
      request.failure()!.errorText !== "net::ERR_ABORTED"
    )
      return;
    wasDropped = true;
    setTimeout(() => {
      if (wasDropped) heard();
    }, REPLACED_LOAD_MS);
  };
  const loaded = () => {
    wasDropped = false;
    heard();
  };
  page.on("request", started);
  page.on("requestfailed", failed);
  page.on("domcontentloaded", loaded);
  return {
    /**
     * The load of a navigation still under way `ms` from now, or from its
     * start when that comes later: the browser can start one before Node
     * hears of it. Never resolves when none is.
     */
    overdue(ms: number) {
      return new Promise<{ loading: string }>((resolve) => {
        count = () => {
          overdueTimer ??= setTimeout(() => {
            overdueTimer = undefined;
            if (wasDropped === undefined) resolve({ loading: latest!.url() });
          }, ms);
        };
        if (latest && wasDropped === undefined) count();
      });
    },
    /** Whether it was dropped within `ms`: no when it committed or is still under way. */
    async dropped(ms: number) {
      if (wasDropped === undefined) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await new Promise<void>((resolve) => {
          heard = resolve;
          timer = setTimeout(resolve, ms);
        });
        // Or the timer keeps Node alive for the rest of `ms`.
        clearTimeout(timer);
      }
      return wasDropped === true;
    },
    stop() {
      clearTimeout(overdueTimer);
      page.off("request", started);
      page.off("requestfailed", failed);
      page.off("domcontentloaded", loaded);
    },
  };
}

/** Whether `error` is Playwright's for a binding named `binding` that the Page already has. */
function alreadyRegistered(error: unknown, binding: string): boolean {
  return (
    error instanceof Error &&
    error.message.includes(`Function "${binding}" has been already registered`)
  );
}

/** Whether `error` is Playwright's for a call whose context a navigation destroyed. */
function contextDestroyed(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes("Execution context was destroyed")
  );
}

function hostKey(): HostKey {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    ""
  );
}

const thisHost = createInPageHost();

/** The in-page module of the document `page` shows, as this host sees it. */
export function inPage(page: Page): InPage {
  return thisHost.inPage(page);
}

// Each runtime's selectors registry the engine is registered on.
const registered = new WeakSet<Selectors>();

/**
 * Registers the `ayme-ref` selector engine on a runtime's `selectors`,
 * Playwright Lite's or Playwright's, in the page's main world: `ayme-ref=e5`
 * then resolves through the document's in-page module, whichever host
 * captured it. Once per registry, before the pages that use it.
 *
 * Not Playwright's `aria-ref`: it resolves only the refs Playwright's own
 * latest snapshot minted, so a synthetic ref, or one for an element that
 * snapshot gave no ref, would find nothing. Playwright Lite calls the engine
 * as a function in the page's world, so a Content Security Policy that
 * forbids evaluation leaves it working.
 */
export async function registerAymeRef(selectors: Selectors): Promise<void> {
  if (registered.has(selectors)) return;
  registered.add(selectors);
  try {
    await selectors.register("ayme-ref", aymeRefEngine);
  } catch (error) {
    // Another copy of this module, such as a test's reloaded one, registered
    // it on the same registry, which keeps one engine under a name.
    if (
      !(error instanceof Error) ||
      !error.message.includes("selector engine has been already registered")
    ) {
      registered.delete(selectors);
      throw error;
    }
  }
}
