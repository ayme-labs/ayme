// The browser in the shape of Playwright's `Browser`, as far as the
// Session's Tab Host uses it, and the e2e screen each of its tabs has.
import { EventEmitter } from "node:events";

import type { EngineTabs } from "./chromiumEngine";
import type { DevTools } from "./devtools";
import { TabPage } from "./page";
import { handedScreen, internalsOf } from "./screen";

/** What ayme uses of the context e2e launched. */
export type E2EContext = {
  screens(): Promise<readonly E2EScreen[]>;
  onDialog(handler: () => Promise<void>): Promise<unknown>;
};
type E2EScreen = { locator(selector: string): object };

type TargetInfo = {
  readonly targetId: string;
  readonly type: string;
  readonly url: string;
  readonly openerId?: string;
};

// e2e follows a popup of a tab it follows itself, within moments.
const POPUP_WAIT_MS = 2000;

export type Tabs = {
  /** Playwright's `Browser`, as far as the Tab Host uses it. */
  readonly browser: unknown;
  /** The tabs open when ayme connected, once each is a page. */
  readonly ready: Promise<void>;
  pages(): readonly TabPage[];
  /** What the Page Objects on `page` are built on. */
  screenOf(page: TabPage): object;
};

export function followTabs(
  devtools: DevTools,
  context: E2EContext,
  engine: EngineTabs
): Tabs {
  const pages = new Map<string, TabPage>();
  const screens = new WeakMap<TabPage, object>();
  const events = new EventEmitter();
  events.setMaxListeners(0);

  const followed = async ({ targetId, openerId }: TargetInfo) => {
    if (openerId !== undefined && engine.screenOf(openerId) !== undefined) {
      const until = Date.now() + POPUP_WAIT_MS;
      while (engine.screenOf(targetId) === undefined && Date.now() < until)
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    if (engine.screenOf(targetId) === undefined) await engine.adopt(targetId);
    const id = engine.screenOf(targetId);
    // A Locator tells which screen it searches, which the screen does not.
    const screen = (await context.screens()).find(
      (open) => internalsOf(open.locator("html"))!.context.engine.screen === id
    );
    if (!screen) throw new Error("e2e has no screen for the tab.");
    return screen;
  };

  const add = async (target: TargetInfo) => {
    const page = await TabPage.of(
      target.targetId,
      devtools,
      () => [...pages.values()],
      target.url
    );
    page.once("close", () => pages.delete(target.targetId));
    const screen = await followed(target);
    screens.set(
      page,
      handedScreen(screen, (id, nodes, fn, arg) =>
        page.evaluateOn(engine.elements(id, nodes), fn, arg)
      )
    );
    if (page.isClosed()) return;
    pages.set(target.targetId, page);
    events.emit("page", page);
  };

  // One after the other: e2e tells its new tab by which one it just took.
  let adding = Promise.resolve();
  devtools.root.on(
    "Target.targetCreated",
    ({ targetInfo }: { targetInfo: TargetInfo }) => {
      if (targetInfo.type !== "page" || targetInfo.url.startsWith("devtools:"))
        return;
      adding = adding.then(() =>
        add(targetInfo).catch((error: unknown) =>
          console.error("ayme could not take a tab:", targetInfo.url, error)
        )
      );
    }
  );
  // Chromium tells of every target there is before it answers.
  const ready = devtools.root
    .send("Target.setDiscoverTargets", { discover: true })
    .then(() => adding);

  const only = {
    pages: () => [...pages.values()],
    on: (event: string, listener: () => void) => events.on(event, listener),
  };
  return {
    browser: { contexts: () => [only], on: () => {} },
    ready,
    pages: only.pages,
    screenOf: (page) => screens.get(page)!,
  };
}
