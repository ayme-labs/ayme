import {
  AriaRefSchema,
  MonotonicTimeMsSchema,
  SETTLED_PAGE_DEADLINE_MS,
  SETTLED_PAGE_QUIET_MS,
  waitForSettled,
  type PageActivitySource,
} from "@ayme-dev/core/structural-observation";
import {
  browser as getBrowser,
  browserUnavailable,
  placeInRange,
  projectPlaywright,
  SUPPORTED_PLAYWRIGHT,
  type BrowserRequest as BrowserToGet,
} from "@ayme-dev/browser";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer, Queue } from "effect";
import type {
  Browser,
  BrowserContext,
  BrowserContextOptions,
  CDPSession,
  ConsoleMessage,
  Frame,
  Locator,
  Page,
} from "playwright-core";

import type { RecordedDialog, ToolbarBinding } from "../../../contract";
import { RecordedBrowser } from "../../../session/application";
import {
  RecorderStartError,
  type BrowserRequest,
  type BrowserSignal,
  type DialogAnswer,
  type HeldInput,
  type InputId,
} from "../../../session/domain";
import {
  pictureRef,
  snapshotRef,
  type ElementLookup,
  type InteractionReport,
  type PageId,
  type SnapshotId,
} from "../../../timeline/domain";
import {
  askRecorderStateIfHeard,
  closeGate,
  fileNamesIn,
  frameContentOffset,
  letGateThrough,
  markCall,
  noLongerRecording,
  openGate,
  pressGate,
  pickedAmong,
  boxesIn,
  pickWithGate,
  releaseDocuments,
  removeOwnElements,
  setGate,
  stopGateAndWatch,
  watchActivity,
} from "../in-page/calls";
import {
  hidePlaywrightOverlay,
  keepCursorsAsTheyAre,
  type HighlightBox,
} from "../in-page/drawing";
import { startGate } from "../in-page/gate";
import { installActivityWatch } from "../in-page/watches";
import {
  letThroughUpTo,
  modifierMask,
  ownRefOf,
  type HeldByPage,
  type HeldClick,
  type PressByPage,
} from "../pageRules";
import {
  ancestorRefs,
  followPickingIn,
  highlightIn,
  installGate,
  installTargetWatch,
  startPickingIn,
} from "./pageFunctions";
import {
  playwrightRecorderOf,
  valuesOf,
  type PlaywrightAction,
} from "../playwrightRecorder";
import {
  attachAddressRule,
  isAttachAddress,
  notOnePageMessage,
} from "../attachAddress";
import { rangeText, recorderStartError } from "../startErrors";
import { reportLost, toldInPart, toldOfUnread } from "../unreadReports";
import { heldByPageIn, inputNoteIn, type InputNote } from "../pageValues";
import { storageStateIn } from "../storageFile";
import { snapshotCallIds } from "../traceCallIds";
import {
  heldClickOf,
  namedIn,
  reportedClick,
  reportTarget,
  sentOn,
  type AwaitedClick,
} from "../reportTarget";

/** Chromium launched by the project's own Playwright on a URL. */
type Launch = {
  readonly projectDir: string;
  readonly url: string;
  readonly headless: boolean;
  readonly debugPort: number | undefined;
  /** The page opens blank, and goes to `url` once Record holds inputs
   * back: the engine applies Record first, so that the recording and its
   * trace hold the first page load. */
  readonly startRecording?: boolean;
  /** The recorder window's address, opened as a second window of the
   * launched browser; none when no window is served. */
  readonly windowUrl?: string;
  readonly toolbar?: Toolbar;
  /** A storage state file, as Playwright writes it: the recorded context
   * starts with its cookies and local storage. */
  readonly loadStorage?: string;
  /** Where "saveStorage" writes the recorded context's storage state. */
  readonly saveStorage?: string;
};

/** A storage state, as a storage state file holds it. */
type StorageState = Exclude<
  NonNullable<BrowserContextOptions["storageState"]>,
  string
>;

/**
 * The storage state file to load, read before the browser opens, as
 * Playwright's own codegen reads it: one that cannot be read keeps the
 * recorder from starting.
 */
const loadedStorage = (file: string | undefined) =>
  file === undefined
    ? Effect.succeed(undefined)
    : Effect.tryPromise({
        try: async () =>
          storageStateIn(await readFile(file, "utf8")) as StorageState,
        catch: (cause) =>
          new RecorderStartError(
            "storage-unreadable",
            `The storage state in ${file} could not be read: ${cause instanceof Error ? cause.message : String(cause)}`
          ),
      });

/** A held input on its way to its page, and the first dialog the page
 * opened meanwhile, with the person's answer once they give it. */
type Passing = {
  readonly id: InputId;
  dialog?: Pick<RecordedDialog, "type" | "message">;
  answer?: Promise<DialogAnswer>;
  answered?: (answer: DialogAnswer) => void;
  /** The answer, once the first dialog closed: the person's only if the
   * passing on is answered or the page opens another dialog, as a page
   * closing with its dialog open closes it as Cancel does. */
  given?: DialogAnswer;
};

/** A Chromium that is already running, reached at the address of its
 * DevTools protocol. Its page is recorded as it is: never navigated. */
type Attach = {
  readonly projectDir: string;
  readonly cdpEndpoint: string;
  readonly toolbar?: Toolbar;
};

/**
 * The in-page toolbar, which every recorded document gets: its script, and
 * what answers the one page function it calls. The adapter carries the two
 * between the page and the engine and knows nothing else of the toolbar.
 */
type Toolbar = {
  readonly script: string;
  readonly answer: (message: unknown) => Promise<unknown>;
};

/**
 * The recorded browser on stock Playwright: Chromium, launched by the
 * project's own Playwright on a URL, or a running one it attaches to.
 * Closing the layer's scope closes a launched browser, and lets go of an
 * attached one, which stays open.
 */
export const stockBrowser = (
  options: Launch | Attach
): Layer.Layer<RecordedBrowser, RecorderStartError> =>
  Layer.effect(
    RecordedBrowser,
    Effect.gen(function* () {
      const attach = "cdpEndpoint" in options ? options : undefined;
      if (attach && !isAttachAddress(attach.cdpEndpoint))
        return yield* Effect.fail(
          new RecorderStartError(
            "browser-unavailable",
            attachAddressRule(attach.cdpEndpoint)
          )
        );
      const found = yield* projectPlaywright(options.projectDir).pipe(
        Effect.mapError(recorderStartError)
      );
      const { version } = found;
      const launch = attach ? undefined : (options as Launch);
      const storageState = yield* loadedStorage(launch?.loadStorage);
      const signals = yield* Queue.unbounded<BrowserSignal>();
      // Every dialog is the person's to answer, as in Playwright's own
      // recorder: what their answer did is what the recording shows.
      const request: BrowserToGet = attach
        ? { join: { cdp: attach.cdpEndpoint, leaveDialogsOpen: true } }
        : {
            open: {
              headed: !launch!.headless,
              debugPort: launch!.debugPort,
              leaveDialogsOpen: true,
            },
          };
      const unavailable = (cause: unknown) =>
        new RecorderStartError(
          "browser-unavailable",
          cause instanceof NotOnePage
            ? cause.message
            : browserUnavailable(request, cause).message
        );
      // Closing the layer's scope releases the browser: a launched one is
      // closed, and an attached one is let go.
      const { playwrightBrowser: browser } = yield* getBrowser(
        found,
        request
      ).pipe(Effect.mapError(recorderStartError));
      const recorded = yield* Effect.tryPromise({
        try: () =>
          openPage(
            browser,
            attach
              ? { attached: true }
              : {
                  url: launch!.url,
                  afterRecord: launch!.startRecording === true,
                  storageState,
                  saveStorage: launch!.saveStorage,
                },
            options.projectDir,
            (signal) => Queue.offerUnsafe(signals, signal),
            options.toolbar
          ),
        catch: (cause) =>
          cause instanceof NoPlaywrightRecorder
            ? new RecorderStartError(
                "playwright-recorder-not-found",
                `The recorder could not find Playwright's own recorder in Playwright ${version}, in ${options.projectDir}. It needs ${rangeText}.`
              )
            : unavailable(cause),
      });
      // The scope closes once the recorder is done, after any save.
      yield* Effect.addFinalizer(() => Effect.promise(recorded.release));
      // Before its connection closes, an attached browser is put back as
      // it was found: it stays open, in someone else's hands.
      if (attach)
        yield* Effect.addFinalizer(() => Effect.promise(recorded.letGo));
      else if ((options as Launch).windowUrl)
        openWindow(browser, (options as Launch).windowUrl!);
      return RecordedBrowser.of({
        signals,
        savesStorage: launch?.saveStorage !== undefined,
        ...(placeInRange(version) === "above"
          ? {
              playwright: {
                version,
                supportedUpTo: SUPPORTED_PLAYWRIGHT.lastVerified,
              },
            }
          : {}),
        // Handed over, never waited on: the answer is told as a signal, and
        // so is a request that broke while it was carried out. One for a
        // page that is gone is answered by nothing: the page's closing was
        // told.
        ask: (request) =>
          Effect.sync(() => {
            void recorded.carryOut(request).catch((cause: unknown) =>
              Queue.offerUnsafe(signals, {
                kind: "requestFailed",
                request,
                reason: cause instanceof Error ? cause.message : String(cause),
              })
            );
          }),
      });
    })
  );

