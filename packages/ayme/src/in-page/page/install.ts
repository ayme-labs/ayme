// Stryker disable all
// The in-page module's page part: what runs in the document. The build turns
// this file and everything it imports into one self-contained function,
// `installInPage` (build/inPageModule.ts), which a host runs in the page:
// Playwright Lite calls it, real Playwright sends its source. Nothing here may
// rely on state outside that function.
import { captureAriaSnapshot } from "virtual:ayme-aria-snapshot";

import { checkFilter, EXCLUDED_SUBTREE_SELECTOR } from "../../shared";
import type {
  Capture,
  FilterCheck,
  FilterData,
  DocumentToken,
  ReachMeasurement,
} from "../../shared";
import {
  createActions,
  type Begun,
  type LoadStarted,
  type Settled,
} from "./actions";
import { watchActivity } from "./activity";
import { createElementKeys } from "./elementKeys";
import {
  ancestry,
  createRefWorld,
  type CaptureAsk,
  type ElementInputs,
} from "./capture";
import { createMatches, filterOf } from "./filter";
import { watchFullLoads, watchSameDocumentNavigations } from "./navigation";
import { createReach } from "./reach";
import { isRendered, labelOf } from "./visibility";
import { createRoots, type ProbeRequest, type RootState } from "./roots";

export type { Capture, DocumentToken, ReachMeasurement };
export type { CaptureAsk, ElementInputs } from "./capture";
export type { Begun, Settled } from "./actions";
export type { ProbeRequest, RootState } from "./roots";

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
  | { kind: "measured"; measurement: ReachMeasurement | "scroll" }
  | { kind: "gone" };

/** The one module of a document, under a well-known symbol on its global. */
export type Slot = {
  readonly version: string;
  readonly token: DocumentToken;
  readonly installedBy: HostKey;
  bind(host: HostKey, binding: string): Bound;
  /**
   * A capture of the document for `host`: its roots are the ones its latest
   * completed probe run found, and `inputs` say what it leaves out. `ask`
   * says what else it carries.
   */
  capture(host: HostKey, inputs?: ElementInputs, ask?: CaptureAsk): Capture;
  /** Checks a selector filter as a registration does, before a capture matches it. */
  check(host: HostKey, filter: { selector: string }): FilterCheck;
  /**
   * Keeps the elements a Locator filter of `host` matched, under `key`: the
   * filter data `{ matches: key }` reads them in `host`'s captures from now
   * on, until it hands that key's matches again or forgets the key.
   */
  match(host: HostKey, elements: readonly Element[], key: string): void;
  /** Drops the matches `host` handed under `keys`, which its filters name no more. */
  forget(host: HostKey, keys: readonly string[]): void;
  /**
   * Probes the Page Object Root the elements a Locator matched are, for
   * `host`, never scrolling or sending input. With a `round`, the probe
   * labels the root in `host`'s captures once the round ends.
   */
  probe(
    host: HostKey,
    elements: readonly Element[],
    request: ProbeRequest
  ): RootState;
  /** The Structural Ref of each of the elements, named where it has none. */
  mint(host: HostKey, elements: readonly Element[]): string[];
  /**
   * The ref of each of the elements an agent sees, and of the elements inside
   * it that an agent does not: those in an excluded subtree or that one of
   * the filters `leaveOut` keeps, outermost alone.
   */
  seen(
    host: HostKey,
    elements: readonly Element[],
    leaveOut: readonly FilterData[]
  ): { ref: string; leftOut: string[] }[];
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
  /** `host`'s probe run `round` completed: its roots are the ones captures place now. */
  endRound(host: HostKey, round: number): void;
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
   * The ref each of `refs` names its element by now, in the order given: a
   * ref a probe or a reach gave before a capture marked the element gives way
   * to the capture's. None for a ref whose element is no longer in the
   * document.
   */
  currentRefs(host: HostKey, refs: readonly string[]): (string | undefined)[];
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
  // The document's one ref world: its marks, counters and ref map.
  const refs = createRefWorld(captureAriaSnapshot);
  // Each Page Object Root's element by a key no rename retires.
  const elementKeys = createElementKeys(token);
  /**
   * The ref `element` has now, while it is in the document: one moved into
   * a frame's document stays connected, and is in this document no longer.
   */
  const refNow = (element: Element | undefined) =>
    element?.isConnected && element.ownerDocument === document
      ? refs.lastRefOf(element)
      : undefined;
  const reach = createReach();
  const roots = createRoots({ measure: reach.measure, nameOf: refs.nameOf });
  // Each host's Locator filters' matches, as it handed them last.
  const matches = createMatches();
  const capture = (
    host: HostKey,
    inputs?: ElementInputs,
    ask?: CaptureAsk
  ): Capture => ({
    document: token,
    url: location.href,
    ...refs.capture(
      // A document that is not HTML, such as an SVG image, has no body.
      document.body ?? document.documentElement,
      { ...inputs, ...roots.labelled(host), matched: matches.of(host) },
      ask
    ),
  });

  /** What an agent of `host` does not see: an excluded subtree's root, or an element one of `filters` keeps. */
  function leavingOut(host: HostKey, filters: readonly FilterData[]) {
    const kept = filters.map((data) => filterOf(data, matches.of(host)));
    return (element: Element) =>
      element.matches(EXCLUDED_SUBTREE_SELECTOR) ||
      kept.some((keeps) => keeps(element));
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
    capture,
    check: (_host: HostKey, filter: { selector: string }) =>
      checkFilter(filter, document.documentElement),
    match: (host: HostKey, elements: readonly Element[], key: string) =>
      matches.keep(host, key, elements),
    forget: (host: HostKey, keys: readonly string[]) =>
      matches.forget(host, keys),
    probe: (
      host: HostKey,
      elements: readonly Element[],
      request: ProbeRequest
    ) => roots.probe(host, elements, request),
    mint: (_host: HostKey, elements: readonly Element[]) =>
      elements.map(refs.nameOf),
    labels(
      host: HostKey,
      asked: readonly string[],
      leaveOut: readonly FilterData[]
    ) {
      const left = leavingOut(host, leaveOut);
      return asked.map((ref) => {
        const element = refs.elementOf(ref);
        return element?.isConnected &&
          isRendered(element) &&
          !ancestry(element).some(left)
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
      return elements
        .filter((element) => !ancestry(element).some(left))
        .map((element) => ({
          ref: refs.nameOf(element),
          leftOut: [...element.querySelectorAll("*")]
            .filter(
              (inside) =>
                left(inside) && !ancestry(inside.parentElement!).some(left)
            )
            .map(refs.nameOf),
        }));
    },
    names: (
      _host: HostKey,
      [element, ...others]: readonly Element[],
      ref: string
    ) =>
      element !== undefined && !others.length && refs.everNamed(element, ref),
    endRound: (host: HostKey, round: number) => roots.endRound(host, round),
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
        roots.forget(host);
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
    currentRefs: (_host: HostKey, asked: readonly string[]) =>
      asked.map(refs.currentRefOf),
    elementKeys: (_host: HostKey, asked: readonly string[]) =>
      asked.map((ref) => {
        const element = refs.elementEverNamed(ref);
        const now = refNow(element);
        return now === undefined
          ? undefined
          : { key: elementKeys.keyOf(element!), ref: now };
      }),
    keyedRefs: (_host: HostKey, keys: readonly string[]) =>
      keys.map((key) => refNow(elementKeys.elementOf(key))),
  });
}

/** A random token; `crypto.randomUUID` needs a secure context, this does not. */
function mintToken(): DocumentToken {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    ""
  ) as DocumentToken;
}
