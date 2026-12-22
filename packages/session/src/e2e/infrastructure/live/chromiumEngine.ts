// The one place ayme reaches past e2e's public API. e2e tells which nodes a
// Locator matches, but not which elements of the page they are, and it
// follows only the tabs its own tabs opened. Its Chromium engine knows both,
// so ayme keeps a hold on the engine as e2e starts it and asks it. None of
// the members named here is promised to stay: each is one thing to ask e2e
// for before this could ship.

/** One tab of the engine. */
type EngineTab = {
  readonly page: { readonly targetId: string; isClosed(): boolean };
  readonly refs: {
    /** Where the element behind a located node is: its key in the registry
     * the engine keeps in the frame's document. */
    lookup(ref: object): {
      readonly frameId: string;
      readonly registryId: string;
    };
  };
};
type Binding = {
  readonly sessions: Map<string, string>;
  readonly browser: {
    readonly connection: {
      readonly root: { send(method: string, params: object): Promise<unknown> };
    };
  };
};
/** e2e's `ChromiumSurface`. */
type Engine = {
  initial: { readonly targetId: string } | undefined;
  openTabs(): readonly EngineTab[];
  idOf(tab: EngineTab): string;
  current(): Binding;
  sessionOf(binding: Binding, targetId: string): Promise<string>;
  setUpPage(
    binding: Binding,
    targetId: string,
    sessionId: string,
    options: { childSettleDeadline: number }
  ): Promise<EngineTab["page"]>;
  adopt(page: EngineTab["page"], opener: undefined, origin: string): EngineTab;
  publish(tab: EngineTab): void;
};

/** What e2e's `web()` returns, as far as ayme looks. */
type WebEngine = {
  start(...args: unknown[]): Promise<{
    launch(...args: unknown[]): Promise<unknown>;
  }>;
};

/** Where in the page the elements a Locator matches are. */
export type FoundElements = {
  readonly frameId: string | undefined;
  readonly registryIds: readonly string[];
};

export type EngineTabs = {
  /** e2e's id of the tab `targetId`, once it follows it. */
  screenOf(targetId: string): string | undefined;
  /** Makes e2e follow a tab as it stands. e2e itself would open a new one,
   * or blank the first, and leaves every other tab alone. */
  adopt(targetId: string): Promise<void>;
  /** The elements behind `nodes`, which e2e located on `screen`. */
  elements(
    screen: string | undefined,
    nodes: readonly { readonly ref: object }[]
  ): FoundElements;
};

/** `engine`, and the engine it starts once e2e has launched it. */
export function heldEngine<E>(engine: E): {
  readonly engine: E;
  tabs(): EngineTabs;
} {
  let held: Engine | undefined;
  const { start } = engine as unknown as WebEngine;
  const holding = {
    ...engine,
    start: async (...args: unknown[]) => {
      const runtime = await start.apply(engine, args);
      const launch = runtime.launch.bind(runtime);
      runtime.launch = async (...launched: unknown[]) => {
        const handle = await launch(...launched);
        held = handle as Engine;
        return handle;
      };
      return runtime;
    },
  };
  return { engine: holding as E, tabs: () => tabsOf(held!) };
}

const tabsOf = (engine: Engine): EngineTabs => ({
  screenOf(targetId) {
    const tab = engine
      .openTabs()
      .find(({ page }) => page.targetId === targetId && !page.isClosed());
    return tab && engine.idOf(tab);
  },
  async adopt(targetId) {
    const binding = engine.current();
    let sessionId: string;
    if (engine.initial?.targetId === targetId) {
      // Attached already, for e2e to blank at its first `app.open()`.
      sessionId = binding.sessions.get(targetId)!;
      engine.initial = undefined;
    } else {
      // e2e let go of the session it had on this tab.
      binding.sessions.delete(targetId);
      const attached = engine.sessionOf(binding, targetId);
      await binding.browser.connection.root.send("Target.attachToTarget", {
        targetId,
        flatten: true,
      });
      sessionId = await attached;
    }
    const page = await engine.setUpPage(binding, targetId, sessionId, {
      childSettleDeadline: 0,
    });
    engine.publish(engine.adopt(page, undefined, "attempt"));
  },
  elements(screen, nodes) {
    const tab = engine
      .openTabs()
      .find((open) => screen === undefined || engine.idOf(open) === screen);
    if (!tab) throw new Error("The tab has closed.");
    const homes = nodes.map(({ ref }) => tab.refs.lookup(ref));
    const frames = new Set(homes.map(({ frameId }) => frameId));
    if (frames.size > 1)
      throw new Error("The Locator matches elements of more than one frame.");
    return {
      frameId: homes[0]?.frameId,
      registryIds: homes.map(({ registryId }) => registryId),
    };
  },
});