/**
 * Opens the recorder window as a second window of a browser the recorder
 * launched: a page in a context of its own. The recorded context's page
 * hooks, Playwright's recorder and the trace are all that context's, so the
 * window is never recorded, snapshotted or traced, and its closing is no
 * page of the recording closing. It is a convenience: the address is
 * printed all the same, so a window that cannot open is no reason to stop.
 */
function openWindow(browser: Browser, url: string): void {
  void browser
    .newContext({ viewport: null })
    .then((context) => context.newPage())
    .then((page) => page.goto(url))
    .catch(() => {});
}

/** Removes a folder of the adapter's own, with all in it. One that cannot
 * be removed is left: it is no reason to lose the recording's outcome. */
const removeFolder = (folder: string) =>
  rm(folder, { recursive: true, force: true }).catch(() => {});

/** Milliseconds on the clock Playwright's own times are on. */
const now = () => Math.floor(performance.now() * 1e3) / 1e3;

/** The press a held input came of: a click's, when the page's latest press
 * was made in the click's document. */
const pressOf = <Press extends { readonly document: string }>(
  input: HeldByPage,
  press: Press | undefined
) =>
  input.kind === "click" && press?.document === input.document
    ? press
    : undefined;

/** Whether the page's latest press is the one a page's message names. */
const isPress = (
  press: { readonly document: string; readonly press: number } | undefined,
  named: { readonly document: string; readonly press: number }
) => press?.document === named.document && press.press === named.press;

/** What a page held, as the lifecycle is told of it; a click that reached
 * its page untouched (`untouched`) did so now. */
function heldInput(
  input: HeldByPage,
  untouched: boolean,
  pressedAt: number | undefined
): HeldInput {
  if (input.kind !== "click")
    return input.typing
      ? { kind: "typing" }
      : { kind: "press", nothingFocused: input.nothingFocused };
  return {
    kind: "click",
    count: Math.max(1, input.detail),
    ...(input.button ? { button: input.button } : {}),
    ...(untouched ? { reachedAt: now() } : {}),
    ...(untouched && pressedAt !== undefined ? { pressedAt } : {}),
  };
}

class NoPlaywrightRecorder extends Error {}

class NotOnePage extends Error {}

/**
 * The page the recorder records in a browser it attached to: the one page
 * open in it. A context with no page, as the default context of a browser a
 * Playwright test started, does not count. With more pages, or none, it
 * does not guess, as the released recorder does not.
 */
function theOnePage(browser: Browser): Page {
  const pages = browser.contexts().flatMap((context) => context.pages());
  if (pages.length === 1) return pages[0]!;
  throw new NotOnePage(notOnePageMessage(pages.length));
}

/**
 * Playwright's recorder as it runs beside the context, with the mode it is
 * in: a private part of Playwright. "recording" reports Interactions, and
 * "none" reports nothing and leaves the page's input alone.
 */
type PlaywrightRecorderMode = {
  mode(): string;
  setMode(mode: "none" | "recording" | typeof PICKING_MODE): Promise<void>;
  /** Tells of each change of the mode, whoever made it. Without it, Assert
   * visibility is never shown on. */
  on?(event: "modeChanged", listener: (mode: string) => void): void;
};

/**
 * Reaches the recorder Playwright started on a context, on the connection
 * the context is on: Playwright keeps it under a symbol of its own.
 */
async function recorderModeOf(
  context: BrowserContext
): Promise<PlaywrightRecorderMode> {
  const server = (
    context as unknown as {
      _connection: { toImpl?(client: unknown): object | undefined };
    }
  )._connection.toImpl?.(context);
  const key =
    server &&
    Object.getOwnPropertySymbols(server).find(
      (symbol) => symbol.description === "recorderSymbol"
    );
  const recorder = key
    ? await (
        server as Record<symbol, Promise<Partial<PlaywrightRecorderMode>>>
      )[key]
    : undefined;
  if (
    typeof recorder?.setMode !== "function" ||
    typeof recorder.mode !== "function"
  )
    throw new Error("Playwright's recorder has no mode to switch.");
  return recorder as PlaywrightRecorderMode;
}

/**
 * Opens the context and its page, and returns what carries out the engine's
 * requests on them. It decides nothing: each request is one thing done, and
 * `tell` says what came of it. Requests are carried out as they come, side
 * by side: the lifecycle asks for the next of two that must follow each
 * other only when the first is answered.
 */
