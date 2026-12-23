import { createContext, Script, type Context } from "node:vm";

/** One thing that can happen next. */
export type Step = { name: string; run: () => Promise<void> | void };

/** What the person does: an element of the page is named by its id, one of
 * the page's frame as `frame.<id>`, one of the tab as `tab.<id>`, and one of
 * the tab's frame as `tabframe.<id>`. */
export type PersonInput =
  | { press: string; count?: number }
  | { release: true; count?: number }
  | { key: string };

/** What a page's button does: `leaves` goes away as it is pressed, `asks`
 * opens a dialog on its click, `link` loads a document on it, `opens` opens
 * the tab. */
const BUTTONS = ["a", "b", "leaves", "asks", "link", "opens", "after"];
const SPACING = 20;
/** Where the frame's own left edge is on the page. */
const FRAME_AT = 1000;

type InPageEvent = {
  type: string;
  stopped: boolean;
  [field: string]: unknown;
};

class Button {
  readonly shadowRoot = null;
  readonly localName: string;
  readonly nodeName: string;
  attached = true;
  constructor(
    readonly id: string,
    readonly at: number,
    readonly parentElement: Button | null
  ) {
    this.localName = parentElement ? "button" : "body";
    this.nodeName = this.localName.toUpperCase();
  }
  get textContent() {
    return this.id;
  }
  getAttribute = () => null;
  hasAttribute = () => false;
  matches = () => this.localName === "button";
  getBoundingClientRect = () => ({ width: 10, height: 10 });
  getRootNode = () => ({});
  addEventListener() {}
  removeEventListener() {}
}

const compiled = new Map<string, Script>();

/** Runs a function in a document as Playwright does: from its text. */
function evaluateIn(window: Context, code: unknown, arg?: unknown): unknown {
  const given = arg === Infinity ? "Infinity" : (JSON.stringify(arg) ?? "");
  const text = typeof code === "string" ? code : `(${String(code)})(${given})`;
  if (!compiled.has(text)) compiled.set(text, new Script(text));
  return compiled.get(text)!.runInContext(window);
}

/** Lets everything a step let go on do so, before the next one. */
export async function settle() {
  for (let turn = 0; turn < 2; turn += 1)
    await new Promise((resolve) => setImmediate(resolve));
}
/** The same within one task of a page, as after each of its listeners. */
async function microtasks() {
  for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
}

/** What documents run on, one task at a time: the calls sent to them, the
 * events the browser was sent, and their timers, each in its own order. */
class Thread {
  readonly calls: Step[] = [];
  readonly input: Step[] = [];
  readonly timers: Step[] = [];
  readonly laterTimers: Step[] = [];
  /** A task a dialog holds back is still running. */
  busy = false;
  /** It carries out nothing until this is false again. */
  hangs = false;
  /** Where the mouse was pressed and not released yet. */
  down: { on: Button; in: Document } | undefined;
}

class Document {
  readonly window: Context;
  readonly body = new Button("body", -SPACING, null);
  readonly buttons = BUTTONS.map(
    (id, at) => new Button(id, (at + 1) * SPACING, this.body)
  );
  /** The events the page itself got. */
  readonly seen: string[] = [];
  /** The person's clicks the browser made on its buttons, in order: the
   * button, and whether the gate took the click. */
  readonly made: { id: string; taken: boolean }[] = [];
  /** The recorder was told that a click may be pressed here, and its press
   * has not come yet. */
  clickOnItsWay = false;
  /** Fail the calls it has not answered, as once it is gone. */
  readonly pending = new Set<(cause: Error) => void>();
  gone = false;
  private readonly listeners = new Map<
    string,
    ((event: InPageEvent) => void)[]
  >();

