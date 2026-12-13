// The runtime session of a Node host over a real Playwright Page (ADR-0049):
// the same session code and adapters as the browser's, composed over the
// Page it was handed. Its stores are the Page's, so two pages in one process
// share nothing. It holds nothing of the browser: Playwright Lite, the
// document's globals and the Inspector's loaders stay with the browser
// runtime.
import type { Page, Selectors } from "@playwright/test";
import { inPage, registerAymeRef } from "../in-page";
import {
  pageStateOf,
  playwrightPageHost,
  providePageObjectProbeOf,
} from "../page-state/infrastructure";
import { pomRegistryOf } from "../page-objects/infrastructure";
import type {
  PageObjectConstructor,
  PageObjectIdSource,
} from "../page-objects/application";
import type { ElementFilter } from "../shared";
import type { ActionCalls } from "../runs/application";
import {
  createAymeOn,
  type Ayme,
  type PreparedOptions,
  type SessionTarget,
} from "./session";
import type { ToolSources } from "./publishedTools";
import { checkedIgnore } from "./checkedFilters";

export type { Ayme } from "./session";

/**
 * What a Node host creates a session with: the Playwright Page it drives, and
 * the options of the browser runtime that make sense without a document.
 */
export type PlaywrightAymeOptions = {
  /** The Playwright Page the session drives; its state is kept under this Page. */
  page: Page;
  /**
   * The elements an agent does not see, and everything under them: a CSS
   * selector, or a function called once with `page` when the session starts,
   * returning the Locator of them, which each capture resolves again.
   */
  ignore?: ElementFilter;
  /** Page Objects registered for the session's lifetime. */
  pageObjects?: readonly PageObjectConstructor[];
  /**
   * Where the Page Object ids of `page` come from, so that a Host that gives
   * one source to several Pages gives no id twice among them. Without one,
   * the page numbers its own. Read by the first session on `page`.
   */
  pageObjectIds?: PageObjectIdSource;
};

/**
 * What the internal entry's Node Host is created with: a session's options,
 * and what its Host decides about each Playwright call of a Page Object
 * Action's own code. Only a Session decides: it holds and refuses them at a
 * dialog nobody answered (ADR-0073).
 */
export type NodeHostOptions = PlaywrightAymeOptions & {
  actionCalls?: ActionCalls;
  /**
   * The folder of the project whose source the Page Objects were built
   * from. Only a Session gives one, because only its process maps a stack
   * to the source: a failure of Page Object Code then names the file and
   * line of the code that threw, relative to it.
   */
  projectDir?: string;
};

/**
 * A Node host's session: the runtime object of the browser, but its `start()`
 * checks the options' selectors in the page first, so it resolves with the
 * function that stops the session.
 */
export type PlaywrightAyme = Omit<Ayme, "start"> & {
  start(): Promise<() => void>;
};

/** The target each Node Host's session runs on, by the session's `tools`,
 * which a Node host's session object shares with the core one it spreads. */
export const nodeHostTargets = new WeakMap<object, SessionTarget>();

/**
 * A session over `options.page`; inert until started. `registerSelectors`
 * registers the `ayme-ref` engine on Playwright's `selectors`, once per
 * process, which the entry that holds the Playwright import hands in.
 */
function createPlaywrightAyme(
  options: NodeHostOptions,
  registerSelectors: () => Promise<void>
): PlaywrightAyme {
  const { page } = options;
  let prepared: PreparedOptions | undefined;
  const target = playwrightTarget(
    page,
    () => prepared!,
    options.pageObjectIds,
    options.actionCalls,
    options.projectDir
  );
  const core = createAymeOn(target, { pageObjects: options.pageObjects });
  nodeHostTargets.set(core.tools, target);
  return {
    ...core,
    async start() {
      await registerSelectors();
      prepared = await prepare(page, options);
      return core.start();
    },
  };
}

/**
 * A session over `options.page` on the Playwright whose `selectors` are
 * handed in: the one that drives the Page's browser, where it registers the
 * `ayme-ref` engine once.
 */
export function createNodeHost(
  options: NodeHostOptions,
  selectors: Selectors
): PlaywrightAyme {
  return createPlaywrightAyme(options, () => registerAymeRef(selectors));
}

/**
 * The filter registered, a selector checked in the page or a function called
 * with `page`.
 */
async function prepare(
  page: Page,
  options: PlaywrightAymeOptions
): Promise<PreparedOptions> {
  return {
    ignore: await checkedIgnore(
      (filter) => inPage(page).checkFilter(filter),
      page,
      options.ignore
    ),
  };
}

function playwrightTarget(
  page: Page,
  prepared: () => PreparedOptions,
  pageObjectIds: PageObjectIdSource | undefined,
  actionCalls: ActionCalls | undefined,
  projectDir: string | undefined
): SessionTarget {
  const host = playwrightPageHost(page);
  const pageState = () => pageStateOf(page, host);
  const registry = () =>
    pomRegistryOf(page, {
      pageStates: {
        providePageObjectProbe: (probe) =>
          providePageObjectProbeOf(page, probe),
      },
      pageObjectIds,
      projectDir,
    });
  const sources: ToolSources = {
    pomTools: () => registry().listRegisteredPomTools(),
  };
  return {
    kind: "playwright",
    projectDir,
    // The Page the host drives outlives each document it shows.
    outlivesFullLoads: true,
    key: () => page,
    rawPage: () => page,
    pageState,
    registry,
    toolSources: sources,
    claim: () => ({ dispose: registry().claim() }),
    prepare: () => prepared(),
    ...(actionCalls ? { actionCalls } : {}),
  };
}
