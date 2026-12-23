import type { ProjectedStructuralNodeForest } from "@ayme-dev/core/structural-observation";

import type { Caller } from "./callers";
import type {
  JsonSchema,
  JsonValue,
  PomDefinition,
  PomManifest,
  PomMemberObservation,
  RegisteredPomTool,
} from "./contracts";

// The Inspector contract (ADR-0049): what the runtime tells the Inspector and
// what the Inspector asks of it, as plain data only. Refs, paths, JSON trees,
// manifests and revisions cross it; an `Element` or a `Locator` never does,
// so the same client works over a port in the page or a Session's channel.
// The shape follows a client of commands that answer canonical state, and
// state events that carry a revision.

/**
 * Where a tool comes from: a Page Object (Page Object Tool), the agent's own
 * tool (`page_objects`), or, in a Session's Inspector, the page's own WebMCP
 * registrations (`webmcp`).
 */
export type PublishedToolGroup = "pageObject" | "agent" | "webmcp";

/**
 * A published tool, for reading only, with two descriptions: what its
 * author wrote, and its Agent Description, the text an agent reads. They
 * differ only on a Page Object Tool, whose Agent Description adds the Page
 * Objects the page shows afterwards. A Page Object Tool that says nothing
 * beyond its name and schema has neither.
 */
export type PublishedToolInfo = Readonly<{
  name: string;
  authorDescription?: string;
  agentDescription?: string;
  /**
   * For a Page Object Tool: the other Page Objects its action may return,
   * which the page shows afterwards.
   */
  returnPoms?: readonly string[];
  inputSchema: JsonSchema;
  /**
   * Present on a Page Object Tool whose `@ayme.action` sets
   * `destructive: true`: its author says a call cannot be undone. A tool
   * without it may still be destructive.
   */
  destructive?: true;
  group: PublishedToolGroup;
  /** The declaring class of a Page Object Tool. */
  className?: string;
}>;

/**
 * A tool of the session, for reading only. `available` says whether a call
 * can run it now: a Page Object Tool is available while its Page Object (or
 * the component instance it acts on) is and its action's availability
 * predicate, if it has one, holds; every other tool always is. `reason`,
 * when the tool is unavailable and there is one, is its Availability Reason:
 * the runtime's, naming what a click would reach instead by its role and
 * name, or the predicate's string (ADR-0062).
 */
export type ToolInfo = PublishedToolInfo &
  Readonly<{ available: boolean; reason?: string }>;

/** One input a Run gave the page: what the Run log records of it. */
export type InspectorInteraction = Readonly<{
  operation: string;
  locator?: string;
  member?: string;
  value?: string;
}>;

/** A Run of the document's Run log, as the log lists it. */
export type InspectorRun = Readonly<
  {
    id: string;
    tool: string;
    input?: JsonValue;
    status: "running" | "succeeded" | "failed";
    result?: JsonValue;
    error?: string;
    changes?: string;
    cause?: string;
    /** Failed Runs only: why it failed, as the Session the Inspector
     * reaches the page through adds it under the error, such as that the
     * browser it attached to does not get the config's baseURL. */
    note?: string;
    startedAt: number;
    durationMs?: number;
    interactions: readonly InspectorInteraction[];
  } & ({ by: Caller; parent?: undefined } | { parent: string; by?: undefined })
>;

/**
 * A registered Page Object, as the Model and Page lenses read it: its
 * manifest, what its last observation found by path, and its tools as agents
 * read them. Its instance never crosses the contract.
 */
export type InspectorPageObject = Readonly<{
  id: string;
  manifest: PomManifest;
  memberObservations: readonly PomMemberObservation[];
  /** The paths of the instances the last observation found on the page. */
  presentPaths: readonly string[];
  /** The paths of the locator members that are the root element of their Page Object. */
  rootMemberPaths: readonly string[];
  /**
   * Why an instance the last observation found absent is, when its present
   * or root predicate threw: the failure's sentence without its path, by the
   * instance's path. Absent while none threw.
   */
  threw?: Readonly<Record<string, string>>;
  tools: readonly RegisteredPomTool[];
}>;

/**
 * A Page Object Root or member's locator, at its path, with the Structural Ref
 * of its element in the look when the page state holds it.
 */
export type InspectorTarget = Readonly<{
  path: string;
  locator: string;
  ref?: string;
}>;

