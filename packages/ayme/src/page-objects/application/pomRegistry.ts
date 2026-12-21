import type { Locator } from "@playwright/test";
import type {
  PomComponentManifest,
  PomManifest,
  PomMemberObservation,
  ToolManifest,
  RegisteredPomTool,
} from "../../shared";
import { declaresRoot } from "../domain/rawPageObjectCode";
import { methodArguments, patternViolations } from "../domain/actionTool";
import {
  assertAvailable,
  unavailableError,
  type ActionResult,
  type PageStateCapture,
  type ToolAvailability,
} from "../../page-state/domain";
import { assertReachable } from "../../page-state/application";
import {
  asSentence,
  notJson,
  type JsonValue,
  RefResolutionError,
  refuseViolations,
  RuntimeStateError,
  ToolInputError,
} from "../../shared";
import {
  absenceRefusal,
  availabilityOf,
  combinedAvailability,
  type PomInstanceObservation,
} from "../domain/pomInstance";
import {
  componentsOf,
  type PageObjectObservation,
  type PomTargetSource,
  type RegisteredPomTarget,
} from "../domain/pomTree";
import { observePageObject, resolveTargets } from "./pomTreeWalk";
import { pomToolFacts } from "../domain/pomTools";
import {
  rootlessClassRefusals,
  sameNamedClassRefusal,
} from "../domain/pomClasses";
import {
  newObservationMessages,
  sameObservation,
} from "../domain/observationReport";
import {
  compiledRootDeclared,
  compiledManifestOf,
  type PageObjectConstructor,
} from "./compiledPoms";
import type { PageDriver } from "./pageDriver";
import {
  createPageObjectIds,
  type PageObjectIdSource,
  type PageObjectIds,
  type PageObjectRoot,
} from "./pageObjectIds";
import { readPageObjectTree as readTree } from "./pageObjectTree";
import type { PageObjectTreeRead } from "../domain/pageObjectTreeText";
import type { PageObjectDiagnostic } from "../domain/pageObjectCodeFailure";
import { parsePageObjectId, type PageObjectId } from "../domain/pageObjectId";
import {
  markFailedAfterFullLoad,
  markRefused,
  type RunContext,
} from "../../runs/application";

/**
 * Package-internal: a Page Object tool as the registry holds it. Its
 * `execute` runs it for a Run, whose context carries the cursor its Change
 * Record reads from and moves.
 */
export type CallerAwarePomTool = RegisteredPomTool & {
  execute(input: unknown, context: RunContext): Promise<ActionResult>;
  /**
   * This tool, judging its call by the observation of the page as it is
   * now, however a read of the page before the call changes it.
   */
  observedNow(): CallerAwarePomTool;
};

export type RegisteredPom = {
  id: string;
  instance: object;
  manifest: PomManifest;
  memberObservations: readonly PomMemberObservation[];
  /**
   * The paths from the page of the Page Object instances the last
   * observation found on the page: "" for the page itself, "archiveDialog"
   * or "items[1]" for a child. Empty until the first observation.
   */
  presentPaths: ReadonlySet<string>;
  /**
   * The paths from the page of the locator members the last observation
   * found resolving to their Page Object's root element, e.g. "container"
   * or "items[1].element": each is the root, not a child, so it is left out
   * of the member observations. Empty until the first observation.
   */
  rootMemberPaths: ReadonlySet<string>;
  tools: readonly RegisteredPomTool[];
};

export type RegisteredPomRoot = {
  mark: string;
  /** The Structural Ref the root's element has now. */
  ref: string;
};

type ObservedRegisteredPom = Omit<RegisteredPom, "tools"> & {
  pomClass: object;
  /**
   * Undefined until its first observation has run: a Page Object lists no
   * tools before then, so an agent is never told a tool's availability the
   * observation has not found yet (ADR-0062).
   */
  instances: readonly PomInstanceObservation[] | undefined;
  /** The locators the last observation found its members and roots holding. */
  targetSources: readonly PomTargetSource[];
  tools: readonly CallerAwarePomTool[];
};