async function openPage(
  browser: Browser,
  start:
    | {
        readonly url: string;
        readonly afterRecord: boolean;
        readonly storageState: StorageState | undefined;
        readonly saveStorage: string | undefined;
      }
    | { readonly attached: true },
  projectDir: string,
  tell: (signal: BrowserSignal) => void,
  toolbar: Toolbar | undefined
) {
  browser.on("disconnected", () => tell({ kind: "browserGone" }));
  const context =
    "url" in start
      ? // No fixed viewport: the page has the size of its window.
        await browser.newContext({
          viewport: null,
          ...(start.storageState ? { storageState: start.storageState } : {}),
        })
      : theOnePage(browser).context();
  // An attached browser's context is its own: no file is loaded into it,
  // nor saved from it.
  const savedTo = "url" in start ? start.saveStorage : undefined;
  const startRecording = playwrightRecorderOf(context);
  if (!startRecording) throw new NoPlaywrightRecorder();

  const pages = new Map<PageId, Page>();
  const idOf = new Map<Page, PageId>();
  /** The inputs the pages hold back, until they are passed on. */
  const held = new Map<InputId, { frame: Frame; input: HeldByPage }>();
  /** Every input a page held, in order: which document held it, and its
   * number there. */
  const heldBy = new Map<
    PageId,
    { id: InputId; frame: Frame; seq: number }[]
  >();
  let inputs = 0;
  /** The latest press of the left button each page told of, until a click
   * came of it or it ended with none: when it was heard, and in which frame.
   * A frame that goes to another document by a request of its own ends
   * it with none, as nothing of that document can tell of it any more. */
  const pressed = new Map<
    Page,
    Extract<PressByPage, { kind: "press" }> & { frame: Frame; at: number }
  >();
  /** The frames that asked for another document and have not reached it. */
  const leaving = new WeakSet<Frame>();
  /**
   * Playwright groups every call of a context, so what is traced is done
   * one at a time: a snapshot's mark, and the read of an upload's files,
   * which is a traced call that must not land inside a mark, and the opening
   * of a page's DevTools session. This is no
   * order of the engine's requests, which the lifecycle decides: the
   * engine asks for a trace to start before it asks for a mark, and for the
   * next trace only when the last is told gone. It is the one context-wide
   * resource that two things the engine cannot see, a mark and a read the
   * adapter makes by itself, or a page's DevTools session it opens, would
   * otherwise share.
   */
  let markers: Promise<unknown> = Promise.resolve();
  /** Each page's DevTools session, opened as the page is first seen: it
   * tells of the page's dialogs, and the highlight is drawn through it, which
   * is no call of Playwright and leaves nothing in the trace. Opening it
   * adds an action to the trace. */
  const sessions = new Map<Page, Promise<CDPSession>>();
  /** The pages whose dialog is open: nothing of such a page can be read,
   * and no input reaches it, until the person answers the dialog. */
  const dialogsOpen = new Set<Page>();
  /** Told of each dialog that opens, with its page. */
  const dialogWaits = new Set<(page: Page) => void>();
  /** The held input each page is being passed on, with the first dialog
   * the page opened meanwhile. */
  const passing = new Map<Page, Passing>();
  /** The latest pass-on asked for on each page, resolved once it is over. */
  const passedOn = new Map<Page, Promise<unknown>>();
  /** It lets go of the pages: what one still held then is passed on as it
   * is told of. */
  let lettingGo = false;
  /** The pages put back behind a dialog as it lets go. */
  const releasedBehindDialog = new Set<Page>();

  /** Passes an input on to `page` once every one before it is over: a gate
   * takes one at a time, and would hold a second one again, with every input
   * after it, and a page and its frames share one mouse. What waits for its
   * turn on a page put back behind a dialog is dropped, as `letGo` says. */
  function passOnInTurn(
    page: Page,
    pass: () => Promise<boolean>
  ): Promise<boolean> {
    const turn = (passedOn.get(page) ?? Promise.resolve()).then(() =>
      releasedBehindDialog.has(page) ? false : pass()
    );
    passedOn.set(
      page,
      turn.catch(() => {})
    );
    return turn;
  }

  /** Passes on an input no answer is told of, as it lets go. */
  const passOnUnasked = ({
    frame,
    input,
  }: {
    frame: Frame;
    input: HeldByPage;
  }) =>
    void passOnInTurn(frame.page(), () => passOn(frame, input)).catch(() => {});

  /** Hears the page's dialogs on its own DevTools session, which answers
   * none: Playwright's own connection leaves them to the person
   * (`leaveDialogsOpen`). Listening starts before any dialog opens, as a
   * session asked to listen while one is open hears it only once it is
   * answered. */
  function listenForDialogs(page: Page) {
    const opened = markers.then(() => context.newCDPSession(page));
    markers = opened.catch(() => {});
    sessions.set(page, opened);
    void opened
      .then((session) => {
        session.on("Page.javascriptDialogOpening", ({ type, message }) =>
          dialogOpened(page, { type, message })
        );
        session.on("Page.javascriptDialogClosed", ({ result, userInput }) =>
          dialogClosed(page, result, userInput)
        );
        return session.send("Page.enable");
      })
      .catch(() => {});
  }

  function dialogOpened(
    page: Page,
    dialog: Pick<RecordedDialog, "type" | "message">
  ) {
    dialogsOpen.add(page);
    for (const wait of dialogWaits) wait(page);
    const pass = passing.get(page);
    if (!pass) return;
    if (pass.dialog) {
      // A page that opens another dialog was not closed: the first close
      // was the person's answer.
      const { given } = pass;
      return tell({
        kind: "dialogOpened",
        input: pass.id,
        at: now(),
        dialog: pass.dialog,
        ...(given ? { answer: given } : {}),
      });
    }
    pass.dialog = dialog;
    pass.answer = new Promise((resolve) => (pass.answered = resolve));
    tell({ kind: "dialogOpened", input: pass.id, at: now(), dialog });
  }

  function dialogClosed(page: Page, accepted: boolean, text: string) {
    dialogsOpen.delete(page);
    const pass = passing.get(page);
    if (!pass?.dialog) return;
    if (pass.answered) {
      pass.given = accepted
        ? {
            answer: "accept",
            ...(pass.dialog.type === "prompt" ? { promptText: text } : {}),
          }
        : { answer: "dismiss" };
      pass.answered(pass.given);
      delete pass.answered;
    }
    tell({ kind: "dialogClosed", input: pass.id });
  }

  /**
   * Resolves as `work` does, or with undefined at once while a dialog is
   * open on `page`, or on any page when none is named, or as soon as one
   * opens: the work is carried out once the dialog is answered, before any
   * input reaches the page.
   */
  function unlessDialog<T>(
    page: Page | undefined,
    work: Promise<T>
  ): Promise<T | undefined> {
    const blocks = (on: Page) => page === undefined || on === page;
    if ([...dialogsOpen].some(blocks)) {
      work.catch(() => {});
      return Promise.resolve(undefined);
    }
    return new Promise<T | undefined>((resolve, reject) => {
      const opened = (on: Page) => {
        if (blocks(on)) resolve(undefined);
      };
      dialogWaits.add(opened);
      void work.then(resolve, reject).finally(() => dialogWaits.delete(opened));
    });
  }
  let gateChanges = 0;
  let pickingChanges = 0;

  /** Tells of a document of `page` whose gate held nothing back, as it said
   * on the console (`gateIn`). The text is the page's: a page can forge it
   * for itself, and for no other page. */
  const heardOnConsole = (page: PageId, message: ConsoleMessage) => {
    if (
      message.type() === "debug" &&
      message.text().startsWith(`${heldBinding} `)
    )
      tell({ kind: "inputsNotRecorded", page });
  };
  const track = (page: Page) => {
    const id = `page_${idOf.size + 1}` as PageId;
    pages.set(id, page);
    idOf.set(page, id);
    listenForDialogs(page);
    tell({ kind: "pageOpened", page: id, url: page.url() });
    page.on("console", (message) => heardOnConsole(id, message));
    page.on("request", (request) => {
      if (request.isNavigationRequest()) leaving.add(request.frame());
    });
    page.on("framenavigated", (frame) => {
      // A press made in the document left had no click: told before the
      // page is at the new one, so that it starts from a read of the old.
      if (leaving.has(frame) && pressed.get(page)?.frame === frame)
        pressOnly(page);
      leaving.delete(frame);
      if (frame === page.mainFrame())
        tell({ kind: "pageNavigated", page: id, url: frame.url() });
    });
    page.on("close", () => {
      pages.delete(id);
      tell({ kind: "pageClosed", page: id, pagesLeft: context.pages().length });
    });
  };
  context.on("page", track);
  // An attached browser's page is open already: no "page" event tells of it.
  for (const open of context.pages()) track(open);

  const heldBinding = "__aymeRecorderHeld";
  await context.exposeBinding(
    heldBinding,
    ({ page, frame }, fromPage: unknown) => {
      const pageId = idOf.get(page);
      const input = heldByPageIn(fromPage);
      if (!pageId || !input) return;
      if (input.kind === "press")
        return void pressed.set(page, { ...input, frame, at: now() });
      if (input.kind === "strayUnreported") return strayUnreported(page, input);
      if (input.kind === "pressOnly") return pressEnded(page, input);
      const cameOf = pressOf(input, pressed.get(page));
      if (cameOf) pressed.delete(page);
      const id = `input_${++inputs}` as InputId;
      // A click that reached its page untouched is not passed on: its
      // report can come from now on.
      const untouched = input.kind === "click" && input.untouched;
      if (untouched) awaitReport(page, input, id);
      else if (lettingGo) passOnUnasked({ frame, input });
      else held.set(id, { frame, input });
      heldBy.set(pageId, [
        ...(heldBy.get(pageId) ?? []),
        { id, frame, seq: input.seq },
      ]);
      tell({
        kind: "inputHeld",
        input: id,
        page: pageId,
        // What is read before its press is read before it (#1537).
        held: heldInput(input, untouched, cameOf?.at),
      });
    }
  );
  /**
   * Tells of the page's latest press as one no click came of: an input that
   * reached the page untouched when it was pressed, recorded from what the
   * page named of it, since Playwright reports nothing of it (#1529). Its
   * document holds what follows it as after a click that reached the page
   * untouched, under the number it gave it (`seq`); a document a page load
   * ended gives none, and holds nothing more.
   */
  function pressOnly(page: Page, seq = 0) {
    const press = pressed.get(page);
    const pageId = idOf.get(page);
    pressed.delete(page);
    if (!press || !pageId) return;
    const id = `input_${++inputs}` as InputId;
    heldBy.set(pageId, [
      ...(heldBy.get(pageId) ?? []),
      { id, frame: press.frame, seq },
    ]);
    tell({
      kind: "inputHeld",
      input: id,
      page: pageId,
      held: {
        kind: "click",
        count: 1,
        reachedAt: press.at,
        pressedAt: press.at,
        pressed: {
          elements: press.elements,
          modifiers: modifierMask(press.modifiers),
        },
      },
    });
  }
  /** Who hears of a page's activity now: a wait for a Settled Page. */
  const listening = new Map<Page, Set<() => void>>();
  const changedBinding = "__aymeRecorderChanged";
  await context.exposeBinding(changedBinding, ({ page }) => {
    for (const heard of listening.get(page) ?? []) heard();
  });
  /** The latest targets each page told of. */
  const chains = new Map<Page, InputNote[]>();
  const chainBinding = "__aymeRecorderTarget";
  await context.exposeBinding(chainBinding, ({ page }, seen: unknown) => {
    const note = inputNoteIn(seen);
    if (!note) return;
    chains.set(page, [...(chains.get(page) ?? []).slice(-9), note]);
  });
  /** The clicks that reached each page while Playwright's recorder
   * reported, sent on or untouched, whose reports can still come
   * (`sentOn`). */
  const awaited = new Map<Page, readonly AwaitedClick[]>();
  /** Awaits the report of a click that reaches its page while Playwright's
   * recorder reports: the page's note of this click is the one that names
   * its target. */
  const awaitReport = (page: Page, sent: HeldByPage, untouched?: InputId) => {
    if (sent.kind !== "click" || recorderMode?.mode() !== "recording") return;
    const click: AwaitedClick = {
      document: sent.document,
      seq: sent.seq,
      count: Math.max(1, sent.detail),
      button: sent.button ?? "left",
      ...(untouched ? { untouched } : {}),
    };
    awaited.set(page, sentOn(awaited.get(page) ?? [], click));
    return click;
  };
  /** Awaits the report of a click the browser gave to an element above the
   * one pressed, so as to drop it: the press is recorded in its place
   * (#1552). */
  const awaitStray = (page: Page, sent: HeldClick, detail: number) => {
    if (recorderMode?.mode() !== "recording") return;
    const click: AwaitedClick = {
      document: sent.document,
      seq: sent.seq,
      count: Math.max(1, detail),
      button: "left",
      stray: true,
    };
    awaited.set(page, sentOn(awaited.get(page) ?? [], click));
  };
  /** A press no click on the pressed element came of: told of while it is
   * still the page's latest. A click that went to an element above the one
   * pressed reached the page (#1552): Playwright's report of it is of no
   * input. */
  const pressEnded = (
    page: Page,
    ended: Extract<PressByPage, { kind: "pressOnly" }>
  ) => {
    if (ended.click) awaitStray(page, ended, ended.click.detail);
    if (isPress(pressed.get(page), ended)) pressOnly(page, ended.seq);
  };
  /** A click released on another element than its press that never
   * reached Playwright's recorder: no report of it will come. */
  const strayUnreported = (page: Page, click: HeldClick) =>
    reportNotAwaited(
      page,
      awaited
        .get(page)
        ?.find(
          (at) =>
            at.stray && at.document === click.document && at.seq === click.seq
        )
    );
  /** A click that never reached its page: no report of it will come. */
  const reportNotAwaited = (page: Page, click: AwaitedClick | undefined) =>
    awaited.set(
      page,
      (awaited.get(page) ?? []).filter((at) => at !== click)
    );
  /** The held click a report of a page is of, if any: it is awaited no
   * more, nor are the clicks before it (`reportedClick`). */
  const clickReported = (
    page: Page,
    action: PlaywrightAction
  ): AwaitedClick | null => {
    const before = awaited.get(page) ?? [];
    const { of, awaited: left } = reportedClick(before, action);
    awaited.set(page, left);
    return (
      (of &&
        before.find(
          ({ document, seq }) => document === of.document && seq === of.seq
        )) ??
      null
    );
  };
  /**
   * A report, with the element the input acted on, as Playwright's selector
   * names it: a link or a button rather than the element inside it that
   * was under the pointer, whose ref is the one Playwright's report gives.
   * The page's note of the input says which element that is: for a held
   * click, the note of that click (`reportTarget`).
   */
  const reportFrom = (
    page: Page,
    action: PlaywrightAction,
    of: AwaitedClick | null
  ): { report: InteractionReport; fromSelector: boolean } => {
    const report = withLocator(reportOf(action), page);
    const { target, fromSelector } = reportTarget(
      action,
      chains.get(page) ?? [],
      of
    );
    const heldClick = heldClickOf(action, of);
    return {
      report: {
        ...report,
        ...(target === undefined ? {} : { target }),
        ...(heldClick ? { heldClick } : {}),
      },
      fromSelector,
    };
  };
  /**
   * The element an input acted on and its ancestors, for a report that
   * came before the page's own note of them: read off the element
   * Playwright's selector names, nearest first, itself included. The refs
   * Playwright's recorder tagged them with (`_ariaRef`, a private part of
   * Playwright) stay on them, so they are there however late the report
   * comes. When the element is gone, Playwright's own ref stands.
   */
  /**
   * For an assertion, which Playwright reports by a selector alone, built
   * when the element was hovered: the ref
   * the adapter's own snapshots give the picked element, or its nearest
   * ancestor they list, read off a public snapshot of each in turn. Its
   * snapshot names it as it names a click's target. The picked element is
   * the one the page kept at the picking click, among those the selector
   * matches: by now the selector can match more, as a card the hover
   * opened. Without one kept, the selector names it only when it matches
   * one element alone.
   */
  const withPickedRef = async (
    report: InteractionReport,
    page: Page
  ): Promise<InteractionReport> => {
    const { selector } = report;
    if (report.type !== "assertVisible" || selector === null) return report;
    // Calls Playwright traces: never inside a snapshot's mark. They add
    // actions to the trace, as a highlight's lookup does.
    const read = markers.then(async () => {
      const matches = page.locator(selector);
      const at = await matches.evaluateAll(pickedAmong).catch(() => -1);
      return pickedRef(at === -1 ? matches : matches.nth(at));
    });
    markers = read.catch(() => {});
    const ref = await read;
    return ref
      ? { ...report, snapshotTarget: snapshotRef(AriaRefSchema.parse(ref)) }
      : report;
  };
  const withAncestors = async (
    report: InteractionReport,
    page: Page,
    fromSelector: boolean
  ): Promise<InteractionReport> => {
    const { target, selector } = report;
    if (!fromSelector || !target || selector === null) return report;
    // A call Playwright traces: never inside a snapshot's mark.
    const read = markers.then(() =>
      page
        .locator(selector)
        .evaluate(ancestorRefs, undefined, { timeout: ANCESTOR_READ_MS })
        .catch(() => null)
    );
    markers = read.catch(() => {});
    const refs = await read;
    if (!refs) return report;
    return { ...report, target: namedIn(target.tree, refs) };
  };
  /**
   * Files chosen in a file input, which Playwright 1.64 reports as typing
   * of the input's value, as an upload. A file input's value is always
   * `C:\fakepath\` and the first file's name (HTML's rule for it). The
   * names of all files are the input's own state, set before the event
   * that Playwright reports: they are read from the input itself, however
   * late the report comes. An input that can no longer be read, or that
   * holds other files by then, leaves the first name only, and the names
   * listed as incomplete.
   */
  const asUpload = async (
    report: InteractionReport,
    page: Page
  ): Promise<InteractionReport> => {
    const first = firstFileOf(report);
    if (first === undefined || report.selector === null) return report;
    const { selector } = report;
    const { text, ...values } = report.values;
    void text;
    // A call Playwright traces: never inside a snapshot's mark.
    const read = markers.then(() =>
      page
        .locator(selector)
        .evaluate(fileNamesIn, undefined, { timeout: UPLOAD_READ_MS })
        .catch(() => null)
    );
    markers = read.catch(() => {});
    const names = await read;
    const allRead = names?.[0] === first;
    return {
      ...report,
      type: "setInputFiles",
      values: { ...values, files: allRead ? names : [first] },
      ...(allRead ? {} : { incomplete: ["files"] }),
    };
  };
  /** Reports are told in the order Playwright gave them, also when one
   * waits for what is read of its target. One that cannot be made is lost,
   * of its page when that is known. */
  let reports: Promise<unknown> = Promise.resolve();
  const inReportOrder = (make: () => Promise<BrowserSignal>, page?: PageId) => {
    reports = reports
      .then(make)
      .then(tell, (cause: unknown) => tell(reportLost(cause, page)));
  };
  await context.addInitScript(installTargetWatch, chainBinding);
  // Every document gets the gate and the activity watch, both switched off,
  // before its own scripts run.
  await context.addInitScript(installGate, heldBinding);
  await context.addInitScript(installActivityWatch, changedBinding);
  await context.addInitScript(hidePlaywrightOverlay);
  await context.addInitScript(keepCursorsAsTheyAre);
  // The toolbar's page function first, then its script: each document
  // shows it before it first paints, and before Playwright's own overlay
  // could. Its host element stays in the trace's page snapshots, empty:
  // Playwright's snapshotter leaves out only a few kinds of element, none
  // of which can hold the toolbar. The trace holds no screenshots, so the
  // toolbar is in no picture.
  if (toolbar) {
    // Playwright puts the binding in every frame, but the toolbar is only in
    // the top document, so a frame's own call gets no answer. A same-origin
    // frame can still call it through `parent`, as the page itself.
    await context.exposeBinding(TOOLBAR_BINDING, (source, message: unknown) =>
      source.frame.parentFrame() ? "ignored" : toolbar.answer(message)
    );
    await context.addInitScript({ content: toolbar.script });
  }

  /**
   * A page's activity, for core's `waitForSettled`: every change to the
   * elements of any of its frames, and every document one of its frames
   * goes to or finishes loading. It says only that something happened.
   */
  const activityOf = (page: Page): PageActivitySource => ({
    subscribe(onActivity) {
      const watch = (frame: Frame, on: boolean) =>
        // A frame that is gone has nothing to tell.
        void frame.evaluate(watchActivity, on).catch(() => {});
      const onNavigated = (frame: Frame) => {
        onActivity();
        // Its new document starts with the watch switched off.
        watch(frame, true);
      };
      const heard = listening.get(page) ?? new Set();
      listening.set(page, heard.add(onActivity));
      page.on("framenavigated", onNavigated);
      page.on("domcontentloaded", onActivity);
      page.on("load", onActivity);
      for (const frame of page.frames()) watch(frame, true);
      return () => {
        heard.delete(onActivity);
        page.off("framenavigated", onNavigated);
        page.off("domcontentloaded", onActivity);
        page.off("load", onActivity);
        // Another wait on this page may still be listening.
        if (heard.size === 0)
          for (const frame of page.frames()) watch(frame, false);
      };
    },
  });

  const everyFrame = () => [...pages.values()].flatMap((open) => open.frames());

  /** The page that goes to the start's URL once Record holds inputs back,
   * and the URL; none once it went. */
  let opening: { page: Page; url: string } | undefined;
  if ("url" in start) {
    const page = await context.newPage();
    if (start.afterRecord) opening = { page, url: start.url };
    // A page that does not load is no reason to stop: the browser shows the
    // error, and the person can go elsewhere or close it.
    else await page.goto(start.url).catch(() => {});
  } else {
    // Scripts for new documents never run in one that is loaded already:
    // the attached page's documents get them now, the same way.
    await Promise.all(
      everyFrame().map((frame) =>
        Promise.all([
          frame.evaluate(installGate, heldBinding),
          frame.evaluate(installActivityWatch, changedBinding),
          frame.evaluate(installTargetWatch, chainBinding),
          frame.evaluate(hidePlaywrightOverlay),
          frame.evaluate(keepCursorsAsTheyAre),
          // It shows only in the top document, and leaves the others be.
          ...(toolbar && !frame.parentFrame()
            ? [frame.evaluate(toolbar.script)]
            : []),
        ]).catch(() => {})
      )
    );
  }

  /** The snapshots a mark was made for in the trace now running, which also
   * tells that trace from the next: a read that ran out of time before a
   * discard can still end after the next trace started, and must not mark
   * a snapshot of the discarded recording in it. */
  let marked = new Set<SnapshotId>();

  /**
   * Leaves a mark in the trace for a snapshot just read: a group named for
   * the snapshot's id with one call inside it, whose page the stock trace
   * tool opens as the page at that moment. It changes nothing in the page.
   * A mark that cannot be made leaves the snapshot without a place in the
   * trace, and is no reason to lose the snapshot. A read of a trace that is
   * no longer running is not marked.
   */
  async function mark(page: Page, snapshot: SnapshotId, trace: typeof marked) {
    if (trace !== marked) return;
    trace.add(snapshot);
    const made = markers.then(async () => {
      await context.tracing.group(snapshot);
      try {
        await page.evaluate(markCall);
      } finally {
        await context.tracing.groupEnd();
      }
    });
    markers = made.catch(() => {});
    await made.catch(() => {});
  }

  /** The folder of each kept trace, which `release` removes after any
   * save: the store removes only the trace it is handed, and a trace told
   * of after the save went on without it is handed to nothing. */
  const traceFolders = new Set<string>();
  /** Whether the recorder is done: a trace still being written is then
   * handed to nothing. */
  let released = false;

  /** The trace is stopped. Kept, it is a file with the call id of each mark
   * in it, which the stock trace tool opens the mark's page by. */
  async function stopTrace(keep: boolean) {
    if (!keep) {
      await context.tracing.stop();
      return tell({ kind: "traceDiscarded" });
    }
    // A folder only the recorder's user can open, since a trace holds the
    // pages' snapshots and network, and Playwright writes it readable by
    // all in what may be a shared temp folder.
    const folder = await mkdtemp(join(tmpdir(), "ayme-recorder-"));
    traceFolders.add(folder);
    const file = join(folder, "trace.zip");
    try {
      await context.tracing.stop({ path: file });
      const callIds = await snapshotCallIds(file, marked, String(markCall));
      // Nothing waits for it any more.
      if (released) return;
      tell({
        kind: "traceStopped",
        trace: {
          file,
          callIds,
          ...(Object.keys(callIds).length < marked.size
            ? { withoutCallIds: true }
            : {}),
        },
      });
    } finally {
      // Playwright can finish writing it after `release` removed the rest.
      if (released) await removeFolder(folder);
    }
  }

  /** Lets go of what the recorder no longer waits for, once it is done:
   * every trace's folder. */
  async function release(): Promise<void> {
    released = true;
    await Promise.all([...traceFolders].map(removeFolder));
  }

  type Asked<K extends BrowserRequest["kind"]> = Extract<
    BrowserRequest,
    { kind: K }
  >;

  async function carryOut(request: BrowserRequest): Promise<void> {
    switch (request.kind) {
      case "reportInteractions":
        return reportInteractions(request.on);
      case "holdInputs":
        return holdInputs(request.on);
      case "takeSnapshot":
        return takeSnapshot(request);
      case "passOn":
        return passOnHeld(request.input);
      case "letInputsThrough":
        return letInputsThrough(request);
      case "startTrace":
        return startTrace();
      case "stopTrace":
        return stopTrace(request.keep);
      case "saveStorage":
        return saveStorage();
      // Assert visibility.
      case "pick":
        return pick(request.on);
      case "highlight":
        return highlight(request);
      case "waitForSettled":
        return settle(request);
    }
  }

  /** The recorded context's storage state, written to the file asked for
   * as Playwright's own codegen writes it: cookies and local storage. To
   * read an origin no page is at, Playwright opens a page of its own, which
   * it tells of to no listener. Asked only when a file was given. A failure
   * is told with Playwright's own error: whoever asked names the file. */
  async function saveStorage() {
    await context.storageState({ path: savedTo });
    tell({ kind: "storageSaved" });
  }

  async function holdInputs(on: boolean) {
    // A document that starts from now on starts so.
    await unlessDialog(
      undefined,
      context.addInitScript(startGate, { on, change: ++gateChanges })
    );
    // It lets go meanwhile: nothing would open the gates again.
    if (on && lettingGo) return;
    // A frame that is gone holds nothing back.
    await Promise.all(
      everyFrame().map((frame) =>
        unlessDialog(
          frame.page(),
          frame.evaluate(setGate, on).catch(() => {})
        )
      )
    );
    tell({ kind: "inputsHeld", on });
    // Record is applied: the page opened to start recording goes to its
    // URL now, inside the recording and its trace.
    if (on && opening) {
      const { page, url } = opening;
      opening = undefined;
      void page.goto(url).catch(() => {});
    }
  }

  async function takeSnapshot(request: Asked<"takeSnapshot">) {
    const open = pages.get(request.page);
    if (!open) return;
    const at = now();
    // The document read is the one the page is at as the read starts: one
    // it goes on to while the read is marked is not the one read, and a
    // read that a navigation overtook is not taken for the new document's.
    const url = open.url();
    const trace = marked;
    const tree = await unlessDialog(open, open.ariaSnapshot({ mode: "ai" }));
    if (tree === undefined)
      throw new Error(
        "The page has a dialog open: it can be read once the dialog is answered."
      );
    // Before marking it, which can take long: a press heard after this came
    // after the read (#1537).
    const endedAt = now();
    // Before the snapshot is told: its input is passed on after that.
    await mark(open, request.snapshot, trace);
    tell({
      kind: "snapshotTaken",
      snapshot: { id: request.snapshot, page: request.page, url, at, tree },
      endedAt,
    });
  }

  async function passOnHeld(id: InputId) {
    const input = held.get(id);
    held.delete(id);
    if (!input) return;
    const page = input.frame.page();
    const pass: Passing = { id };
    let click: AwaitedClick | undefined;
    const reached = await passOnInTurn(page, () => {
      click = awaitReport(page, input.input);
      passing.set(page, pass);
      return passOn(input.frame, input.input).finally(() =>
        passing.delete(page)
      );
    });
    if (!reached) {
      reportNotAwaited(page, click);
      return tell({ kind: "inputGone", input: id });
    }
    // The browser answers the release only once the dialog it opened is
    // answered, and tells of that first.
    const answer = await pass.answer;
    tell({
      kind: "inputPassedOn",
      input: id,
      at: now(),
      ...(answer ? { answer } : {}),
    });
  }

  async function letInputsThrough(request: Asked<"letInputsThrough">) {
    const open = pages.get(request.page);
    if (!open) return;
    // What the engine knows the page held: up to `upTo`, by document.
    const known = heldBy.get(request.page) ?? [];
    await Promise.all(
      open.frames().map((frame) =>
        frame
          .evaluate(
            letGateThrough,
            letThroughUpTo(
              known,
              request.upTo,
              (input) => input.frame === frame
            )
          )
          .catch(() => {})
      )
    );
  }

  async function startTrace() {
    marked = new Set();
    // No name, so Playwright gives each trace a file of its own: under one
    // name, a trace started after a discard appends to the discarded one's.
    await context.tracing.start({
      snapshots: true,
      screenshots: false,
    });
    tell({ kind: "traceStarted" });
  }

  async function settle(request: Asked<"waitForSettled">) {
    const open = pages.get(request.page);
    // Core owns the quiet window, the deadline and what "settled" is.
    if (open)
      await waitForSettled({
        activity: activityOf(open),
        clock: {
          now: () => MonotonicTimeMsSchema.parse(performance.now()),
        },
        quietMs: SETTLED_PAGE_QUIET_MS,
        deadlineMs: SETTLED_PAGE_DEADLINE_MS,
      });
    tell({ kind: "pageSettled", page: request.page, input: request.input });
  }

  /** Playwright's recorder, once it has been started on the context. */
  let recorderMode: PlaywrightRecorderMode | undefined;

  /**
   * Switches Playwright's recorder on or off by its mode. It is started
   * once and never stopped: on Playwright 1.62 a recorder that was stopped
   * and started again on the same context reports nothing afterwards.
   * Switching the mode leaves a trace that is being recorded alone.
   */
  async function reportInteractions(on: boolean) {
    // A click made just before is reported before the answer, not after:
    // what every document already told Playwright's recorder reaches it
    // first. Switching off reports a click it holds back to see whether a
    // double click follows (1.63 and later; 1.62 holds nothing back).
    if (recorderMode && !on) await everyReportDelivered();
    if (recorderMode) {
      await inModeOrder(() => recorderMode!.setMode(on ? "recording" : "none"));
      // A report that is still being read, as through its selector, is
      // told before the answer too.
      if (!on) await reports;
      // Every click sent on before has been reported, and none sent on
      // while it is off will be.
      if (!on) awaited.clear();
    } else if (on) {
      await startPlaywrightRecorder();
      recorderMode = await recorderModeOf(context);
      // Whether it picks, whoever switched it: told when it changes.
      let picking = false;
      recorderMode.on?.("modeChanged", (mode) => {
        if ((mode === PICKING_MODE) === picking) return;
        picking = mode === PICKING_MODE;
        // A document that loads from now on outlines what it would pick
        // while picking, and nothing after: told once that holds.
        // A document open now stops outlining when picking ends, whoever
        // ended it.
        const on = picking;
        const open = on
          ? []
          : everyFrame().map((frame) =>
              frame.evaluate(followPickingIn, false).catch(() => {})
            );
        void Promise.all([
          ...open,
          context
            .addInitScript(startPickingIn, { on, change: ++pickingChanges })
            .catch(() => {}),
        ]).then(() => tell({ kind: "picking", on }));
      });
    }
    tell({ kind: "reportingInteractions", on });
  }

  /**
   * Resolves once what every document has told Playwright's recorder so far
   * has reached it. A document's report travels on its own way to
   * Playwright, which on a browser reached over a WebSocket, as an attached
   * one, can be overtaken by a switch-off from here; once switched off,
   * Playwright drops it. Each document asks Playwright's recorder for its
   * state (a private part of Playwright, as `noLongerRecording` says): the
   * answer comes after the document's earlier reports were taken. A document
   * whose calls do not reach Playwright has no report on its way, and would
   * never answer: it is not asked (`askRecorderStateIfHeard`). A call
   * Playwright traces: never inside a snapshot's mark.
   */
  async function everyReportDelivered() {
    const asked = markers.then(() =>
      Promise.all(
        everyFrame().map((frame) =>
          frame.evaluate(askRecorderStateIfHeard).catch(() => {})
        )
      )
    );
    markers = asked.catch(() => {});
    await asked;
  }

  /** The latest highlight asked: only it is drawn. */
  let latestHighlight = 0;
  /** The pages the highlight was drawn in. */
  const drawnIn = new Set<Page>();
  const draw = (page: Page, boxes: readonly HighlightBox[] | null) => {
    drawnIn.add(page);
    return sessions.get(page)!.then((session) =>
      session.send("Runtime.evaluate", {
        expression: `(${highlightIn.toString()})(${JSON.stringify(boxes)})`,
      })
    );
  };

  /**
   * Draws the highlight on every element the page as it is now gives for a
   * lookup, in place of what was drawn before, and tells whether it found
   * one with a box. Finding them is Playwright's public locator, which the
   * trace records; drawing is not.
   */
  async function highlight(
    request: Extract<BrowserRequest, { kind: "highlight" }>
  ) {
    latestHighlight = Math.max(latestHighlight, request.highlight);
    const latest = () => request.highlight === latestHighlight;
    await Promise.all(
      [...drawnIn]
        .filter((page) => !page.isClosed())
        .map((page) => draw(page, null).catch(() => {}))
    );
    const { target } = request;
    if (!target) return;
    const found = (boxes: readonly HighlightBox[]) =>
      tell({
        kind: "highlighted",
        highlight: request.highlight,
        found: boxes.length > 0,
      });
    const open = pages.get(target.page);
    if (!open || !latest()) return found([]);
    const boxes = await boxesOf(open, target.find);
    // A later highlight replaced it meanwhile: it is not drawn.
    if (boxes.length === 0 || !latest()) return found([]);
    await draw(open, boxes);
    found(boxes);
  }

  /** Switching the mode of Playwright's recorder, one after the other, in
   * the order asked: picking that is left right after it is asked ends
   * left. None once it lets go, which switches the recorder off for good:
   * nothing would end picking switched on after that. */
  let modeChanges: Promise<unknown> = Promise.resolve();
  const inModeOrder = (run: () => Promise<void>): Promise<void> => {
    const done = modeChanges.then(() => (lettingGo ? undefined : run()));
    modeChanges = done.catch(() => {});
    return done;
  };
  /** Switches Playwright's recorder back to recording, if it still picks. */
  const stopPicking = () =>
    inModeOrder(async () => {
      if (recorderMode?.mode() === PICKING_MODE)
        await recorderMode.setMode("recording");
    });

  /**
   * Has Playwright's recorder pick an element, or stop picking, and every
   * document leave inputs alone meanwhile. Playwright's recorder must be
   * reporting: it picks only from its recording mode, and goes back to it.
   */
  async function pick(on: boolean) {
    // Each document leaves its inputs to picking, and outlines what it
    // would pick.
    const gates = (picking: boolean) =>
      Promise.all(
        everyFrame().flatMap((frame) => [
          frame.evaluate(pickWithGate, picking).catch(() => {}),
          frame.evaluate(followPickingIn, picking).catch(() => {}),
        ])
      );
    if (!on) {
      await stopPicking();
      return void (await gates(false));
    }
    if (!recorderMode)
      throw new Error(
        "Playwright's recorder is not reporting: it cannot pick."
      );
    // The documents leave the picking click alone before Playwright waits
    // for it.
    await gates(true);
    await inModeOrder(() => recorderMode!.setMode(PICKING_MODE));
  }

  async function startPlaywrightRecorder() {
    await startRecording!({
      actionAdded: (reported, action) => {
        // Playwright goes back to recording by itself only after a pick in
        // the top document: it drops the switch a frame asks for (#1808).
        if (action.name === "assertVisible") void stopPicking().catch(() => {});
        const pageId = idOf.get(reported);
        if (!pageId) return;
        // What it names is read now, before anything else happens.
        const of = clickReported(reported, action);
        // Its press is recorded in its place.
        if (of?.stray) return;
        // A report that replaced the one of the click it is of has the
        // other click's count (`reportedClick`).
        const { report, fromSelector } = reportFrom(
          reported,
          of && action.name === "click" && action.clickCount !== of.count
            ? { ...action, clickCount: of.count }
            : action,
          of
        );
        inReportOrder(async () => {
          const told = (read: InteractionReport): BrowserSignal => ({
            kind: "interactionReported",
            page: pageId,
            report: read,
            ...(of?.untouched ? { of: of.untouched } : {}),
          });
          try {
            return told(
              await asUpload(
                await withPickedRef(
                  await withAncestors(report, reported, fromSelector),
                  reported
                ),
                reported
              )
            );
          } catch (cause) {
            return told(toldInPart(report, cause));
          }
        }, pageId);
      },
      // Playwright revises the report of typing with each key typed into
      // the same field.
      actionUpdated: (reported, action) => {
        const pageId = idOf.get(reported);
        if (!pageId) return;
        const { report } = reportFrom(reported, action, null);
        inReportOrder(
          async () => ({
            kind: "interactionRevised",
            page: pageId,
            report,
          }),
          pageId
        );
      },
      unread: (reported, unread) => {
        const signal = toldOfUnread(idOf.get(reported), unread);
        // In its place among the reports, as a revision read in full is.
        inReportOrder(async () => signal);
      },
    });
    // A document that was open before the recorder started.
    await Promise.all(
      everyFrame().flatMap((frame) => [
        frame.evaluate(hidePlaywrightOverlay).catch(() => {}),
        frame.evaluate(keepCursorsAsTheyAre).catch(() => {}),
      ])
    );
  }

  /**
   * Puts the pages back as the recorder found them, for a browser that
   * stays open: nothing held back or watched any more, and Playwright's
   * recorder switched off in every document, since its in-page part keeps
   * the last mode it heard of once the connection is gone. A click still
   * held, waiting for its turn, or told of only now, is passed on, except on
   * a page whose dialog is open, or opens meanwhile: such a page carries out
   * nothing until the person answers, which may be after the connection
   * closed, so it is not waited for, and a click held there is dropped, as
   * nothing could pass it on then (`putBackBehindDialog`).
   */
  async function letGo(): Promise<void> {
    lettingGo = true;
    const work: Promise<void>[] = [];
    // A dialog can open while it lets go, as one a click passed on here
    // opens: the calls already sent to its page wait behind it.
    const opened = (page: Page) => void work.push(putBackBehindDialog(page));
    dialogWaits.add(opened);
    // A document that starts from now on holds nothing.
    const startsOff = unlessDialog(
      undefined,
      context.addInitScript(startGate, { on: false, change: ++gateChanges })
    ).catch(() => {});
    const recorderOff = recorderMode?.setMode("none").catch(() => {});
    held.forEach(passOnUnasked);
    held.clear();
    const letGoOf = (page: Page, holdsNothing: Promise<unknown>) => {
      const putBackAgain = () =>
        void work.push(putBackPage(page, holdsNothing));
      // Each document that loads, whatever the other pages still wait for.
      page.on("framenavigated", putBackAgain);
      putBackAgain();
      void work.push(leftByPlaywrightRecorder(page, recorderOff));
    };
    [...pages.values()].forEach((page) => letGoOf(page, startsOff));
    // Playwright tells of a tab once its address answers, and gives one
    // opened before that, but not told of, no start script added since: its
    // document holds until it is put back, and so would each later one
    // without a script of the tab's own. Heard for as long as the connection
    // lasts, which is a little longer than this.
    context.on("page", (page) =>
      letGoOf(
        page,
        unlessDialog(
          page,
          page.addInitScript(startGate, { on: false, change: ++gateChanges })
        ).catch(() => {})
      )
    );
    [...dialogsOpen].forEach(opened);
    const putBack = allOver(work);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = await Promise.race([
      putBack.then(() => false),
      new Promise<boolean>(
        (resolve) => (timer = setTimeout(resolve, LET_GO_LIMIT_MS, true))
      ),
    ]);
    clearTimeout(timer);
    dialogWaits.delete(opened);
    // A gate open for a click that never comes would take the person's next
    // press at its place for that click's.
    if (late)
      for (const frame of everyFrame())
        void frame.evaluate(closeGate).catch(() => {});
  }

  /** Puts a page's documents back, once more after each input passed on: a
   * document has told of all it held when it answers. Begun again for each
   * document that loads, as it starts with the recorder's scripts, its
   * toolbar among them. `holdsNothing`: from then on, one that loads holds
   * nothing. */
  async function putBackPage(
    page: Page,
    holdsNothing: Promise<unknown>
  ): Promise<void> {
    for (let over: Promise<unknown> | undefined; ;) {
      await Promise.all([
        holdsNothing,
        ...page.frames().map((frame) =>
          unlessDialog(
            page,
            frame.evaluate(putBackCalls()).catch(() => {})
          )
        ),
      ]);
      const last = passedOn.get(page);
      if (last === over) return;
      await unlessDialog(page, last!);
      over = last;
    }
  }

  /**
   * Sends the calls that put back a page whose dialog is open on the page's
   * own DevTools session, and resolves once the browser has them: one
   * message, where a call of Playwright's may first wait for an answer the
   * dialog holds. The browser reads a connection's messages in order, and
   * answers `Target.getTargetInfo` while the dialog is open. They also let
   * go of the page's same-origin frames, and switch Playwright's recorder
   * off in each document, which hears of no mode after the connection closes
   * (`releaseDocuments`). A frame of another origin gets them in a call of
   * its own, which one that had no call of Playwright's yet never hears.
   */
  async function putBackBehindDialog(page: Page): Promise<void> {
    releasedBehindDialog.add(page);
    const expression = putBackCalls(`(${releaseDocuments.toString()})()`);
    for (const frame of page.frames())
      void frame.evaluate(expression).catch(() => {});
    const session = await sessions.get(page)?.catch(() => undefined);
    if (!session) return;
    void session.send("Runtime.evaluate", { expression }).catch(() => {});
    await session.send("Target.getTargetInfo").catch(() => {});
  }

  /** Resolves once the page's documents have heard that Playwright's
   * recorder is off. */
  async function leftByPlaywrightRecorder(
    page: Page,
    off: Promise<void> | undefined
  ): Promise<void> {
    if (!off) return;
    await off;
    await Promise.all(
      page.frames().map((frame) =>
        unlessDialog(
          page,
          frame.evaluate(noLongerRecording).catch(() => {})
        )
      )
    );
  }

  return { carryOut, letGo, release };
}

