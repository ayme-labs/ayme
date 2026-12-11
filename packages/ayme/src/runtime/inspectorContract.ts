import {
  type InspectorContract,
  type InspectorEvent,
  type InspectorHighlightLayer,
  type InspectorLook,
  type InspectorPageObject,
  type InspectorState,
  type PomDefinition,
  type ToolInfo,
} from "../shared";
import type { InspectorPublication, InspectorRun } from "../shared";
import type { Ayme } from "./runtime";

/** The part of a started session the contract reads. */
export type InspectorSession = Pick<Ayme, "tools" | "runs" | "webMCP">;

/** What the contract needs of the runtime around it, each behind a port. */
export type InspectorContractPorts = {
  /** The started session, if any. */
  started(): InspectorSession | undefined;
  /** Calls `listener` after a session starts or stops. */
  subscribeToStarted(listener: () => void): () => void;
  highlights: {
    set(layer: InspectorHighlightLayer, refs: readonly string[]): Promise<void>;
  };
  /** The registry's Page Objects and definitions, which change only when it does. */
  registry: {
    pageObjects(): readonly InspectorPageObject[];
    pomDefinitions(): readonly PomDefinition[];
    /** Calls `listener` when a Page Object is registered or unregistered. */
    subscribe(listener: () => void): () => void;
  };
  /** One look at the page, as plain data, but for its `interactionRefs`. */
  look(): Promise<Omit<InspectorLook, "interactionRefs">>;
  /**
   * The ref the element each of `keys` names has now, in the order given;
   * undefined for one whose element left the document, and for a key of
   * another document.
   */
  keyedRefs(keys: readonly string[]): Promise<(string | undefined)[]>;
  /** Asks for Demo Mode (or no longer) for the Inspector: it pauses and cues the actions. */
  demo(on: boolean): void;
  /** The definition text of `names`, or of every known one when none are given. */
  pomDefinitionText(names: readonly string[]): string;
};

const NO_SESSION: InspectorPublication = Object.freeze({
  state: "disposed",
  message: "No ayme runtime session has started.",
});
const NO_TOOLS: readonly ToolInfo[] = Object.freeze([]);
const NO_RUNS: readonly InspectorRun[] = Object.freeze([]);

/**
 * The Inspector contract over the runtime's started session: the same reads
 * `ayme.tools.list()` and the Run log give, as one plain-data state with a
 * revision that rises on each change, and the Inspector's commands. Nothing
 * here is serialized: inline, the Inspector calls it directly.
 */
export function createInspectorContract(
  ports: InspectorContractPorts
): InspectorContract {
  let revision = 0;
  let last: readonly unknown[] = [];
  let lastState: InspectorState | undefined;
  const observers = new Set<Parameters<InspectorContract["subscribe"]>[0]>();
  // The registry's read, kept until it changes so that its arrays keep their
  // identity, which the revision reads.
  let registry:
    | {
        pageObjects: readonly InspectorPageObject[];
        pomDefinitions: readonly PomDefinition[];
      }
    | undefined;
  const readRegistry = () =>
    (registry ??= {
      pageObjects: ports.registry.pageObjects(),
      pomDefinitions: ports.registry.pomDefinitions(),
    });
  /** The state now: the revision rises only when a part of it changed. */
  function read(): InspectorState {
    const session = ports.started();
    const tools = session ? session.tools.list() : NO_TOOLS;
    const publication = session?.webMCP.publicationStatus ?? NO_SESSION;
    const runs = session
      ? (session.runs.list() as readonly InspectorRun[])
      : NO_RUNS;
    const pomsRead = readRegistry();
    const parts = [session, tools, publication, runs, pomsRead];
    if (
      !lastState ||
      parts.length !== last.length ||
      parts.some((part, index) => part !== last[index])
    ) {
      last = parts;
      lastState = Object.freeze({
        revision: ++revision,
        tools,
        publication,
        runs,
        pageObjects: pomsRead.pageObjects,
        pomDefinitions: pomsRead.pomDefinitions,
      });
    }
    return lastState;
  }

  const emit = (event: InspectorEvent) => {
    for (const observer of [...observers])
      try {
        observer.onEvent(event);
      } catch (error) {
        observer.onError(
          error instanceof Error ? error : new Error(String(error))
        );
      }
  };
  const publish = () => {
    const before = lastState;
    const state = read();
    if (state !== before) emit({ type: "state", state });
  };

  // Followed from the start: the cache is dropped as soon as it is out of date.
  ports.registry.subscribe(() => {
    registry = undefined;
    publish();
  });

  // While anyone listens, follow the started session, across sessions.
  let unfollow = () => {};
  const followSession = () => {
    unfollow();
    const session = ports.started();
    if (!session) {
      unfollow = () => {};
      return;
    }
    const stops = [
      session.tools.subscribe(publish),
      session.runs.subscribe(publish),
      session.webMCP.subscribe(publish),
    ];
    unfollow = () => stops.forEach((stop) => stop());
  };
  let stopListening: (() => void) | undefined;
  const listen = () => {
    followSession();
    const stopStarted = ports.subscribeToStarted(() => {
      followSession();
      publish();
    });
    stopListening = () => {
      stopStarted();
      unfollow();
      unfollow = () => {};
    };
    // A state change between the last read and now is pushed at once.
    publish();
  };

  const answer = (extra: { error?: string } = {}) => ({
    state: read(),
    ...extra,
  });

  return {
    getState: async () => read(),
    subscribe(observer) {
      read();
      observers.add(observer);
      if (observers.size === 1) listen();
      return () => {
        if (!observers.delete(observer) || observers.size > 0) return;
        stopListening?.();
        stopListening = undefined;
      };
    },
    async runTool({ name, input, by }) {
      const session = ports.started();
      if (!session) return answer({ error: NO_SESSION.message });
      const options = by === undefined ? undefined : { by };
      try {
        await (
          session.tools.run as (
            name: string,
            input: unknown,
            options?: { by?: string }
          ) => Promise<unknown>
        )(name, input, options);
      } catch (error) {
        // The log records the failed Run, which the panel shows.
        return answer({
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return answer();
    },
    async highlight({ layer, refs }) {
      await ports.highlights.set(layer, refs);
      return answer();
    },
    async look() {
      const recorded = [
        ...new Set(
          (ports.started()?.runs.list() ?? []).flatMap(({ interactions }) =>
            interactions.flatMap(({ elementKey }) =>
              elementKey === undefined ? [] : [elementKey]
            )
          )
        ),
      ];
      const [look, now] = await Promise.all([
        ports.look(),
        ports.keyedRefs(recorded),
      ]);
      const interactionRefs: Record<string, string> = {};
      recorded.forEach((key, index) => {
        const current = now[index];
        if (current !== undefined) interactionRefs[key] = current;
      });
      return { ...look, interactionRefs };
    },
    async demo({ on }) {
      ports.demo(on);
      return answer();
    },
    async pomDefinitionText({ names = [] }) {
      return ports.pomDefinitionText(names);
    },
  };
}