  constructor(
    /** `main`, `frame`, `tab` or `tabframe`, numbered once it is not the
     * first. */
    readonly name: string,
    readonly page: Page,
    readonly thread: Thread
  ) {
    const listeners = this.listeners;
    this.window = createContext({
      Element: Button,
      HTMLElement: Button,
      HTMLInputElement: class {},
      MutationObserver: class {
        observe() {}
        disconnect() {}
      },
      Event: class {},
      navigator: { platform: "MacIntel" },
      location: { href: "http://page/" },
      console: { debug: () => {} },
      getComputedStyle: () => ({ display: "block", visibility: "visible" }),
      setTimeout: (run: () => void, ms = 0) => {
        (ms === 0 ? thread.timers : thread.laterTimers).push({
          name: `timer ${name}`,
          run: () => (this.gone ? undefined : run()),
        });
      },
      addEventListener: (
        type: string,
        listener: (event: InPageEvent) => void
      ) => listeners.set(type, [...(listeners.get(type) ?? []), listener]),
      removeEventListener: () => {},
      document: {
        documentElement: this.body,
        body: { removeAttribute: () => {} },
        querySelector: () => null,
        querySelectorAll: () => [],
        getElementById: () => null,
        elementFromPoint: (x: number) => this.under(x),
        addEventListener: () => {},
      },
    });
    this.window["window"] = this.window;
  }

  under(x: number): Button {
    return (
      this.buttons.find(
        ({ at, attached }) => attached && Math.abs(at - x) < SPACING / 2
      ) ?? this.body
    );
  }

  /** Whether the page itself got the event: the gate took it otherwise. */
  async dispatch(
    type: string,
    on: Button,
    fields: Record<string, unknown> = {}
  ): Promise<boolean> {
    if (this.gone) return false;
    const event: InPageEvent = {
      type,
      stopped: false,
      isTrusted: true,
      button: 0,
      clientY: 5,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      composedPath: () => [on, this.body],
      stopImmediatePropagation: () => void (event.stopped = true),
      preventDefault: () => {},
      ...fields,
    };
    for (const listener of this.listeners.get(type) ?? []) {
      if (event.stopped) break;
      listener(event);
      await microtasks();
    }
    if (event.stopped) return false;
    this.seen.push(`${type} ${on.id}`);
    if (type === "mousedown" && on.id === "leaves") on.attached = false;
    return true;
  }
}

type Told = { page: unknown; frame: unknown };
type Binding = (source: Told, given: unknown) => void;
type Listener = (event: unknown) => void;
type StartScript = readonly [script: unknown, arg: unknown];

/** What tells its listeners of events, as Playwright's objects do. */
class Emitter {
  private readonly listeners = new Map<string, Listener[]>();
  readonly on = (event: string, listener: Listener) =>
    void this.listeners.set(event, [
      ...(this.listeners.get(event) ?? []),
      listener,
    ]);
  emit(event: string, given: unknown) {
    for (const listener of this.listeners.get(event) ?? []) listener(given);
  }
}

/** One page of the browser: its documents, its mouse and its dialog, and
 * the part of Playwright's API that stands for it. */
class Page {
  main: Document | undefined;
  frame: Document | undefined;
  answerDialog: (() => void) | undefined;
  /** A dialog the recorder knew of while it let go: what waited is dropped. */
  dialogCutIn = false;
  /** How many presses came while the mouse was down already, as when the
   * person presses while a click is passed on. */
  overlaps = 0;
  /** It loaded with what the recorder gives a document, and the connection
   * closed before Playwright told of it: nothing can put it back. */
  neverTold = false;
  /** What its documents start with. */
  startScripts: StartScript[] = [];
  readonly events = new Emitter();
  readonly thread = new Thread();
  readonly frameThread: Thread;
  private dialogKnown = false;
  private mouseAt = 0;
  private wentElsewhere = false;

  constructor(
    private readonly chromium: SteppedChromium,
    private readonly kind: "main" | "tab",
    private readonly frameIs?: "same process" | "own process"
  ) {
    this.frameThread = frameIs === "own process" ? new Thread() : this.thread;
  }

  load() {
    this.main = this.chromium.load(this.kind, this, this.thread);
    if (this.kind === "main" && this.frameToLoad) this.loadFrame();
  }