/** Resolves once every piece of the work is over, with those added to it
 * meanwhile. */
async function allOver(work: readonly Promise<void>[]): Promise<void> {
  for (let over = 0; over < work.length;) {
    over = work.length;
    await Promise.all(work);
  }
}

/** How a browser begins the value of a file input with a file chosen. */
const FAKE_PATH = "C:\\fakepath\\";

/** How long reading the ancestors of a target may take before the element
 * is taken to be gone. */
const ANCESTOR_READ_MS = 1_000;

/** How long reading the names of an upload's files may take before the
 * input is taken to be gone: it is there when the files are chosen, and is
 * only waited for when the page has taken it away. */
const UPLOAD_READ_MS = 1_000;

/** The first file's name, when Playwright reports a file input's value as
 * typing, as 1.64 does for files chosen in one. */
function firstFileOf(report: InteractionReport): string | undefined {
  const text = report.values["text"];
  return report.type === "fill" &&
    typeof text === "string" &&
    text.startsWith(FAKE_PATH)
    ? text.slice(FAKE_PATH.length)
    : undefined;
}

/**
 * A point of a frame's viewport, as a point of the page's: moved by the
 * place of each frame's content box in its parent, frames in frames
 * included.
 */
async function placeInPage(frame: Frame, at: { x: number; y: number }) {
  let point = { ...at };
  for (
    let inner: Frame | null = frame;
    inner?.parentFrame();
    inner = inner.parentFrame()
  ) {
    const element = await inner.frameElement();
    const offset = await element.evaluate(frameContentOffset);
    await element.dispose();
    point = { x: point.x + offset.x, y: point.y + offset.y };
  }
  return point;
}