/**
 * A rooted tool's instance, whether the tool would run on it and why not:
 * `id` is its Page Object id, which the tool takes, and `ref` the Structural
 * Ref its root's element has now.
 */
export type RootedToolInstance = {
  id: PageObjectId;
  ref: string;
} & ToolAvailability;

/**
 * What a runtime session adds to the registry of its page, which reads the
 * page by Structural Ref and Locator alone: how it tells the session's
 * captures to wait for the probe.
 */
export type PomPageStates = {
  /**
   * What the page's captures wait for before they read it, set while the
   * registry observes it; cleared when it stops.
   */
  providePageObjectProbe(probe: (() => Promise<void>) | undefined): void;
};

const noPageStates: PomPageStates = {
  providePageObjectProbe: () => {},
};

/**
 * Package-internal: a registry of the Page Objects on one page, which it
 * reads through `driver` and watches while any is registered. Its Page
 * Object ids come from `pageObjectIdSource` when its Host gives one, and
 * are numbered for this page alone otherwise.
 */
export function createPomRegistry(
  driver: PageDriver,
  pageStates: PomPageStates = noPageStates,
  pageObjectIdSource?: PageObjectIdSource,
  projectDir?: string
) {
  const registeredPoms = new Set<ObservedRegisteredPom>();
  // Registrations refused for a same-named class, in the order they were
  // made: each gets in once the registration it clashes with is disposed.
  const waitingPoms = new Set<ObservedRegisteredPom>();
  let refusedClasses = new Map<string, RuntimeStateError>();
  const subscribers = new Set<() => void>();
  // Inside `inOneChange`, which tells its subscribers once, at its end.
  let changing = 0;
  let changed = false;
  let stopWatchingPage: (() => void) | undefined;
  // The ids of this page's Page Objects, which outlive a registration: an id
  // is never given to another Page Object.
  const pageObjectIds = createPageObjectIds(driver, pageObjectIdSource);

  /**
   * Package-internal: unregisters every Page Object, as a runtime session
   * starts or ends.
   */
  function resetRegisteredPoms() {
    const hadRegistrations = registeredPoms.size > 0;
    registeredPoms.clear();
    waitingPoms.clear();
    refusedClasses.clear();
    stopObservingPage();
    if (hadRegistrations) notifySubscribers();
  }

  function registerPageObject<T extends object>(
    PomClass: PageObjectConstructor<T>,
    instance: T
  ) {
    const compiledPom = compiledManifestOf(PomClass);
    const registration: ObservedRegisteredPom = {
      id: compiledPom.className,
      pomClass: PomClass,
      instance,
      manifest: compiledPom,
      memberObservations: [],
      presentPaths: new Set(),
      rootMemberPaths: new Set(),
      instances: undefined,
      targetSources: [],
      tools: [],
    };
    // A clash between the app's own classes is logged rather than thrown, so
    // it does not take down the component, or the session start, that
    // registered the Page Object. It lists no tools until the clash is gone.
    const refusal = sameNamedClassRefusal(
      [...registeredPoms],
      PomClass,
      compiledPom
    );
    if (refusal) {
      console.error(refusal);
      waitingPoms.add(registration);
    } else {
      admitRegisteredPom(registration);
      notifySubscribers();
    }

    return {
      instance,
      dispose() {
        if (waitingPoms.delete(registration)) return;
        if (!registeredPoms.delete(registration)) return;
        if (registeredPoms.size === 0 && changing === 0) stopObservingPage();
        // Only leaving can clear a clash. A registration still refused is
        // not logged again.
        for (const waiting of waitingPoms)
          if (
            !sameNamedClassRefusal(
              [...registeredPoms],
              waiting.pomClass,
              waiting.manifest
            )
          ) {
            waitingPoms.delete(waiting);
            admitRegisteredPom(waiting);
          }
        refreshRegisteredTools();
        notifySubscribers();
      },
    };
  }

  function admitRegisteredPom(registration: ObservedRegisteredPom) {
    registeredPoms.add(registration);
    refreshRegisteredTools();
    if (!stopWatchingPage) startObservingPage();
    else driver.refresh();
  }

  /** Whether each class the registered Page Objects reach declares a root,
   * as the first of them that knows reaches it: what both its refusal and
   * its tools read. */
  function declaredRoots() {
    const roots = new Map<string, boolean>();
    for (const { pomClass, manifest } of registeredPoms)
      for (const node of [manifest, ...manifest.components]) {
        const root = roots.has(node.className)
          ? undefined
          : compiledRootDeclared(pomClass, node);
        if (root !== undefined) roots.set(node.className, root);
      }
    return roots;
  }

  function refreshRootlessRefusals(roots: ReadonlyMap<string, boolean>) {
    const manifests = [...registeredPoms].map(({ manifest }) => manifest);
    const next = rootlessClassRefusals(manifests, (className) =>
      roots.get(className)
    );
    for (const [className, error] of next)
      if (refusedClasses.get(className)?.message !== error.message)
        console.error(error);
    refusedClasses = next;
  }

  function startObservingPage() {
    stopWatchingPage = driver.watch(probeRegistrations);
    // A capture waits for the roots of a completed probe run.
    pageStates.providePageObjectProbe(probeRegisteredPomMembers);
  }

  function stopObservingPage() {
    stopWatchingPage?.();
    stopWatchingPage = undefined;
    pageStates.providePageObjectProbe(undefined);
  }

  /**
   * Package-internal: a probe run that began after this call, and the one in
   * progress before it: a page that never rests is read after at most one
   * more. A Page Object reads more than the page, so this probes although the
   * page has not changed.
   */
  function probeRegisteredPomMembers(): Promise<void> {
    driver.refresh();
    return driver.probed();
  }

  async function probeRegistrations(signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    // Each Page Object's observation is committed as it completes, so one
    // that is slow to read does not hold back the others' tools. The probe
    // ends only once every observation has, even when a subscriber throws,
    // so a later probe's observation is never overwritten by an older one.
    const settled = await Promise.allSettled(
      [...registeredPoms].map(async (registration) => {
        const observed = await observePageObject(
          driver,
          registration.instance,
          registration.manifest,
          projectDir
        );
        if (!signal.aborted && commitObservation(registration, observed))
          notifySubscribers();
      })
    );
    const failed = settled.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
  }

  /**
   * Keeps `registration`'s new observation, so a call acts on the instances
   * the last observation read, and logs what it found wrong that the last
   * one did not; whether it found anything new.
   */
  function commitObservation(
    registration: ObservedRegisteredPom,
    observation: PageObjectObservation
  ): boolean {
    if (!registeredPoms.has(registration)) return false;
    const last = {
      instances: registration.instances,
      memberObservations: registration.memberObservations,
    };
    for (const { level, text } of newObservationMessages(
      registration.id,
      last,
      observation
    ))
      console[level](text);
    const same = sameObservation(last, observation);
    const { memberObservations, instances, rootMemberPaths, targetSources } =
      observation;
    registration.memberObservations = memberObservations;
    registration.presentPaths = new Set(
      instances.flatMap((instance) => (instance.present ? [instance.path] : []))
    );
    registration.rootMemberPaths = rootMemberPaths;
    registration.targetSources = targetSources;
    registration.instances = instances;
    refreshRegisteredTools();
    return !same;
  }

  /** Refreshes the rootless refusals and the tools together, from one read
   * of the declared roots, since a class may register only after the Page
   * Object that reaches it was admitted, such as one imported lazily. */
  function refreshRegisteredTools() {
    const roots = declaredRoots();
    refreshRootlessRefusals(roots);
    const classes = new Map<
      string,
      {
        component: PomComponentManifest;
        owner: ObservedRegisteredPom;
        actions: Map<string, ToolManifest>;
      }
    >();
    for (const registration of registeredPoms) {
      registration.tools = [];
      for (const component of reachableClasses(registration.manifest)) {
        let entry = classes.get(component.className);
        if (!entry) {
          entry = { component, owner: registration, actions: new Map() };
          classes.set(component.className, entry);
        }
        for (const action of component.tools)
          entry.actions.set(action.toolName, action);
      }
    }
    for (const { component, owner, actions } of classes.values()) {
      const instance = instancesOf(component)[0]?.instance;
      const rooted =
        roots.get(component.className) ??
        (instance !== undefined && declaresRoot(instance.constructor));
      owner.tools = owner.tools.concat(
        [...actions.values()].map((action) =>
          createTool(
            driver,
            pomToolFacts(component.className, rooted, action),
            action,
            instancesOf,
            pageObjectIds,
            whyAbsent
          )
        )
      );
    }
  }

  function listRegisteredPoms(): RegisteredPom[] {
    return [...registeredPoms];
  }

  /**
   * Each present Page Object Root the registered Page Objects found, with
   * the mark its Page Object gives it and the Structural Ref its element has
   * now. A root that is not on the page has none.
   */
  async function listRegisteredPomRoots(): Promise<RegisteredPomRoot[]> {
    await probeRegisteredPomMembers();
    const found = [...registeredPoms].flatMap((registration) =>
      (registration.instances ?? []).flatMap(({ className, root, present }) =>
        present && root?.present && root.ref
          ? [{ mark: className, ref: root.ref }]
          : []
      )
    );
    const current = await driver.currentRefs(found.map(({ ref }) => ref));
    return found.flatMap(({ mark }, index) =>
      current[index] ? [{ mark, ref: current[index]! }] : []
    );
  }

  /**
   * Package-internal: the Page Object id of each Page Object `roots` name
   * by its class and the Structural Ref of its root, in the order given. A
   * Page Object read for the first time gets the next id; one whose
   * element is not on the page has none.
   */
  async function pageObjectIdsOf(
    roots: readonly PageObjectRoot[]
  ): Promise<(PageObjectId | undefined)[]> {
    return (await pageObjectIds.rootsOf(roots)).map((root) => root?.id);
  }

  /**
   * Package-internal: the Page Object Tree of the page now, after a probe
   * run that began after this call: each present Page Object, nested as
   * the models nest, with the Page Object id of each one with a root, and
   * its element children read from the capture `capture` takes after it,
   * which keeps the elements `keep` names as nodes of their own.
   */
  async function readPageObjectTree(
    capture: (keep: readonly string[]) => Promise<PageStateCapture>
  ): Promise<PageObjectTreeRead> {
    await probeRegisteredPomMembers();
    // Read before the capture, which may commit a newer observation, as the
    // failures are.
    const clashes = sameNamedClashes();
    const read = await readTree(
      driver,
      [...registeredPoms],
      pageObjectIds,
      capture
    );
    return { ...read, threw: [...read.threw, ...clashes] };
  }

  /**
   * The refusal of each registration waiting for a same-named class, as the
   * clash stands now. A registration waits only while it is refused.
   */
  function sameNamedClashes(): PageObjectDiagnostic[] {
    return [...waitingPoms].map(({ pomClass, manifest }) => ({
      diagnostic: sameNamedClassRefusal(
        [...registeredPoms],
        pomClass,
        manifest
      )!.message,
    }));
  }

  /**
   * Package-internal: every element the registered Page Objects' members
   * hold now, as its Structural Ref, one target per element and concrete
   * member path, in
   * registration and declaration order. The latest observation says which
   * locators those are, and each read resolves them again, so a change no
   * observation follows, such as a checked box or a focus move, shows too.
   * An observation runs first only when the page changed since the last
   * one, so a reader called on every render does not walk the tree again.
   * Paths through collections carry their item indices.
   */
  async function listRegisteredPomTargets(): Promise<RegisteredPomTarget[]> {
    await driver.probed();
    return resolveTargets(
      driver,
      [...registeredPoms].flatMap((registration) => registration.targetSources)
    );
  }

  /**
   * Package-internal: the sentence of the Page Object Code that threw, which
   * is why no Page Object of the class `className` is on the page; undefined
   * while it is simply absent.
   */
  function whyAbsent(className: string): string | undefined {
    return absenceRefusal(className, [...registeredPoms]);
  }

  /** Each distinct root of the tool's class, across all registrations. */
  function instancesOf(
    tool: Pick<RegisteredPomTool, "className">
  ): readonly PomInstanceObservation[] {
    const instances: PomInstanceObservation[] = [];
    const roots = new Set<string>();
    for (const registration of registeredPoms)
      for (const instance of registration.instances ?? []) {
        if (instance.className !== tool.className) continue;
        const ref = instance.root?.ref;
        if (ref && roots.has(ref)) continue;
        if (ref) roots.add(ref);
        instances.push(instance);
      }
    return instances;
  }

  /**
   * Package-internal: every registered Page Object tool, one per name, with
   * whether it is present, available now, and why not (ADR-0062). A tool is
   * present while its Page Object, or the component instance it acts on,
   * is; available while that Page Object is available and the action's
   * predicate, if it has one, holds. A rooted action stands for every
   * present instance: it is available while any instance is, and when none
   * is, its reason is the first present instance's.
   */
  function listRegisteredPomTools(): ({
    tool: CallerAwarePomTool;
  } & ToolAvailability)[] {
    return [...registeredPoms]
      .flatMap(({ tools }) => tools)
      .filter((tool) => !refusedClasses.has(tool.className))
      .map((tool) => ({
        tool,
        ...combinedAvailability(
          instancesOf(tool).map((instance) =>
            availabilityOf(instance, tool.methodName)
          )
        ),
      }));
  }

  /** Package-internal: why the tool `toolName` is not listed, when its class
   * is refused for declaring no root. */
  function refusalOf(toolName: string): RuntimeStateError | undefined {
    for (const { tools } of registeredPoms)
      for (const tool of tools)
        if (tool.name === toolName) return refusedClasses.get(tool.className);
    return undefined;
  }

  /**
   * Package-internal: the available Page Object tools, the ones a call can
   * run now, with the run that takes a caller.
   */
  function listAvailablePomTools(): CallerAwarePomTool[] {
    return listRegisteredPomTools().flatMap(({ tool, available }) =>
      available ? [tool] : []
    );
  }

  /**
   * Package-internal: the present instances each rooted tool acts on, by
   * tool name, marked as the page state marks them, each with whether
   * the tool would run on it now and why not. Root-less tools have no items.
   * Reads the page once the probe the page's changes made due has run, and
   * names each root by its Page Object id and the ref its element has now.
   */
  async function listRootedToolInstances(): Promise<
    Map<string, RootedToolInstance[]>
  > {
    await driver.probed();
    const rooted = listRegisteredPomTools().flatMap(({ tool }) =>
      tool.rooted
        ? [
            {
              tool,
              instances: rootedInstancesOf(instancesOf(tool), tool),
            },
          ]
        : []
    );
    const observed = rooted.flatMap(({ instances }) =>
      instances.map(({ className, instance }) => ({
        className,
        ref: instance.ref,
      }))
    );
    const current = await pageObjectIds.rootsOf(observed);
    let next = 0;
    return new Map(
      rooted.map(({ tool, instances }) => [
        tool.name,
        instances.flatMap(({ instance }) => {
          const root = current[next++];
          return root ? [{ ...instance, ...root }] : [];
        }),
      ])
    );
  }

  function subscribeToRegisteredPoms(subscriber: () => void) {
    subscribers.add(subscriber);
    return () => subscribers.delete(subscriber);
  }

  function notifySubscribers() {
    if (changing > 0) changed = true;
    else for (const subscriber of subscribers) subscriber();
  }

  /**
   * Package-internal: runs `change`, whose registrations and disposals the
   * subscribers hear of once, at its end, and over which the page stays
   * observed, as a rebuild replaces a Host's Page Objects.
   */
  function inOneChange(change: () => void) {
    changing += 1;
    try {
      change();
    } finally {
      changing -= 1;
      if (changing === 0) {
        if (registeredPoms.size === 0) stopObservingPage();
        if (changed) {
          changed = false;
          notifySubscribers();
        }
      }
    }
  }

  // The one runtime session that owns this registry.
  let owner: object | undefined;

  /**
   * Package-internal: makes the caller the registry's owner, with no Page
   * Object registered; the function it returns releases it. Throws while
   * another session owns it.
   */
  function claim(): () => void {
    if (owner)
      throw new RuntimeStateError(
        "The ayme runtime already has an active owner.",
        { code: "active-owner" }
      );
    resetRegisteredPoms();
    const mine = (owner = {});
    return () => {
      if (owner !== mine) return;
      resetRegisteredPoms();
      owner = undefined;
    };
  }

  return {
    claim,
    inOneChange,
    listAvailablePomTools,
    listRootedToolInstances,
    listRegisteredPomRoots,
    listRegisteredPomTargets,
    listRegisteredPomTools,
    listRegisteredPoms,
    pageObjectIdsOf,
    probeRegisteredPomMembers,
    readPageObjectTree,
    refusalOf,
    registerPageObject,
    resetRegisteredPoms,
    subscribeToRegisteredPoms,
    whyAbsent,
  };
}

