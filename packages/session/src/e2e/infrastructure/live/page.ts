// A tab in the shape of Playwright's `Page`, over ayme's own DevTools
// connection: only the members ayme's runtime and its Session's Tab Host
// use. The Page Objects never see it, since they get e2e's screen.
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";

import type { DevTools, DevToolsSession } from "./devtools";
import { callSource, fromWire, literal } from "./evaluate";
import type { FoundElements } from "./chromiumEngine";
import {
  ELEMENTS,
  READY_STATE,
  REMOVE_BOX,
  SCROLL_TO_REF,
  SHOW_BOX,
  TITLE,
} from "./pageScripts";

type Evaluated = {
  readonly result: { readonly value?: string };
  readonly exceptionDetails?: {
    readonly text: string;
    readonly exception?: { readonly description?: string };
  };
};
type Frame = {
  readonly id: string;
  readonly parentId?: string;
  readonly url: string;
  readonly urlFragment?: string;
};

/** A context that a navigation ended, in the words the runtime knows it by
 * from Playwright. */
const inPlaywrightsWords = (error: unknown): never => {
  if (
    error instanceof Error &&
    /navigated or closed|Cannot find context|context was destroyed/.test(
      error.message
    )
  )
    throw new Error("Execution context was destroyed", { cause: error });
  throw error;
};

export class TabPage extends EventEmitter {
  #url: string;
  #closed = false;
  readonly #frames = new Map<string, number>();

  private constructor(
    readonly targetId: string,
    private readonly devtools: DevTools,
    private readonly session: DevToolsSession,
    private readonly tabs: () => TabPage[],
    url: string
  ) {
    super();
    // Each subscription of the Session adds a listener.
    this.setMaxListeners(0);
    this.#url = url;
  }

  static async of(
    targetId: string,
    devtools: DevTools,
    tabs: () => TabPage[],
    url: string
  ): Promise<TabPage> {
    const session = await devtools.attach(targetId);
    const page = new TabPage(targetId, devtools, session, tabs, url);
    session.once("close", () => {
      page.#closed = true;
      page.emit("close", page);
    });
    session.on("Page.frameNavigated", ({ frame }: { frame: Frame }) => {
      if (frame.parentId === undefined)
        page.#url = frame.url + (frame.urlFragment ?? "");
    });
    session.on(
      "Page.navigatedWithinDocument",
      ({ frameId, url: now }: { frameId: string; url: string }) => {
        // A tab's main frame has the tab's own id.
        if (frameId === targetId) page.#url = now;
      }
    );
    session.on("Page.domContentEventFired", () =>
      page.emit("domcontentloaded", page)
    );
    session.on(
      "Page.javascriptDialogOpening",
      (dialog: { type: string; message: string; defaultPrompt?: string }) =>
        page.emit("dialog", {
          type: () => dialog.type,
          message: () => dialog.message,
          defaultValue: () => dialog.defaultPrompt ?? "",
        })
    );
    session.on("Runtime.executionContextsCleared", () => page.#frames.clear());
    session.on(
      "Runtime.executionContextCreated",
      ({
        context: { id, auxData },
      }: {
        context: {
          id: number;
          auxData?: { frameId?: string; isDefault?: boolean };
        };
      }) => {
        if (auxData?.isDefault && auxData.frameId !== undefined)
          page.#frames.set(auxData.frameId, id);
      }
    );
    // Neither is waited for: Chromium answers them for no tab that shows a
    // dialog, and what they turn on arrives once it closes.
    session
      .send("Page.enable")
      .then(() =>
        session.send<{ frameTree: { frame: Frame } }>("Page.getFrameTree")
      )
      // A popup is known before it shows its URL, and may show it before
      // this session hears of navigations.
      .then(({ frameTree: { frame } }) => {
        page.#url = frame.url + (frame.urlFragment ?? "");
      })
      .catch(() => {});
    session.send("Runtime.enable").catch(() => {});
    return page;
  }

  url = () => this.#url;
  isClosed = () => this.#closed;
  title = () => this.#run(callSource(TITLE, [])) as Promise<string>;

  context() {
    return {
      pages: () => this.tabs(),
      newCDPSession: (page: TabPage) => this.devtools.attach(page.targetId),
    };
  }

  evaluate(fn: (...args: never[]) => unknown, arg?: unknown): Promise<unknown> {
    return this.#run(callSource(String(fn), [literal(arg)]));
  }

  /** Evaluates `fn` with elements e2e's engine located, and `arg`. */
  evaluateOn(
    { frameId, registryIds }: FoundElements,
    fn: string,
    arg: unknown
  ): Promise<unknown> {
    const context =
      frameId === undefined || frameId === this.targetId
        ? undefined
        : this.#frames.get(frameId);
    return this.#run(
      callSource(fn, [`(${ELEMENTS})(${literal(registryIds)})`, literal(arg)]),
      context
    );
  }

