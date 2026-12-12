import { useSyncExternalStore } from "react";

import {
  inlineInspectorContract,
  mergeInspectorState,
  type Caller,
  type InspectorCommandResult,
  type InspectorContract,
  type InspectorHighlightLayer,
  type InspectorLook,
  type InspectorState,
  type JsonValue,
} from "@ayme-dev/ayme/inspector";

/** What the client holds before the transport has answered: nothing, at revision 0. */
export const emptyInspectorState: InspectorState = Object.freeze({
  revision: 0,
  tools: Object.freeze([]),
  publication: Object.freeze({
    state: "disposed",
    message: "No ayme runtime session has started.",
  }),
  runs: Object.freeze([]),
  pageObjects: Object.freeze([]),
  pomDefinitions: Object.freeze([]),
}) as InspectorState;

/**
 * The Inspector's client of the contract the runtime serves: it keeps the
 * newest state it has heard, tells its listeners when that changes, and
 * sends the Inspector's commands. The transport it is built on is the
 * contract itself: inline it is the runtime's own, called directly with no
 * serialization; a channel to a Session is another, for an Inspector in a
 * window of its own. The lenses do not know which they have, but for how
 * the page's changes reach them (`external`).
 */
export type InspectorClient = {
  /**
   * Whether the Inspector runs outside the page it shows, in a window of its
   * own: it hears no DOM events of that page, so it looks at it on a timer.
   */
  readonly external: boolean;
  /** The newest state held; the same object until it changes. */
  current(): InspectorState;
  /**
   * Calls `listener` after the held state changes. The transport is
   * followed while anyone listens.
   */
  subscribe(listener: () => void): () => void;
  runTool(request: {
    name: string;
    input?: JsonValue;
    by?: Caller;
  }): Promise<InspectorCommandResult>;
  /** One look at the page: the Structural Page State and what the lenses map onto it. */
  look(): Promise<InspectorLook>;
  /** Asks the runtime for Demo Mode (or withdraws the ask): it paces and cues its actions. */
  demo(on: boolean): Promise<void>;
  /** The Page Object Model definitions for `names`, or every known one, as text. */
  pomDefinitionText(names?: readonly string[]): Promise<string>;
  /** Makes `refs` the elements `layer` highlights on the page. */
  highlight(
    layer: InspectorHighlightLayer,
    refs: readonly string[]
  ): Promise<void>;
};

export function createInspectorClient(
  transport: InspectorContract,
  { external = false }: { external?: boolean } = {}
): InspectorClient {
  let held = emptyInspectorState;
  const listeners = new Set<() => void>();
  let stopTransport: (() => void) | undefined;

  const take = (incoming: InspectorState) => {
    const next = mergeInspectorState(held, incoming);
    if (next === held) return;
    held = next;
    for (const listener of [...listeners]) listener();
  };

  const follow = () => {
    let following = true;
    const stop = transport.subscribe({
      onEvent(event) {
        if (event.type === "state") take(event.state);
      },
      onError: (error) => console.warn(error.message),
    });
    // The state now, which a listener that came late has not been pushed.
    void transport
      .getState()
      .then((state) => following && take(state))
      .catch((error: unknown) =>
        console.warn(error instanceof Error ? error.message : String(error))
      );
    return () => {
      following = false;
      stop();
    };
  };

  return {
    external,
    current: () => held,
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) stopTransport = follow();
      return () => {
        if (!listeners.delete(listener) || listeners.size > 0) return;
        stopTransport?.();
        stopTransport = undefined;
      };
    },
    async runTool(request) {
      const result = await transport.runTool(request);
      take(result.state);
      return result;
    },
    look: () => transport.look(),
    async demo(on) {
      take((await transport.demo({ on })).state);
    },
    pomDefinitionText: (names = []) => transport.pomDefinitionText({ names }),
    async highlight(layer, refs) {
      take((await transport.highlight({ layer, refs })).state);
    },
  };
}

let client: InspectorClient | undefined;

/**
 * The document's Inspector client: over the inline transport, the runtime's
 * own contract called directly, unless another transport replaced it.
 */
export function inspectorClient(): InspectorClient {
  return (client ??= createInspectorClient(inlineInspectorContract()));
}

/**
 * Serves the document's client from `transport` instead of the runtime's own
 * contract: a Session's window, a panel fed by a port, or a test standing in
 * a session. Returns what puts back the client it replaced, if it is still
 * the one served.
 */
export function replaceInspectorTransport(
  transport: InspectorContract,
  options?: { external?: boolean }
) {
  const replaced = client;
  const served = createInspectorClient(transport, options);
  client = served;
  return () => {
    if (client === served) client = replaced;
  };
}

export function useInspectorState(
  source: InspectorClient = inspectorClient()
): InspectorState {
  return useSyncExternalStore(source.subscribe, source.current);
}