/** A Page's Page Object registry. */
export type PomRegistry = ReturnType<typeof createPomRegistry>;

/**
 * The present items `tool` of `registration` goes through, as last observed,
 * each with the tool's verdict on it and the ref its root had in that
 * observation: what the Inspector lists and what a call on an item is
 * refused by.
 */
function rootedInstancesOf(
  instances: readonly PomInstanceObservation[],
  tool: RegisteredPomTool
): { className: string; instance: Omit<RootedToolInstance, "id"> }[] {
  return instances.flatMap((instance) => {
    const { root } = instance;
    return instance.present && root?.present && root.ref
      ? [
          {
            className: instance.className,
            instance: {
              ref: root.ref,
              ...availabilityOf(instance, tool.methodName),
            },
          },
        ]
      : [];
  });
}

export function reachableClasses(manifest: PomManifest) {
  // Only member edges list tools. Action return types alone create no instance.
  const components = componentsOf(manifest);
  const classes = new Map<string, PomComponentManifest>([
    [manifest.className, manifest],
  ]);
  const visit = (component: PomComponentManifest) => {
    for (const member of component.members) {
      if (member.kind !== "component" || classes.has(member.componentClassName))
        continue;
      const child = components.get(member.componentClassName);
      if (!child) continue;
      classes.set(child.className, child);
      visit(child);
    }
  };
  visit(manifest);
  return classes.values();
}