/**
 * A rooted tool's item on the page, whether the tool would run on it and why
 * not: `id` is its Page Object id, which the tool takes, and `ref` the
 * Structural Ref of its root in the look, when the page state holds it.
 */
export type InspectorRootedInstance = Readonly<{
  id: string;
  ref?: string;
  available: boolean;
  reason?: string;
}>;

/**
 * What the Model and Page lenses read of one look at the page: the projected
 * Structural Page State (its refs are the page's), which the Inspector maps
 * its targets onto and never shows, and the refs of each Page Object member
 * and rooted tool's item. Plain data by ref and path: no element crosses it.
 */
export type InspectorLook = Readonly<{
  /** The projected page state the Inspector maps its targets onto. */
  projected: ProjectedStructuralNodeForest;
  /** Every Structural Ref of the page state, in tree order. */
  refs: readonly string[];
  /** Each registered Page Object member or root's locator, by path. */
  targets: readonly InspectorTarget[];
  /** The paths of the targets whose element each ref is, by ref. */
  targetsByRef: Readonly<Record<string, readonly string[]>>;
  /** Each rooted tool's items on the page, by tool name. */
  rootedInstances: Readonly<Record<string, readonly InspectorRootedInstance[]>>;
  /**
   * The ref each element a Run's Interaction recorded has now, by the
   * `elementKey` it recorded, for the elements still in the document.
   */
  interactionRefs: Readonly<Record<string, string>>;
}>;

/**
 * What the Runs and Tools lenses read, whole: the canonical state. Every
 * change makes a new state with a higher `revision`; a client never lets one
 * with a lower revision replace one it holds.
 */
export type InspectorState = Readonly<{
  revision: number;
  /**
   * The tools the Inspector can run, in the session's order: in the page,
   * every tool the session lists, `page_objects` first; on a Session, its
   * Page Object Tools alone.
   */
  tools: readonly ToolInfo[];
  /** The document's Run log, oldest first. */
  runs: readonly InspectorRun[];
  /** The registered Page Objects, whether or not they are on the page. */
  pageObjects: readonly InspectorPageObject[];
  /** The Page Object Model definitions, in their order. */
  pomDefinitions: readonly PomDefinition[];
}>;

/** What the runtime pushes: `state` carries the new canonical state. */
export type InspectorEvent = Readonly<{ type: "state"; state: InspectorState }>;

/** The two highlights: `hover` (dashed) and `pinned` (solid). */
export type InspectorHighlightLayer = "hover" | "pinned";

/** What a command answers: the canonical state after it. */
export type InspectorCommandResult = Readonly<{
  state: InspectorState;
  /** For `runTool`: why the Run failed, as the log records it. */
  error?: string;
}>;

export type InspectorObserver = Readonly<{
  onEvent(event: InspectorEvent): void;
  onError(error: Error): void;
}>;

/**
 * The contract: reads, commands and a subscription, all in plain data. The
 * runtime serves it; a client of it shows the Inspector's lenses.
 */
export type InspectorContract = Readonly<{
  getState(): Promise<InspectorState>;
  /** Pushes each new state, from now on. Returns what stops it. */
  subscribe(observer: InspectorObserver): () => void;
  /** Starts a Run of the tool `name` as the Caller `by` names. */
  runTool(request: {
    name: string;
    input?: JsonValue;
    by?: Caller;
  }): Promise<InspectorCommandResult>;
  /**
   * Makes `refs` the elements `layer` highlights on the page: the others it
   * showed end. An element both layers want shows the selection's.
   */
  highlight(request: {
    layer: InspectorHighlightLayer;
    refs: readonly string[];
  }): Promise<InspectorCommandResult>;
  /**
   * One look at the page: the Structural Page State and what the Model and
   * Page lenses map onto it.
   */
  look(): Promise<InspectorLook>;
  /**
   * The Page Object Model definitions for `names` (every known one when none
   * are given), as text. Captures no page state.
   */
  pomDefinitionText(request: { names?: readonly string[] }): Promise<string>;
}>;

/**
 * The state a client keeps after `incoming` arrives: the newer by revision,
 * and the one it holds when `incoming` is older or the same.
 */
export function mergeInspectorState(
  current: InspectorState | undefined,
  incoming: InspectorState
): InspectorState {
  return !current || incoming.revision > current.revision ? incoming : current;
}
