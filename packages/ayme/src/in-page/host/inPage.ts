import type { Locator, Page, Selectors } from "@playwright/test";
import {
  aymeRefEngine,
  callInPage,
  callOnInPage,
  installInPage,
} from "virtual:ayme-in-page";
import {
  selectorForRef,
  StructuralTree,
  SyntheticAriaRefFactory,
} from "@ayme-dev/core/structural-observation";

import { version as packageVersion } from "../../../package.json";
import {
  AymeError,
  contextDestroyed,
  RuntimeStateError,
  type ActionOutcome,
  type DocumentToken,
  type ElementSnapshot,
  type FilterCheck,
  type FilterData,
  type ReachMeasurement,
  type RootState,
  type SessionFilter,
} from "../../shared";
import type { CallName, CallResult } from "../page/call";
import type { CallOnName, CallOnResult } from "../page/callOn";
import type {
  Begun,
  Bound,
  ChangeState,
  HostKey,
  HostMessage,
  MeasuredReach,
  ProbedRoot,
  ReachAnswer,
  ReachRequest,
  Settled,
} from "../page/install";

export type { Bound, DocumentToken, HostKey } from "../page/install";
export type { ReachMeasurement, RootState } from "../../shared";

/**
 * How long a read waits for the snapshot of an element before it looks whether
 * the element is still there: Playwright waits for one that left between the
 * read's two calls, and a snapshot of a large one, or of many, takes long.
 */
const SNAPSHOT_TIMEOUTS_MS = [1_000, 5_000, 30_000];