/** Runs a rooted instance by its Page Object id, or the sole root-less instance directly. */
function createTool(
  driver: PageDriver,
  facts: RegisteredPomTool,
  action: ToolManifest,
  instancesOf: (tool: RegisteredPomTool) => readonly PomInstanceObservation[],
  pageObjectIds: PageObjectIds,
  whyAbsent: (className: string) => string | undefined,
  observedBefore?: readonly PomInstanceObservation[]
): CallerAwarePomTool {
  /** What the call acts on, or why it is refused: nothing of its action has
   * run yet. */
  async function judge(input: unknown, context: RunContext) {
    let args = input;
    let targetName = tool.name;
    // The rule a defaulted pattern keeps beside the input schema.
    refuseViolations(
      tool.rooted
        ? patternViolations(
            action.parameters,
            (input as { args?: Record<string, unknown> }).args ?? {},
            "args"
          )
        : patternViolations(action.parameters, input as Record<string, unknown>)
    );
    const instances = observedBefore ?? instancesOf(tool);
    let observed: PomInstanceObservation | undefined = instances[0];
    if (tool.rooted) {
      const { id: given, args: actionArgs = {} } = input as {
        id?: unknown;
        args?: object;
      };
      args = actionArgs;
      const label = `call ${tool.name} on`;
      const id = givenPageObjectId(given);
      // A capture of the page as it is now, which the call is judged
      // against.
      await context.pageStateSession.look();
      const resolved = await pageObjectIds.rootOf(id);
      if (resolved === undefined)
        throw new RefResolutionError(
          pageObjectFailure(
            label,
            id,
            whyAbsent(tool.className) ?? "it is not on the page"
          )
        );
      // The id names a Page Object of one class: an instance of another
      // class rooted at the same element is not it.
      const ofItsClass = (list: readonly PomInstanceObservation[]) =>
        list.filter(({ className }) => className === resolved.className);
      const previous = await rootedAt(
        driver,
        ofItsClass(instances),
        resolved.ref
      );
      observed = await rootedAt(
        driver,
        ofItsClass(instancesOf(tool)),
        resolved.ref
      );
      // That capture may observe a replacement model. Keep the pre-call
      // verdict only for the same live instance.
      if (previous && (!observed || previous.instance === observed.instance))
        observed = previous;
      if (!observed)
        throw new RefResolutionError(
          pageObjectFailure(
            label,
            id,
            whyAbsent(tool.className) ??
              `it is not ${article(tool.className)} ${tool.className} on the page`
          )
        );
      targetName = `${tool.className} "${id}"`;
      assertAvailable(targetName, availabilityOf(observed, tool.methodName));
    }
    const target = await callTarget(driver, targetName, observed, whyAbsent);
    return { target, args, targetName };
  }
  const tool: CallerAwarePomTool = {
    ...facts,
    observedNow: () =>
      createTool(
        driver,
        facts,
        action,
        instancesOf,
        pageObjectIds,
        whyAbsent,
        instancesOf(tool)
      ),
    execute: async (input, context) => {
      const { target, args, targetName } = await judge(input, context).catch(
        (error: unknown) => {
          throw markRefused(error);
        }
      );
      return performPageObjectAction(
        driver,
        target,
        action,
        args,
        context,
        targetName
      );
    },
  };
  return tool;
}