  /** Its frame is not there yet: a tab's loads in a step of its own. */
  get frameToLoad() {
    return !!this.main && !!this.frameIs && !this.frame && !this.wentElsewhere;
  }
  loadFrame() {
    const kind = this.kind === "tab" ? "tabframe" : "frame";
    this.frame = this.chromium.load(kind, this, this.frameThread);
    if (this.frameIs === "same process")
      this.main!.window[0] = this.frame.window;
    if (this.kind === "tab")
      this.chromium.tellNode("tab's frame opens", () =>
        this.events.emit("framenavigated", this.innerFrame)
      );
  }

  /** The page's document goes, with its frame. */
  navigate() {
    this.chromium.navigations += 1;
    for (const document of [this.main!, ...(this.frame ? [this.frame] : [])]) {
      document.gone = true;
      document.thread.down = undefined;
      if (document.clickOnItsWay) this.chromium.clicksOvertaken += 1;
      for (const fail of document.pending) fail(new Error("It navigated"));
    }
    this.frame = undefined;
    this.wentElsewhere = true;
    this.load();
    this.chromium.tellNode("navigated", () => {
      const frame = () => this.mainFrame;
      this.events.emit("request", { isNavigationRequest: () => true, frame });
      this.events.emit("framenavigated", this.mainFrame);
    });
  }

  /** The recorder begins to let go. */
  letGo() {
    this.dialogCutIn = this.dialogKnown;
  }

  documentAt(x: number): [Document, number] {
    return this.frame && x >= FRAME_AT
      ? [this.frame, x - FRAME_AT]
      : [this.main!, x];
  }

  async press(at: number, count = 1) {
    const [document, x] = this.documentAt(at);
    const { thread } = document;
    const on = document.under(x);
    if (thread.down) this.overlaps += 1;
    thread.down = { on, in: document };
    await document.dispatch("pointerdown", on, { clientX: x, detail: 0 });
    await document.dispatch("mousedown", on, { clientX: x, detail: count });
  }

  /** `click` hears of the click the browser made of it, if it made one. */
  async release(
    at: number,
    count = 1,
    click?: (document: Document, id: string, reached: boolean) => void
  ) {
    const [document, x] = this.documentAt(at);
    const { thread } = document;
    const over = document.under(x);
    const { down } = thread;
    thread.down = undefined;
    const fields = { clientX: x, detail: count };
    await document.dispatch("pointerup", over, { ...fields, detail: 0 });
    await document.dispatch("mouseup", over, fields);
    if (down?.in !== document || !down.on.attached) return;
    const on = down.on === over ? over : document.body;
    const reached = await document.dispatch("click", on, fields);
    click?.(document, on.id, reached);
    if (reached && on.id === "asks") await this.openDialog();
    if (reached && on.id === "link") this.navigate();
    if (reached && on.id === "opens") this.chromium.openTab();
    if (count === 2) await document.dispatch("dblclick", on, fields);
  }

  async key(type: string, key: string) {
    const { main } = this;
    await main!.dispatch(type, main!.body, {
      key,
      code: key,
      isComposing: false,
    });
  }

  /** Resolves once the person answers: the page waits until then. */
  private openDialog() {
    this.chromium.dialogsOpened += 1;
    const known = (open: boolean) => {
      this.dialogKnown = open;
      if (open && this.chromium.lettingGo) this.dialogCutIn = true;
    };
    this.chromium.tellNode("dialog opens", () => {
      known(true);
      this.events.emit("Page.javascriptDialogOpening", {
        type: "confirm",
        message: "",
      });
    });
    return new Promise<void>((resolve) => {
      this.answerDialog = () => {
        this.answerDialog = undefined;
        this.chromium.tellNode("dialog closed", () => {
          known(false);
          this.events.emit("Page.javascriptDialogClosed", {
            result: false,
            userInput: "",
          });
        });
        resolve();
      };
    });
  }

  private playwrightFrame(current: () => Document, parent: unknown) {
    return {
      page: () => this.api,
      parentFrame: () => parent,
      url: () => "http://page/",
      evaluate: (code: unknown, arg?: unknown) => {
        const document = current();
        const called = typeof code === "function" ? code.name : "putBack";
        return this.chromium.call(
          `${called || "call"} ${document.name}`,
          document,
          () => evaluateIn(document.window, code, arg)
        );
      },
      frameElement: async () => ({
        evaluate: () =>
          this.chromium.call("frame's place", this.main!, () => ({
            x: FRAME_AT,
            y: 0,
          })),
        dispose: async () => {},
      }),
    };
  }
  readonly mainFrame = this.playwrightFrame(() => this.main!, null);
  readonly innerFrame = this.playwrightFrame(() => this.frame!, this.mainFrame);