/** A report with Playwright's own words for its selector: its locator
 * generator's, which reads no page. */
function withLocator(report: InteractionReport, page: Page): InteractionReport {
  if (report.selector === null) return report;
  try {
    return { ...report, locator: page.locator(report.selector).toString() };
  } catch {
    return report;
  }
}

function reportOf(action: PlaywrightAction): InteractionReport {
  const { name, selector, ref, ariaSnapshot } = action;
  return {
    type: name,
    selector: selector ?? null,
    target:
      ref && ariaSnapshot ? { ref: pictureRef(ref), tree: ariaSnapshot } : null,
    values: valuesOf(action),
  };
}

/** The page function the toolbar calls (the contract's `ToolbarBinding`). */
const TOOLBAR_BINDING: ToolbarBinding = "__aymeRecorderToolbar";
/** The event on the toolbar's host that takes it out of the page. */
const TOOLBAR_REMOVE = "ayme-recorder-toolbar:remove";

/** The calls that put a document back as the recorder found it, and
 * `more` after them, as one expression for either way of sending them:
 * each runs whether the one before it threw. */
const putBackCalls = (...more: string[]) =>
  `(() => {${[
    `(${stopGateAndWatch.toString()})()`,
    `(${removeOwnElements.toString()})(${JSON.stringify(TOOLBAR_REMOVE)})`,
    `(${followPickingIn.toString()})(false)`,
    ...more,
  ]
    .map((call) => `try { ${call} } catch {}`)
    .join("\n")}})()`;