/**
 * The Page Object id a rooted tool's input gives. Refused as wrong input
 * when it gives none, or one that is not written as an id.
 */
function givenPageObjectId(id: unknown): PageObjectId {
  if (id === undefined)
    throw new ToolInputError("Input property id is required.");
  const parsed = parsePageObjectId(id);
  if (parsed === undefined)
    throw new ToolInputError(
      `Input property id is not a Page Object id, written po<n>: ${JSON.stringify(id)}.`
    );
  return parsed;
}

const article = (name: string) => (/^[aeiou]/i.test(name) ? "an" : "a");

/** The message for a Page Object a call cannot run on, with the reason alone. */
function pageObjectFailure(
  label: string,
  id: PageObjectId,
  reason: string
): string {
  return asSentence(`Cannot ${label} Page Object "${id}": ${reason}`);
}

/**
 * The instance whose root's Locator resolves to the one element the Structural
 * Ref `ref` names, as the page driver checks now: what tells a ref from
 * another instance's, or from the root a Locator has moved on to.
 */
async function rootedAt(
  driver: PageDriver,
  instances: readonly PomInstanceObservation[],
  ref: string
): Promise<PomInstanceObservation | undefined> {
  for (const instance of instances)
    if (
      instance.rootLocator !== undefined &&
      instance.root?.ref &&
      (await driver.names(instance.rootLocator, ref))
    )
      return instance;
  return undefined;
}