  private readonly send = (
    name: string,
    thread: Thread,
    handle: () => Promise<unknown>
  ) => this.chromium.send(name, thread, handle);

  readonly session = {
    on: this.events.on,
    send: (method: string, params?: { expression: string }) =>
      method === "Runtime.evaluate"
        ? this.chromium.call(
            `putBack behind dialog ${this.main!.name}`,
            this.main!,
            () => {
              evaluateIn(this.main!.window, params!.expression);
            }
          )
        : new Promise<void>((resolve) =>
            this.chromium.tellNode(`answer ${method}`, resolve)
          ),
  };

  /** Resolves once its thread took the script: a page that is busy keeps
   * whoever waits for it. */
  readonly addStartScript = (script: StartScript) =>
    this.chromium.call(`new documents' start ${this.kind}`, this, () => {
      this.startScripts.push(script);
    });

  readonly api = {
    context: (): unknown => this.chromium.context,
    addInitScript: (script: unknown, arg: unknown) =>
      this.addStartScript([script, arg]),
    on: this.events.on,
    off: () => {},
    url: () => "http://page/",
    isClosed: () => false,
    mainFrame: () => this.mainFrame,
    frames: () =>
      this.frame ? [this.mainFrame, this.innerFrame] : [this.mainFrame],
    mouse: {
      move: async (x: number) => void (this.mouseAt = x),
      down: ({ clickCount }: { clickCount: number }) => {
        const x = this.mouseAt;
        return this.send("press", this.documentAt(x)[0].thread, () => {
          for (const document of [this.main, this.frame])
            if (document) document.clickOnItsWay = false;
          return this.press(x, clickCount);
        });
      },
      up: ({ clickCount }: { clickCount: number }) => {
        const x = this.mouseAt;
        return this.send("release", this.documentAt(x)[0].thread, () =>
          this.release(x, clickCount)
        );
      },
    },
    keyboard: {
      press: async (key: string) => {
        await this.send("keydown", this.thread, () => this.key("keydown", key));
        await this.send("keyup", this.thread, () => this.key("keyup", key));
      },
    },
  };
}

/**
 * A running Chromium that does one step at a time: `steps` lists what can
 * happen next, and the test chooses. The page's scripts are the real ones,
 * run from their text in documents of its own, and `browser` plays the part
 * of Playwright's API that `stockBrowser` uses to attach. It keeps the order
 * Chromium keeps (what one connection carries, the calls and the events sent
 * to one thread, the timers of one thread) and no other, so a test can go
 * through the orders a real browser gives only now and then.
 *
 * It opens on one page, which can open one tab. Playwright tells of a tab
 * once its address answers, and gives no start script to one it has not told
 * of: a script added meanwhile never runs there. It gives one to a page after
 * the other, so a page that is busy keeps the next from it.
 *
 * It has no layout, no focus, no drawing, no part of Playwright's recorder
 * and no way back to an earlier page, so the scripts that only draw are left
 * out.
 */
export class SteppedChromium {
  readonly documents: Document[] = [];
  readonly page: Page;
  tab: Page | undefined;
  dialogsOpened = 0;
  navigations = 0;
  /** The clicks a document the recorder had checked was gone before they
   * came: they go to the next one. */
  clicksOvertaken = 0;
  lettingGo = false;

  private readonly toNode: Step[] = [];
  private readonly bindings = new Map<string, Binding>();
  private readonly contextEvents = new Emitter();
  private connected = true;
  private attaching = true;
  private pressedAt: { page: Page; x: number };
  /** What a page that opens starts with. */
  private readonly startScripts: StartScript[] = [];