/** Playwright's recorder's mode in which it picks the element whose
 * visibility is asserted. */
const PICKING_MODE = "assertingVisibility";

/**
 * The boxes, in the page's coordinates, of every element of the page a
 * lookup names: a step or a change row whose element has look-alikes
 * lights each of them up. A ref names one element, and is taken only when
 * it does. A selector's matches are read in one call in each frame they
 * are in: its part before each frame it enters may match more than one
 * frame, and every match in each lights up. A selector that starts in any
 * frame starts in each frame Playwright's "any frame" looks in: its
 * locator would read it in the one frame it matches in without moving it
 * by that frame's place, and read nothing when it matches in two. A frame
 * that cannot be read, as one gone meanwhile, lights nothing up, and the
 * others still do. Each lookup adds actions to the trace; the package's
 * call ids stay right, as each is read from its own snapshot mark (the
 * compatibility suite checks a highlight between two snapshots).
 */
async function boxesOf(
  page: Page,
  find: ElementLookup
): Promise<HighlightBox[]> {
  if (find.by === "ref") {
    const element = page.mainFrame().locator(`aria-ref=${find.ref}`);
    if ((await element.count().catch(() => 0)) !== 1) return [];
    const box = await element
      .boundingBox({ timeout: HIGHLIGHT_LOOKUP_MS })
      .catch(() => null);
    return box ? [box] : [];
  }
  const anyFrame = find.selector.startsWith(ANY_FRAME);
  const parts = find.selector
    .slice(anyFrame ? ANY_FRAME.length : 0)
    .split(ENTER_FRAME);
  const last = parts.pop()!;
  let frames = anyFrame
    ? await framesUnder(page.mainFrame())
    : [page.mainFrame()];
  for (const part of parts) frames = await framesIn(frames, part);
  const found = await Promise.all(
    frames.map(async (frame) => {
      try {
        const boxes = await frame.locator(last).evaluateAll(boxesIn);
        if (boxes.length === 0) return [];
        const at = await placeInPage(frame, { x: 0, y: 0 });
        return boxes.map((box) => ({
          ...box,
          x: box.x + at.x,
          y: box.y + at.y,
        }));
      } catch {
        return [];
      }
    })
  );
  return found.flat();
}