/**
 * What a call of a Page Object Tool acts on: the live instance and, for a
 * rooted one, the Locator of its root, which the page driver resolves to one
 * element now.
 */
type CallTarget = {
  instance: object;
  root: { locator: Locator } | undefined;
};

/**
 * The target of a call of the tool `toolName` on `observed`, as the last
 * observation read it: the call runs no root predicate of its own. Refused
 * when the observation found no instance, or its own root has since left
 * the page or resolves to another element.
 */
async function callTarget(
  driver: PageDriver,
  toolName: string,
  observed: PomInstanceObservation | undefined,
  whyAbsent: (className: string) => string | undefined
): Promise<CallTarget> {
  const root = observed && (await heldRoot(driver, observed));
  if (!observed || root === false)
    throw unavailableError(toolName, {
      present: false,
      reason: observed && whyAbsent(observed.className),
    });
  return { instance: observed.instance, root };
}

/**
 * The root the observation found `observed` at, while it is still its
 * root: a root-less instance has none to lose (undefined); a rooted one
 * keeps it while its locator resolves to that one element. false once it is
 * lost.
 */
async function heldRoot(
  driver: PageDriver,
  observed: PomInstanceObservation
): Promise<CallTarget["root"] | false> {
  if (observed.rootLocator === undefined)
    return observed.root === undefined ? undefined : false;
  const ref = observed.root?.ref;
  if (!ref) return false;
  return (await driver.names(observed.rootLocator, ref))
    ? { locator: observed.rootLocator }
    : false;
}