const absent: MeasuredReach = { present: false, available: false };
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
  /** Checks a selector filter as a registration does: whether it parses in the page. */
  checkFilter(filter: { selector: string }): Promise<FilterCheck>;
  /**
   * Hands the module the elements `target` matches now, as this host's
   * matches of `key`: the filter data `{ matches: key }` names them from now
   * on, until it hands that key's matches again. One call into the page. The
   * elements of a Locator into a frame count as none: ayme reads the Page's
   * own document alone.
   */
  match(target: Locator, key: string): Promise<void>;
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
   * ADR-0062). A probe run of `watch` passes its `signal`, so what it finds
   * counts for that watch alone.
   */
  probe(root: Locator, signal?: AbortSignal): Promise<RootState>;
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
   * what a run it awaited failed with. Without a watch no run
   * is due.
   */
  probed(): Promise<void>;
  /**
   * The Structural Ref of each element `target` matches, one the module has
   * not named yet named now.
   */
  mint(target: Locator): Promise<string[]>;
  /**
   * Each element `target` matches, by its Structural Ref, with Playwright's
   * own aria snapshot of it, and of each element inside it an agent does not
   * see: one in an excluded subtree, that `ignored` matches, or in a Page
   * Object Root the latest probe run of `watch` found not to be on the page.
   * An element in one of those is no part of the answer.
   */
  snapshots(
    target: Locator,
    ignored?: SessionFilter
  ): Promise<ElementSnapshot[]>;
  /**
   * The label of the element each of `refs` names, for the Inspector: none
   * for one the page does not render, or that an agent does not see.
   */
  labels(
    refs: readonly string[],
    ignored?: SessionFilter
  ): Promise<(string | undefined)[]>;
  /**
   * The key of the element each of `refs` names, in the order given: like its
   * ref it names the element for as long as it lives, and unlike a ref never
   * an element of another document. Undefined once it left the document.
   */
  elementKeys(refs: readonly string[]): Promise<(string | undefined)[]>;
  /**
   * The ref of the element each of `keys` names, in the order given.
   * Undefined once it left the document, and for a key of another document.
   */
  keyedRefs(keys: readonly string[]): Promise<(string | undefined)[]>;
  /**
   * Whether `ref` names the one element `target` matches:
   * what tells that a root found earlier is still the root.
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
   * Answers at once when a full load starts. Never throws what `perform`
   * throws: that comes back as `threw`, once the page settled.
   *
   * It waits for nothing else, so an action's own waits are the only ones a
   * Page Object author reasons about: waiting for the screen an action
   * leads to belongs to whoever drives the browser. A Playwright-style wait
   * for the navigation or load an action started made every eval arm
   * several seconds slower, and the answers no better.
   */
  perform<T>(perform: () => T | Promise<T>): Promise<ActionOutcome<T>>;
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
          const loadStarted = new Promise<LoadStarted>((resolve) => {
            const told = loads.get(key);
            if (told) resolve(told);
            else loadListeners.set(key, resolve);
          });
          const settling = (async (): Promise<ActionOutcome<T>> => {
            let done:
              | { kind: "settled"; result: T }
              | { kind: "threw"; error: unknown };
            try {
              done = { kind: "settled", result: await perform() };
            } catch (error) {
              done = { kind: "threw", error };
            }
            const settled = await settle(document, action);
            if ("loading" in settled) return loading({ url: settled.loading });
            return { ...done, stable: settled.stable };
          })();
          try {
            return await Promise.race([settling, loadStarted.then(loading)]);
          } finally {
            loadListeners.delete(key);
            loads.delete(key);
            // A load answered first: the rest finishes on its own.
            settling.catch(() => {});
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

    /** Playwright's own aria snapshot of the element `ref` names; empty once it left. */
    async function snapshot(ref: string): Promise<string> {
      const element = page.locator(selectorForRef(ref));
      let failure: unknown;
      for (const timeout of SNAPSHOT_TIMEOUTS_MS)
        try {
          return await element.ariaSnapshot({ mode: "ai", timeout });
        } catch (error) {
          if ((await element.count()) === 0) return "";
          failure = error;
        }
      // Never empty for an element that is there: a read would say it is not.
      throw failure;
    }

    /**
     * The role and name of the element `ref` names as Playwright's snapshot
     * gives them, such as `dialog "Delete"`; none for a plain container.
     */
    async function roleAndName(ref: string): Promise<string | undefined> {
      const [line] = (await snapshot(ref)).split("\n", 1);
      if (!line) return undefined;
      const [node] = StructuralTree.fromAriaSnapshotYaml(
        line,
        new SyntheticAriaRefFactory()
      ).getRootNodes();
      if (!node || node.role === "generic") return undefined;
      // A snapshot has no line for a plain container: its first is that of
      // an element inside.
      const ofItsRole =
        node.role === "iframe"
          ? page.locator("iframe")
          : page.getByRole(node.role as Parameters<Page["getByRole"]>[0], {
              includeHidden: true,
            });
      const own = page.locator(selectorForRef(ref)).and(ofItsRole);
      if ((await own.count()) === 0) return undefined;
      return node.name
        ? `${node.role} ${JSON.stringify(node.name)}`
        : node.role;
    }

    // The latest probe run of each watch: what each element in the way is
    // named, by ref, since a dialog over a long list is in the way of every
    // row and each snapshot of a large one takes long; and the roots, by ref,
    // whether each is on the page. By watch, since the last run of a stopped
    // one can still be probing when the next watch runs.
    type ProbeRun = {
      named: Map<string, Promise<string | undefined>>;
      roots: Map<string, boolean>;
    };
    const runs = new WeakMap<AbortSignal, ProbeRun>();
    // Whether the module holds roots that are not on the page.
    let holdsAbsent = false;
    /** Hands the module the roots a run found, when it leaves or left some out for them. */
    async function handRoots(roots: ReadonlyMap<string, boolean>) {
      const refs = (present: boolean) =>
        [...roots].flatMap(([ref, is]) => (is === present ? [ref] : []));
      const absent = refs(false);
      if (absent.length === 0 && !holdsAbsent) return;
      holdsAbsent = absent.length > 0;
      await call<void>("foundRoots", [{ present: refs(true), absent }]);
    }

    /**
     * `measured` with what is in the way named as Playwright's snapshot
     * names it: by the first of its elements the snapshot gives a role.
     */
    async function named<T extends { inTheWay?: string[] }>(
      measured: T,
      names: ProbeRun["named"] = new Map()
    ): Promise<Omit<T, "inTheWay"> & { inTheWay?: string }> {
      const { inTheWay: elements = [], ...rest } = measured;
      for (const ref of elements) {
        const naming = names.get(ref) ?? roleAndName(ref);
        names.set(ref, naming);
        const inTheWay = await naming;
        if (inTheWay !== undefined) return { ...rest, inTheWay };
      }
      return rest;
    }

    /** `ignored` as the module takes it: a selector as it is, a Locator by the matches it has now. */
    async function leavingOut(
      ignored: SessionFilter | undefined
    ): Promise<FilterData[]> {
      if (!ignored) return [];
      if ("selector" in ignored) return [ignored];
      const key = "ignored";
      await inPage.match(ignored.locator, key);
      return [{ matches: key }];
    }

    const inPage: InPage = {
      bound,
      checkFilter: (filter) => call<FilterCheck>("check", [filter]),
      async match(target, key) {
        // A Locator into a frame matches in the frame's document, which
        // ayme does not read: its matches count as none.
        await callOn<void>(target, "match", key, () => undefined);
      },
      async begin() {
        const begun = await call<Begun>("begin", []);
        // Set: the call bound this host to the document it ran in.
        return action(begun, current!);
      },
      async measureReach(ref, { atCall = false } = {}) {
        const measure = (stage: ReachRequest["stage"]) =>
          call<ReachAnswer>("measure", [{ ref, stage }]);
        const answered = (answer: ReachAnswer): Promise<ReachMeasurement> =>
          named(
            answer.kind === "measured" && answer.measurement !== "scroll"
              ? answer.measurement
              : absent
          );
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
      async probe(root, signal) {
        const run = signal && runs.get(signal);
        const probed = await callOn<ProbedRoot>(
          root,
          "probe",
          undefined,
          () => ({ count: 0, present: false, available: false, framed: true })
        );
        const { ref, present } = probed;
        // An element that is the root of several is on the page for one of them.
        if (ref !== undefined)
          run?.roots.set(ref, present || run.roots.get(ref) === true);
        return named(probed, run?.named);
      },
      mint: (target) => callOn<string[]>(target, "mint"),
      async snapshots(target, ignored) {
        const leaveOut = await leavingOut(ignored);
        // A Locator that fails, such as one into a frame, resolves to nothing.
        const seen = await callOn<
          { ref: string; leftOut: string[]; kept: string[] }[]
        >(target, "seen", leaveOut).catch(() => []);
        return Promise.all(
          seen.map(async ({ ref, leftOut, kept }) => ({
            ref,
            yaml: await snapshot(ref),
            leftOut: await Promise.all(leftOut.map(snapshot)),
            kept: await Promise.all(kept.map(snapshot)),
          }))
        );
      },
      async labels(refs, ignored) {
        if (refs.length === 0) return [];
        return call<(string | undefined)[]>("labels", [
          refs,
          await leavingOut(ignored),
        ]);
      },
      async elementKeys(refs) {
        if (refs.length === 0) return [];
        return call<(string | undefined)[]>("elementKeys", [refs]);
      },
      async keyedRefs(keys) {
        if (keys.length === 0) return [];
        return call<(string | undefined)[]>("keyedRefs", [keys]);
      },
      names: (target, ref) => callOn<boolean>(target, "names", ref),
      watch(probe) {
        return watcher.start({
          async probe(signal) {
            const run: ProbeRun = { named: new Map(), roots: new Map() };
            runs.set(signal, run);
            await probe(signal);
            if (!signal.aborted) await handRoots(run.roots);
          },
          watching: (on) => call<ChangeState>("watch", [{ binding, on }]),
          changes: () => call<ChangeState>("changes", []),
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
        // Without a watch, only whether the page runs this module's version.
        if (!watcher.watches()) await call("changes", []);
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
    run.running = (async () => {
      try {
        run.began = await run.page.watching(true);
        note(run, run.began);
        await run.page.probe(run.signal);
      } finally {
        run.running = undefined;
        if (!run.signal.aborted && isDue(run)) schedule(run);
      }
    })();
    return run.running;
  }

  return {
    watches: () => watch !== undefined,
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

/** Whether `error` is Playwright's for a binding named `binding` that the Page already has. */
function alreadyRegistered(error: unknown, binding: string): boolean {
  return (
    error instanceof Error &&
    error.message.includes(`Function "${binding}" has been already registered`)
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
 * named it. Once per registry, before the pages that use it.
 *
 * Not Playwright's `aria-ref`: it resolves only the refs of the latest
 * snapshot anyone took of the page, and only elements that take a click.
 * Playwright Lite calls the engine as a function in the page's world, so a
 * Content Security Policy that forbids evaluation leaves it working.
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
