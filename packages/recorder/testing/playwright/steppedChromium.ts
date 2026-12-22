import { createContext, Script, type Context } from "node:vm";

/** One thing that can happen next. */
export type Step = { name: string; run: () => Promise<void> | void };

/** What the person does: an element of the page is named by its id, one of
 * the page's frame as `frame.<id>`. */
export type PersonInput =
  | { press: string; count?: number }
  | { release: true; count?: number }
  | { key: string };

/** What a page's button does: `leaves` goes away as it is pressed, `asks`
 * opens a dialog on its click, `link` loads a document on it. */
const BUTTONS = ["a", "b", "c", "leaves", "asks", "link", "after"];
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
  /** Fail the calls it has not answered, as once it is gone. */
  readonly pending = new Set<(cause: Error) => void>();
  gone = false;
  private readonly listeners = new Map<
    string,
    ((event: InPageEvent) => void)[]
  >();

  constructor(
    /** `main` or `frame`, numbered once it is not the first. */
    readonly name: string,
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

/**
 * A page of a running Chromium that does one step at a time: `steps` lists
 * what can happen next, and the test chooses. The page's scripts are the
 * real ones, run from their text in documents of its own, and `browser`
 * plays the part of Playwright's API that `stockBrowser` uses to attach. It
 * keeps the order Chromium keeps (what one connection carries, the calls
 * and the events sent to one thread, the timers of one thread) and no other,
 * so a test can go through the orders a real browser gives only now and then.
 *
 * It has no layout, no focus and no drawing, so the scripts that only draw
 * are left out.
 */
export class SteppedChromium {
  /** The person's clicks the browser made, by their element. */
  readonly clicksMade: string[] = [];
  readonly documents: Document[] = [];
  dialogsOpened = 0;
  navigations = 0;
  /** A press came while the mouse was down already, as when the person
   * presses while a click is passed on. */
  pressesOverlapped = false;

  private readonly pageThread = new Thread();
  private readonly frameThread: Thread;
  private readonly toNode: Step[] = [];
  private readonly bindings = new Map<string, Binding>();
  private readonly startScripts: [unknown, unknown][] = [];
  private readonly listeners = new Map<string, Listener[]>();
  private main: Document;
  private frame: Document | undefined;
  private answerDialog: (() => void) | undefined;
  private connected = true;
  private attaching = true;
  private pressedAt = 0;

  /** `frame`: whether the page has one, on the page's own thread or in a
   * process of its own. */
  constructor(frame?: "same process" | "own process") {
    this.frameThread = frame === "own process" ? new Thread() : this.pageThread;
    this.main = this.load("main");
    if (frame) this.frame = this.load("frame");
  }

  /** The recorder is on the page: from now on every call takes its step. */
  attached() {
    this.attaching = false;
  }
  /** The connection closes: what the page tells or answers reaches nobody. */
  disconnect() {
    this.connected = false;
    this.toNode.length = 0;
  }
  set frameHangs(hangs: boolean) {
    this.frameThread.hangs = hangs;
  }

  steps(): Step[] {
    const threads = new Set([this.pageThread, this.frameThread]);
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
      ...(this.answerDialog
        ? [{ name: "dialog answered", run: this.answerDialog }]
        : []),
    ];
  }

  /** The step of one input of the person's, unless its thread is busy. */
  person(input: PersonInput): Step[] {
    if ("key" in input)
      return this.personStep(`key ${input.key}`, this.pageThread, async () => {
        await this.key("keydown", input.key);
        await this.key("keyup", input.key);
      });
    const x = "press" in input ? this.placeOf(input.press) : this.pressedAt;
    const [document] = this.documentAt(x);
    return "press" in input
      ? this.personStep(`press ${input.press}`, document.thread, () => {
          this.pressedAt = x;
          return this.press(x, input.count);
        })
      : this.personStep("release", document.thread, async () => {
          const clicked = await this.release(x, input.count);
          if (clicked) this.clicksMade.push(clicked);
        });
  }

  /** The page's document goes, as when the person opens another address. */
  navigate(from = this.main) {
    this.navigations += 1;
    const isMain = from === this.main;
    const gone = isMain && this.frame ? [this.main, this.frame] : [from];
    for (const document of gone) {
      document.gone = true;
      document.thread.down = undefined;
      for (const fail of document.pending) fail(new Error("It navigated"));
    }
    if (isMain) {
      this.frame = undefined;
      this.main = this.load("main");
    } else this.frame = this.load("frame");
    const frame = this.frameOf(from);
    this.tellNode("navigated", () => {
      this.emit("request", {
        isNavigationRequest: () => true,
        frame: () => frame,
      });
      this.emit("framenavigated", frame);
    });
  }

  /** The id of an element as the tests name it. */
  idIn(document: Document, id: string) {
    return document.name.startsWith("frame") ? `frame.${id}` : id;
  }

  private personStep(name: string, thread: Thread, run: () => Promise<void>) {
    if (thread.busy || thread.hangs) return [];
    return firstOf([{ name, run }], thread);
  }

  private load(kind: "main" | "frame"): Document {
    const nth = this.documents.length;
    const document = new Document(
      nth < 2 && this.navigations === 0 ? kind : `${kind}${nth}`,
      kind === "main" ? this.pageThread : this.frameThread
    );
    this.documents.push(document);
    for (const [name, binding] of this.bindings)
      this.bind(document, name, binding);
    for (const [script, arg] of this.startScripts)
      evaluateIn(document.window, script, arg);
    return document;
  }

  private bind(document: Document, name: string, binding: Binding) {
    document.window[name] = (arg: unknown) => {
      const given = JSON.parse(JSON.stringify(arg ?? null)) as {
        kind?: string;
      } | null;
      this.tellNode(`told ${given?.kind ?? name}`, () =>
        binding({ page: this.page, frame: this.frameOf(document) }, given)
      );
    };
  }

  private tellNode(name: string, run: () => void) {
    if (this.connected) this.toNode.push({ name, run });
  }

  private emit(event: string, given: unknown) {
    for (const listener of this.listeners.get(event) ?? []) listener(given);
  }

  /** Sends the page a call, resolved once its answer is back. */
  private call(name: string, document: Document, work: () => unknown) {
    return new Promise((resolve, reject) => {
      if (!this.connected) return reject(new Error("It is closed"));
      const answer = (settled: () => void) =>
        this.tellNode(`answer ${name}`, settled);
      document.thread.calls.push({
        name,
        run: async () => {
          if (document.gone)
            return answer(() => reject(new Error("It navigated")));
          const fail = (cause: unknown) => answer(() => reject(cause as Error));
          document.pending.add(fail);
          void (async () => work())()
            .then((value) => answer(() => resolve(value)), fail)
            .finally(() => document.pending.delete(fail));
          await microtasks();
        },
      });
    });
  }

  /** Sends the browser an input, answered once the page handled it. */
  private send(name: string, thread: Thread, handle: () => Promise<unknown>) {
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

  private frameOf(document: Document) {
    return document.thread === this.frameThread &&
      document.name.startsWith("frame")
      ? this.innerFrame
      : this.mainFrame;
  }
  private documentAt(x: number): [Document, number] {
    return this.frame && x >= FRAME_AT
      ? [this.frame, x - FRAME_AT]
      : [this.main, x];
  }
  private placeOf(id: string) {
    const inFrame = id.startsWith("frame.");
    const at = BUTTONS.indexOf(id.replace("frame.", ""));
    return (at + 1) * SPACING + (inFrame ? FRAME_AT : 0);
  }

  private async press(at: number, count = 1) {
    const [document, x] = this.documentAt(at);
    const { thread } = document;
    const on = document.under(x);
    if (thread.down) this.pressesOverlapped = true;
    thread.down = { on, in: document };
    await document.dispatch("pointerdown", on, { clientX: x, detail: 0 });
    await document.dispatch("mousedown", on, { clientX: x, detail: count });
  }
  /** The element the browser made a click on, if it did. */
  private async release(at: number, count = 1): Promise<string | undefined> {
    const [document, x] = this.documentAt(at);
    const { thread } = document;
    const over = document.under(x);
    const { down } = thread;
    thread.down = undefined;
    const fields = { clientX: x, detail: count };
    await document.dispatch("pointerup", over, { ...fields, detail: 0 });
    await document.dispatch("mouseup", over, fields);
    if (down?.in !== document || !down.on.attached) return undefined;
    const on = down.on === over ? over : document.body;
    const reached = await document.dispatch("click", on, fields);
    if (reached && on.id === "asks") await this.openDialog();
    if (reached && on.id === "link") this.navigate(document);
    if (count === 2) await document.dispatch("dblclick", on, fields);
    return this.idIn(document, on.id);
  }
  private async key(type: string, key: string) {
    await this.main.dispatch(type, this.main.body, {
      key,
      code: key,
      isComposing: false,
    });
  }

  /** Resolves once the person answers: the page waits until then. */
  private openDialog() {
    this.dialogsOpened += 1;
    this.tellNode("dialog opens", () =>
      this.emit("Page.javascriptDialogOpening", {
        type: "confirm",
        message: "",
      })
    );
    return new Promise<void>((resolve) => {
      this.answerDialog = () => {
        this.answerDialog = undefined;
        this.tellNode("dialog closed", () =>
          this.emit("Page.javascriptDialogClosed", {
            result: false,
            userInput: "",
          })
        );
        resolve();
      };
    });
  }

  private readonly on = (event: string, listener: Listener) =>
    void this.listeners.set(event, [
      ...(this.listeners.get(event) ?? []),
      listener,
    ]);

  private playwrightFrame(current: () => Document, parent: unknown) {
    return {
      page: () => this.page,
      parentFrame: () => parent,
      url: () => "http://page/",
      evaluate: (code: unknown, arg?: unknown) => {
        const document = current();
        const called = typeof code === "function" ? code.name : "putBack";
        return this.call(`${called || "call"} ${document.name}`, document, () =>
          evaluateIn(document.window, code, arg)
        );
      },
      frameElement: async () => ({
        evaluate: () =>
          this.call("frame's place", this.main, () => ({ x: FRAME_AT, y: 0 })),
        dispose: async () => {},
      }),
    };
  }
  private readonly mainFrame = this.playwrightFrame(() => this.main, null);
  private readonly innerFrame = this.playwrightFrame(
    () => this.frame!,
    this.mainFrame
  );

  private mouseAt = 0;
  private readonly page = {
    context: (): unknown => this.context,
    on: this.on,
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
        return this.send("press", this.documentAt(x)[0].thread, () =>
          this.press(x, clickCount)
        );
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
        await this.send("keydown", this.pageThread, () =>
          this.key("keydown", key)
        );
        await this.send("keyup", this.pageThread, () => this.key("keyup", key));
      },
    },
  };

  private readonly session = {
    on: this.on,
    send: (method: string, params?: { expression: string }) =>
      method === "Runtime.evaluate"
        ? this.call("putBack behind dialog", this.main, () => {
            evaluateIn(this.main.window, params!.expression);
          })
        : new Promise<void>((resolve) =>
            this.tellNode(`answer ${method}`, resolve)
          ),
  };

  private readonly context = {
    pages: () => [this.page],
    on: () => {},
    newCDPSession: async () => this.session,
    _startRecording: async () => {},
    exposeBinding: async (name: string, binding: Binding) => {
      this.bindings.set(name, binding);
      for (const document of this.documents) this.bind(document, name, binding);
    },
    addInitScript: async (script: { name: string }, arg: unknown) => {
      if (ONLY_DRAW.has(script.name)) return;
      const add = () => void this.startScripts.push([script, arg]);
      if (this.attaching) add();
      else await this.call("new documents' start", this.main, add);
    },
  };

  /** What `connectOverCDP` gives the recorder. */
  readonly browser = { on: () => {}, contexts: () => [this.context] };
}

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