  async #run(expression: string, contextId?: number): Promise<unknown> {
    const { result, exceptionDetails } = await this.session
      .send<Evaluated>("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
        ...(contextId === undefined ? {} : { contextId }),
      })
      .catch(inPlaywrightsWords);
    if (exceptionDetails)
      throw new Error(
        exceptionDetails.exception?.description ?? exceptionDetails.text
      );
    return fromWire(result.value);
  }

  /** As Playwright's: `name` is a function of every document of the tab. */
  async exposeFunction(
    name: string,
    hear: (...args: never[]) => unknown
  ): Promise<void> {
    const raw = `${name}_raw`;
    this.session.on(
      "Runtime.bindingCalled",
      ({ name: called, payload }: { name: string; payload: string }) => {
        if (called === raw)
          hear(...((fromWire(payload) as never[] | undefined) ?? []));
      }
    );
    const wrapper = `globalThis[${JSON.stringify(name)}] = async (...args) => globalThis[${JSON.stringify(raw)}](JSON.stringify(args));`;
    await this.session.send("Runtime.addBinding", { name: raw });
    await this.session.send("Page.addScriptToEvaluateOnNewDocument", {
      source: wrapper,
    });
    await this.session.send("Runtime.evaluate", { expression: wrapper });
  }

  /** The Tab Host makes one binding first, to sit out Playwright's own
   * setup of its context, which there is none of here. */
  exposeBinding = () => Promise.resolve({ dispose: () => Promise.resolve() });

  /** Until the document has finished parsing, the one state the runtime
   * asks for. */
  async waitForLoadState(): Promise<void> {
    const loaded = new Promise<void>((resolve) =>
      this.once("domcontentloaded", () => resolve())
    );
    if ((await this.#run(callSource(READY_STATE, []))) !== "loading") return;
    await loaded;
  }

  /** The element an `ayme-ref=` selector names, the only kind the runtime
   * asks its page for. */
  locator(selector: string) {
    const ref = selector.replace(/^ayme-ref=/, "");
    return {
      scrollIntoViewIfNeeded: () =>
        this.#run(callSource(SCROLL_TO_REF, [literal(ref)])),
      highlight: async ({
        style,
      }: {
        style: Record<string, string | number>;
      }) => {
        const id = `ayme-${randomBytes(6).toString("hex")}`;
        await this.#run(callSource(SHOW_BOX, [ref, id, style].map(literal)));
        return {
          dispose: async () => {
            await this.#run(callSource(REMOVE_BOX, [literal(id)]));
          },
        };
      },
    };
  }

  /** Shows `url` in the tab, once the navigation commits. */
  async goto(url: string): Promise<void> {
    const { errorText } = await this.session.send<{ errorText?: string }>(
      "Page.navigate",
      { url }
    );
    if (errorText !== undefined) throw new Error(`${errorText} at ${url}`);
  }
}