/** How a selector enters the frame the part before it names. */
const ENTER_FRAME = " >> internal:control=enter-frame >> ";
/** How a selector starts that is looked for in any frame: Playwright 1.63
 * and later may start so the selector of a target in a frame inside a
 * frame. */
const ANY_FRAME = "internal:control=any-frame >> ";

/** A frame and the frames inside it that a selector reaches, frames in
 * frames included, as Playwright's "any frame" finds them: by their frame
 * elements, so none inside a closed shadow root. */
async function framesUnder(frame: Frame): Promise<Frame[]> {
  const frames: Frame[] = [];
  for (
    let level = [frame];
    level.length > 0;
    level = await framesIn(level, "frame, iframe")
  )
    frames.push(...level);
  return frames;
}

/** The frames of the frame elements a selector names in each of `frames`. */
async function framesIn(
  frames: readonly Frame[],
  selector: string
): Promise<Frame[]> {
  const inner = await Promise.all(
    frames.map(async (frame) => {
      const elements = await frame
        .locator(selector)
        .elementHandles()
        .catch(() => []);
      const contents = await Promise.all(
        elements.map((element) =>
          element
            .contentFrame()
            .catch(() => null)
            .finally(() => void element.dispose())
        )
      );
      return contents.filter((content): content is Frame => content !== null);
    })
  );
  return inner.flat();
}