  /** `frame`: whether the page has one, on the page's own thread or in a
   * process of its own. `tabFrame`: whether the tab has one, on its own
   * thread, which loads after it. */
  constructor(
    frame?: "same process" | "own process",
    private readonly tabFrame = false
  ) {
    this.page = new Page(this, "main", frame);
    this.page.load();
    this.pressedAt = { page: this.page, x: 0 };
  }

  /** The recorder is on the page: from now on every call takes its step. */
  attached() {
    this.attaching = false;
  }
  /** The recorder begins to let go. */
  letGo() {
    this.lettingGo = true;
    for (const page of this.pages) page.letGo();
  }
  /** The connection closes: what a page tells or answers reaches nobody, and
   * a document that loads has nothing of the recorder's. */
  disconnect() {
    this.connected = false;
    this.toNode.length = 0;
    if (this.tab?.main && !this.told.has(this.tab)) this.tab.neverTold = true;
  }
  set frameHangs(hangs: boolean) {
    this.page.frameThread.hangs = hangs;
  }

  steps(): Step[] {
    const threads = new Set(
      this.pages.flatMap(({ thread, frameThread }) => [thread, frameThread])
    );
    return [
      ...firstOf(this.toNode),
      ...[...threads].flatMap((thread) =>
        thread.busy || thread.hangs
          ? []
          : [
              thread.calls,
              thread.input,
              thread.timers,
              thread.laterTimers,
            ].flatMap((lane) => firstOf(lane, thread))
      ),
      ...this.pages.flatMap(({ answerDialog }) =>
        answerDialog ? [{ name: "dialog answered", run: answerDialog }] : []
      ),
      ...(this.tab && !this.tab.main
        ? [{ name: "tab loads", run: () => this.loadTab(this.tab!) }]
        : []),
      ...(this.tab?.frameToLoad
        ? [{ name: "tab's frame loads", run: () => this.tab!.loadFrame() }]
        : []),
    ];
  }

  /** The step of one input of the person's, unless its thread is busy, or
   * its tab is not there yet. */
  person(input: PersonInput): Step[] {
    if ("key" in input)
      return this.personStep(`key ${input.key}`, this.page.thread, async () => {
        await this.page.key("keydown", input.key);
        await this.page.key("keyup", input.key);
      });
    const at = "press" in input ? this.placeOf(input.press) : this.pressedAt;
    if (!at?.page.main) return [];
    const { page, x } = at;
    const [{ thread }] = page.documentAt(x);
    return "press" in input
      ? this.personStep(`press ${input.press}`, thread, () => {
          this.pressedAt = at;
          return page.press(x, input.count);
        })
      : this.personStep("release", thread, () =>
          page.release(x, input.count, (document, id, reached) => {
            if (id !== "body") document.made.push({ id, taken: !reached });
          })
        );
  }

  /** An element as the tests name it. */
  nameOf(document: Document, id: string) {
    const kind = kindOf(document);
    return kind === "main" ? id : `${kind}.${id}`;
  }

  openTab() {
    if (this.tab) return;
    this.tab = new Page(
      this,
      "tab",
      this.tabFrame ? "same process" : undefined
    );
    this.tab.startScripts = [...this.startScripts];
  }
  private loadTab(tab: Page) {
    tab.load();
    this.tellNode("tab opens", () => {
      this.told.add(tab);
      this.contextEvents.emit("page", tab.api);
    });
  }
  /** The pages Playwright told of. */
  private readonly told = new Set<Page>();

  private get pages() {
    return [this.page, ...(this.tab ? [this.tab] : [])];
  }

  private personStep(name: string, thread: Thread, run: () => Promise<void>) {
    if (thread.busy || thread.hangs) return [];
    return firstOf([{ name, run }], thread);
  }

  load(
    kind: "main" | "frame" | "tab" | "tabframe",
    page: Page,
    thread: Thread
  ): Document {
    const nth = this.documents.filter((one) => kindOf(one) === kind).length;
    const document = new Document(
      nth === 0 ? kind : `${kind}${nth}`,
      page,
      thread
    );
    this.documents.push(document);
    if (!this.connected) return document;
    for (const [name, binding] of this.bindings)
      this.bind(document, name, binding);
    for (const [script, arg] of page.startScripts)
      evaluateIn(document.window, script, arg);
    return document;
  }