/**
 * Performs a Page Object Action for a Run, on its Document. With a root, checks whether a click would
 * reach the root where the action would find it, as the Run's Reach
 * measures it (ADR-0062): the observation that listed the tool could not
 * tell for a root it had to scroll to.
 */
async function performPageObjectAction(
  driver: PageDriver,
  { instance, root }: CallTarget,
  tool: ToolManifest,
  args: unknown,
  { page, pageStateSession, reach, actionCalls }: RunContext,
  targetName: string
): Promise<ActionResult> {
  const method = Reflect.get(instance, tool.methodName);
  if (!isCallable(method))
    throw new RuntimeStateError(
      `POM method ${tool.methodName} is not callable.`
    );

  const parameters = methodArguments(
    tool.parameters,
    args as Record<string, unknown>
  );
  // The element a root observation reads: the first the locator matches.
  if (root)
    await assertReachable(
      reach,
      page,
      targetName,
      (await driver.refs(root.locator))[0]
    );
  let returned: Promise<unknown> = Promise.resolve(undefined);
  const result = await pageStateSession.runAction(() => {
    const act = (): unknown => method.apply(instance, parameters);
    const value = actionCalls ? actionCalls.run(act) : act();
    returned = Promise.resolve(value);
    return value;
  });
  // Stryker disable next-line ConditionalExpression: equivalent, without a load runAction has already thrown what the action threw.
  const loaded = result.loading !== undefined;
  // The Run lasts until the action returns, past a load it started, with
  // what it returns or throws, so the next Run on the page cannot act beside
  // it and what the action returns after the load still reaches its Caller.
  // ayme adds no time limit to a Run.
  const value = await returned.catch((error: unknown) => {
    throw loaded ? markFailedAfterFullLoad(error) : error;
  });
  return { ...result, ...shownResult(value, tool) };
}

/** What `value`, which `tool`'s action returned, puts in its answer: the
 * value as JSON, or why it is not there. */
function shownResult(
  value: unknown,
  { returnPoms }: ToolManifest
): Pick<ActionResult, "result" | "resultNotShown"> {
  if (value === undefined) return {};
  const found = notJson(value);
  if (!found) return { result: JSON.parse(JSON.stringify(value)) as JsonValue };
  // The tool's description names the Page Objects the action may return, and
  // the Page Object Tree shows them, so a reason would tell the agent nothing.
  if (returnPoms?.length && found.path === "") return {};
  const where = found.path && `a value whose ${found.path} is `;
  return {
    resultNotShown: `The action returned ${where}${found.what}, which is not a JSON value.`,
  };
}

function isCallable(value: unknown): value is (...args: unknown[]) => unknown {
  return typeof value === "function";
}
