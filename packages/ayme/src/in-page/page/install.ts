// Stryker disable all
// The in-page module's page part: what runs in the document. The build turns
// this file and everything it imports into one self-contained function,
// `installInPage` (build/inPageModule.ts), which a host runs in the page:
// Playwright Lite calls it, real Playwright sends its source. Nothing here may
// rely on state outside that function.
import { checkFilter, EXCLUDED_SUBTREE_SELECTOR } from "../../shared";
import type { FilterCheck, FilterData, DocumentToken } from "../../shared";
import {
  createActions,
  type Begun,
  type LoadStarted,
  type Settled,
} from "./actions";
import { watchActivity } from "./activity";
import { createElementKeys } from "./elementKeys";
import { ancestry, createRefWorld } from "./refs";
import { createMatches, filterOf } from "./filter";
import { watchFullLoads, watchSameDocumentNavigations } from "./navigation";
import { createReach, type MeasuredReach } from "./reach";
import { isRendered, labelOf } from "./visibility";
import { probeRoot, type ProbedRoot } from "./roots";

export type { DocumentToken, MeasuredReach, ProbedRoot };
export type { Begun, Settled } from "./actions";

/** One host, a side that drives the page through Playwright's Page. */
export type HostKey = string;

/** What a host learns when it binds: the document, and who installed its module. */
export type Bound = {
  document: DocumentToken;
  version: string;
  installedBy: HostKey;
  host: HostKey;
};

export type InstallArgument = {
  version: string;
  host: HostKey;
  /** The host's binding in this page, through which the module calls it. */
  binding: string;
};

export type InstallResult =
  | { kind: "bound"; bound: Bound; url: string }
  | { kind: "version"; found: string };

/**
 * What the module tells a bound host through its binding, with the
 * document's token: a full load that ended one of its actions, or, to a host
 * that watches, that the page may have changed, the `seq`th time.
 */
export type HostMessage = { kind: "change"; seq: number } | LoadStarted;

/** Where a document's changes stand: the document, and how many batches of them came. */
export type ChangeState = { document: DocumentToken; seq: number };

/** What a host asks of the module about the reach of the element a ref names. */
export type ReachRequest = {
  ref: string;
  /**
   * `current`: reach as the layout stands, for offering the element.
   * `before-scroll` and `after-scroll`: the two parts of reach at the call
   * that clicks it, around the call's own scroll.
   */
  stage: "current" | "before-scroll" | "after-scroll";
};

/** The module's answer to a `ReachRequest`; `gone` when the ref names no connected element. */
export type ReachAnswer =
  | { kind: "measured"; measurement: MeasuredReach | "scroll" }
  | { kind: "gone" };

/** Page Object Roots by ref, whether each is on the page. */
export type FoundRoots = {
  present: readonly string[];
  absent: readonly string[];
};

/** The one module of a document, under a well-known symbol on its global. */
export type Slot = {
  readonly version: string;
  readonly token: DocumentToken;
  readonly installedBy: HostKey;
  bind(host: HostKey, binding: string): Bound;
  /** Checks a selector filter as a registration does. */
  check(host: HostKey, filter: { selector: string }): FilterCheck;
  /**
   * Keeps the elements a Locator filter of `host` matched, under `key`: the
   * filter data `{ matches: key }` of `host` names them from now on, until
   * it hands that key's matches again.
   */
  match(host: HostKey, elements: readonly Element[], key: string): void;
  /** Probes the Page Object Root the elements a Locator matched are, never scrolling or sending input. */
  probe(host: HostKey, elements: readonly Element[]): ProbedRoot;
  /** The Structural Ref of each of the elements, named where it has none. */
  mint(host: HostKey, elements: readonly Element[]): string[];
  /**
   * The ref of each of the elements an agent sees, and of the elements inside
   * it that an agent does not, outermost alone: those in an excluded subtree,
   * that one of the filters `leaveOut` keeps, or in a Page Object Root that is
   * not on the page (ADR-0061). `kept` are the present roots in one of the
   * latter, such as a dialog the page shows over a closed sidebar it sits in.
   */
  seen(
    host: HostKey,
    elements: readonly Element[],
    leaveOut: readonly FilterData[]
  ): { ref: string; leftOut: string[]; kept: string[] }[];
  /** The Page Object Roots `host`'s latest probe run found, by ref: those on the page, and those that are not. */
  foundRoots(host: HostKey, roots: FoundRoots): void;
  /**
   * What the page renders of the element each of `refs` names, for the
   * Inspector: its label; none for one that is gone, not rendered, or that an
   * agent does not see.
   */
  labels(
    host: HostKey,
    refs: readonly string[],
    leaveOut: readonly FilterData[]
  ): (string | undefined)[];
  /** Whether `ref`, now or before, names the one element given. */
  names(host: HostKey, elements: readonly Element[], ref: string): boolean;
  /**
   * Whether `host` hears of changes through its binding, from now on, and
   * where the document's changes stand.
   */
  watch(host: HostKey, request: { binding: string; on: boolean }): ChangeState;
  changes(host: HostKey): ChangeState;
  /** Reach (ADR-0062) of the element a ref names, for a host that sends refs. */
  measure(host: HostKey, request: ReachRequest): ReachAnswer;
  /** Begins an action of `host`: arms the watch for a full load it starts. */
  begin(host: HostKey): Begun;
  /** The Settled Page after `host`'s `action`, or the load that ended it. */
  settle(host: HostKey, action: number): Promise<Settled>;
  /**
   * The key of the element each of `refs`, now or before, names, and the ref
   * it has now; none for one whose element is no longer in the document.
   */
  elementKeys(
    host: HostKey,
    refs: readonly string[]
  ): ({ key: string; ref: string } | undefined)[];
  /** The ref the element each of `keys` names has now; none once it left the document. */
  keyedRefs(host: HostKey, keys: readonly string[]): (string | undefined)[];
  /** The connected element under `root` that `ref` names: the `ayme-ref` engine's query. */
  queryRef(ref: string, root?: Node): Element[];
};