  private bind(document: Document, name: string, binding: Binding) {
    const { page } = document;
    document.window[name] = (arg: unknown) => {
      const given = JSON.parse(JSON.stringify(arg ?? null)) as {
        kind?: string;
      } | null;
      const frame = kindOf(document).endsWith("frame")
        ? page.innerFrame
        : page.mainFrame;
      this.tellNode(`told ${given?.kind ?? name}`, () =>
        binding({ page: page.api, frame }, given)
      );
    };
  }

  tellNode(name: string, run: () => void) {
    if (this.connected) this.toNode.push({ name, run });
  }

  /** Sends a document, or a page whichever its document, a call, resolved
   * once its answer is back. */
  call(name: string, to: Document | Page, work: () => unknown) {
    return new Promise<unknown>((resolve, reject) => {
      if (!this.connected) return reject(new Error("It is closed"));
      const answer = (settled: () => void) =>
        this.tellNode(`answer ${name}`, settled);
      const document = to instanceof Document ? to : undefined;
      to.thread.calls.push({
        name,
        run: async () => {
          if (document?.gone)
            return answer(() => reject(new Error("It navigated")));
          const fail = (cause: unknown) => answer(() => reject(cause as Error));
          document?.pending.add(fail);
          void (async () => work())()
            .then((value) => {
              if (name.startsWith("pressGate") && value === true)
                document!.clickOnItsWay = true;
              answer(() => resolve(value));
            }, fail)
            .finally(() => document?.pending.delete(fail));
          await microtasks();
        },
      });
    });
  }

  /** Sends the browser an input, answered once the page handled it. */
  send(name: string, thread: Thread, handle: () => Promise<unknown>) {
    return new Promise<void>((resolve, reject) => {
      if (!this.connected) return reject(new Error("It is closed"));
      thread.input.push({
        name: `sent ${name}`,
        run: async () => {
          await handle();
          this.tellNode(`answer sent ${name}`, resolve);
        },
      });
    });
  }

  /** Nothing, for an element of a tab that is not open. */
  private placeOf(name: string): { page: Page; x: number } | undefined {
    const [id, kind] = name.split(".").reverse() as [string, string?];
    const page = kind?.startsWith("tab") ? this.tab : this.page;
    const x = (BUTTONS.indexOf(id) + 1) * SPACING;
    if (kind === "tabframe" && !page?.frame) return;
    return page && { page, x: kind?.endsWith("frame") ? x + FRAME_AT : x };
  }

  readonly context = {
    pages: () => [this.page.api, ...[...this.told].map(({ api }) => api)],
    on: this.contextEvents.on,
    newCDPSession: async (of: unknown) =>
      this.pages.find(({ api }) => api === of)!.session,
    _startRecording: async () => {},
    exposeBinding: async (name: string, binding: Binding) => {
      this.bindings.set(name, binding);
      for (const document of this.documents) this.bind(document, name, binding);
    },
    addInitScript: async (script: { name: string }, arg: unknown) => {
      if (ONLY_DRAW.has(script.name)) return;
      this.startScripts.push([script, arg]);
      for (const page of [this.page, ...this.told])
        if (this.attaching) page.startScripts.push([script, arg]);
        else await page.addStartScript([script, arg]);
    },
  };

  /** What `connectOverCDP` gives the recorder. */
  readonly browser = { on: () => {}, contexts: () => [this.context] };
}

const kindOf = ({ name }: Document) => /^[a-z]+/.exec(name)![0];

const ONLY_DRAW = new Set([
  "hidePlaywrightOverlay",
  "keepCursorsAsTheyAre",
  "installActivityWatch",
]);

/** The first step of a lane, which keeps its order. A thread stays busy
 * until the task is over, which one that opened a dialog is only once the
 * person answered. */
function firstOf(lane: Step[], thread?: Thread): Step[] {
  const [first] = lane;
  if (!first) return [];
  const run = () => {
    lane.shift();
    const ran = first.run();
    if (!thread) return;
    thread.busy = true;
    void Promise.resolve(ran).finally(() => (thread.busy = false));
  };
  return [{ name: first.name, run }];
}