/**
 * The ref an element has in the adapter's own snapshots, or its nearest
 * ancestor's that has one: the page's structure lists no element without
 * one. Undefined when none can be read.
 */
async function pickedRef(element: Locator): Promise<string | undefined> {
  for (let up = 0; up < PICKED_DEPTH; up += 1) {
    const own = await element
      .ariaSnapshot({ mode: "ai", timeout: ANCESTOR_READ_MS })
      .then(ownRefOf, () => null);
    if (own !== undefined) return own ?? undefined;
    element = element.locator("xpath=..");
  }
  return undefined;
}

/** How far up from a picked element its ref is looked for. */
const PICKED_DEPTH = 32;

const HIGHLIGHT_LOOKUP_MS = 500;

const LET_GO_LIMIT_MS = 5_000;

/** Sends a held input on to its page, as the press of the mouse or the
 * key it was. Returns false when the document it was held in is gone: it
 * is sent to no other. */
async function passOn(frame: Frame, input: HeldByPage): Promise<boolean> {
  const page = frame.page();
  const open = await frame
    .evaluate(openGate, {
      at:
        input.kind === "click"
          ? {
              x: input.x,
              y: input.y,
              detail: Math.max(1, input.detail),
              ...(input.button ? { button: input.button } : {}),
              seq: input.seq,
            }
          : { code: input.code },
      document: input.document,
    })
    .catch(() => false);
  if (!open) return false;
  try {
    if (input.kind === "key") {
      const key = input.key === " " ? "Space" : input.key;
      const press = (name: string) =>
        page.keyboard.press([...input.modifiers, name].join("+"));
      // A key Playwright has no name for is sent by its place on the
      // keyboard.
      await press(key).catch(() => press(input.code));
      return true;
    }
    const clickCount = Math.max(1, input.detail);
    for (const modifier of input.modifiers) await page.keyboard.down(modifier);
    try {
      // As late as can be: a press of the person's that comes after it is
      // ended by this click's release (`press` in in-page/gate.ts). The
      // page may have gone elsewhere while it waited for the person's
      // release.
      const pressing = await frame
        .evaluate(pressGate, input.document)
        .catch(() => false);
      if (!pressing) return false;
      // Read after the wait: the page may have moved the frame meanwhile,
      // or taken it away, and then the click has no place to go to.
      const at = await placeInPage(frame, input);
      await page.mouse.move(at.x, at.y);
      const button = input.button ?? "left";
      await page.mouse.down({ clickCount, button });
      await page.mouse.up({ clickCount, button });
    } finally {
      // Also when the click could not be sent: a key left down would be
      // held for every click sent after it.
      for (const modifier of input.modifiers) await page.keyboard.up(modifier);
    }
  } finally {
    // The gate closed by itself if the click arrived. The click may also
    // have taken the page elsewhere: that document's gate is gone with it.
    await frame.evaluate(closeGate).catch(() => {});
  }
  return true;
}