const slotKey = Symbol.for("ayme.inPage");

/**
 * Installs the document's in-page module, unless one is there already: then
 * it binds `host` to that one, of the same version, or answers the version it
 * found. A later host never installs, and nothing replaces the module.
 */
export function install({
  version,
  host,
  binding,
}: InstallArgument): InstallResult {
  const found = (globalThis as { [slotKey]?: Slot })[slotKey];
  if (found)
    return found.version === version
      ? { kind: "bound", bound: found.bind(host, binding), url: location.href }
      : { kind: "version", found: found.version };
  const slot = createSlot(version, host);
  // Neither writable nor configurable, so no other copy can replace it.
  Object.defineProperty(globalThis, slotKey, { value: slot });
  return {
    kind: "bound",
    bound: slot.bind(host, binding),
    url: location.href,
  };
}

function createSlot(version: string, installedBy: HostKey): Slot {
  const token = mintToken();
  // Each bound host's binding, through which the module calls it.
  const bindings = new Map<HostKey, string>();
  const refs = createRefWorld();
  // Each Page Object Root's element by a key no rename retires.
  const elementKeys = createElementKeys(token);
  const reach = createReach(refs.nameOf);
  // Each host's Locator filters' matches, as it handed them last.
  const matches = createMatches();
  /** What an agent of `host` does not see: an excluded subtree's root, or an element one of `filters` keeps. */
  function leavingOut(host: HostKey, filters: readonly FilterData[]) {
    const kept = filters.map((data) => filterOf(data, matches.of(host)));
    return (element: Element) =>
      element.matches(EXCLUDED_SUBTREE_SELECTOR) ||
      kept.some((keeps) => keeps(element));
  }

  // Each watching host's Page Object Roots, as its latest probe run found them.
  const foundRoots = new Map<
    HostKey,
    { present: Set<Element>; absent: Set<Element> }
  >();
  const noRoots = { present: new Set<Element>(), absent: new Set<Element>() };
  /** Whether an agent of `host` does not see an element: it is in one left out, or the nearest root around it is not on the page. */
  function unseen(host: HostKey, filters: readonly FilterData[]) {
    const left = leavingOut(host, filters);
    const { present, absent } = foundRoots.get(host) ?? noRoots;
    return (element: Element | undefined) => {
      if (!element) return false;
      const around = ancestry(element);
      const root = around.find((one) => present.has(one) || absent.has(one));
      return around.some(left) || (root !== undefined && absent.has(root));
    };
  }

  /** Tells `host` of `message`, if it is still bound and listening; answers when it has heard. */
  async function tell(host: HostKey, message: HostMessage): Promise<void> {
    const binding = bindings.get(host);
    const listener =
      binding && (globalThis as Record<string, unknown>)[binding];
    if (typeof listener !== "function") return;
    try {
      await listener(token, message);
    } catch {
      // A host that is gone hears nothing.
    }
  }

  // The hosts that hear of changes, and what each was last told.
  const watching = new Set<HostKey>();
  const told = new Map<HostKey, number>();
  const telling = new Set<HostKey>();
  // The batches of change so far: the page's activity, and its navigations.
  let seq = 0;
  let subscribed = false;
  const changed = () => {
    seq += 1;
    for (const host of watching) void tellChange(host);
  };
  /** Tells `host` of the changes so far, one call at a time, and again if more came meanwhile. */
  async function tellChange(host: HostKey): Promise<void> {
    if (telling.has(host) || told.get(host) === seq) return;
    told.set(host, seq);
    telling.add(host);
    await tell(host, { kind: "change", seq });
    telling.delete(host);
    if (watching.has(host)) void tellChange(host);
  }
  const stateOf = (): ChangeState => ({ document: token, seq });

  // The watchers are the document's own: a new document arms new ones.
  const activity = watchActivity(document);
  const actions = createActions({ activity, tell });
  watchSameDocumentNavigations(window, changed);
  watchFullLoads(window, actions.loadStarted);

  return Object.freeze({
    version,
    token,
    installedBy,
    bind(host: HostKey, binding: string): Bound {
      bindings.set(host, binding);
      return { document: token, version, installedBy, host };
    },
    check: (_host: HostKey, filter: { selector: string }) =>
      checkFilter(filter, document.documentElement),
    match: (host: HostKey, elements: readonly Element[], key: string) =>
      matches.keep(host, key, elements),
    probe: (_host: HostKey, elements: readonly Element[]) =>
      probeRoot(elements, { measure: reach.measure, nameOf: refs.nameOf }),
    mint: (_host: HostKey, elements: readonly Element[]) =>
      elements.map(refs.nameOf),
    labels(
      host: HostKey,
      asked: readonly string[],
      leaveOut: readonly FilterData[]
    ) {
      const isUnseen = unseen(host, leaveOut);
      return asked.map((ref) => {
        const element = refs.elementOf(ref);
        return element && isRendered(element) && !isUnseen(element)
          ? labelOf(element)
          : undefined;
      });
    },
    seen(
      host: HostKey,
      elements: readonly Element[],
      leaveOut: readonly FilterData[]
    ) {
      const left = leavingOut(host, leaveOut);
      const isUnseen = unseen(host, leaveOut);
      const { present, absent } = foundRoots.get(host) ?? noRoots;
      const around = (element: Element) => ancestry(element)[1];
      return elements
        .filter((element) => !isUnseen(element))
        .map((element) => {
          const within = (roots: Set<Element>) =>
            [...roots].filter((root) => ancestry(root).includes(element));
          const absentWithin = within(absent);
          const leftOut = new Set([
            ...[...element.querySelectorAll("*")].filter(left),
            ...absentWithin,
          ]);
          return {
            ref: refs.nameOf(element),
            leftOut: [...leftOut]
              .filter((one) => isUnseen(one) && !isUnseen(around(one)))
              .map(refs.nameOf),
            kept: (absentWithin.length > 0 ? within(present) : [])
              .filter((one) => !isUnseen(one) && isUnseen(around(one)))
              .map(refs.nameOf),
          };
        });
    },
    foundRoots(host: HostKey, { present, absent }: FoundRoots) {
      const elements = (asked: readonly string[]) =>
        new Set(asked.flatMap((ref) => refs.elementOf(ref) ?? []));
      foundRoots.set(host, {
        present: elements(present),
        absent: elements(absent),
      });
    },
    names: (
      _host: HostKey,
      [element, ...others]: readonly Element[],
      ref: string
    ) =>
      element !== undefined && !others.length && refs.nameOf(element) === ref,
    watch(host: HostKey, { binding, on }: { binding: string; on: boolean }) {
      if (on) {
        bindings.set(host, binding);
        watching.add(host);
        if (!subscribed) {
          subscribed = true;
          // A same-document navigation changes no DOM by itself, but a
          // presence predicate may read the URL: it counts above.
          activity.subscribe(changed);
        }
      } else {
        watching.delete(host);
        told.delete(host);
        foundRoots.delete(host);
      }
      return stateOf();
    },
    changes: stateOf,
    measure: (_host: HostKey, { ref, stage }: ReachRequest): ReachAnswer => {
      const element = refs.elementOf(ref);
      if (!element?.isConnected) return { kind: "gone" };
      return {
        kind: "measured",
        measurement:
          stage === "current"
            ? reach.measure(element)
            : stage === "before-scroll"
              ? reach.measureBeforeScroll(element)
              : reach.measureAfterScroll(element),
      };
    },
    begin: actions.begin,
    settle: actions.settle,
    queryRef: refs.queryRef,
    elementKeys: (_host: HostKey, asked: readonly string[]) =>
      asked.map((ref) => {
        const element = refs.elementOf(ref);
        return element && { key: elementKeys.keyOf(element), ref };
      }),
    keyedRefs: (_host: HostKey, keys: readonly string[]) =>
      keys.map((key) => {
        const element = elementKeys.elementOf(key);
        return element && refs.elementOf(refs.nameOf(element))
          ? refs.nameOf(element)
          : undefined;
      }),
  });
}

/** A random token; `crypto.randomUUID` needs a secure context, this does not. */
function mintToken(): DocumentToken {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    ""
  ) as DocumentToken;
}
