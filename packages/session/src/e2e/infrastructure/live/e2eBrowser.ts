import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Effect, Layer, type Scope } from "effect";
import type { Browser, Page } from "playwright-core";

import type { NodePageObjects } from "../../../page-objects/infrastructure";
import {
  devToolsAddress,
  hostTabs,
  watchDialogs,
} from "../../../playwright/infrastructure";
import { SessionBrowser } from "../../../session/application";
import { SessionStartError } from "../../../session/domain";
import { heldEngine } from "./chromiumEngine";
import { connectDevTools } from "./devtools";
import { followTabs, type E2EContext } from "./tabs";
import type { TabPage } from "./page";

const failed = (what: string) => (cause: unknown) =>
  new SessionStartError(
    `${what} ${cause instanceof Error ? cause.message : String(cause)}`
  );

/** The project's own e2e, from the folder of its `@e2e-dev/web`: the core it
 * runs on is that package's dependency, not always the project's. */
type ProjectE2E = {
  web(options: object): object;
  launch(engine: object): Promise<E2EContext & AsyncDisposable>;
  /** Where the Chromium e2e downloads is. e2e asks playwright-core for it
   * and offers no way to ask e2e: this finds a file, and drives nothing. */
  readonly executable: string;
};

const loadE2E = (web: string) =>
  Effect.tryPromise({
    try: async (): Promise<ProjectE2E> => {
      // From where the package really is: through a link, as pnpm installs
      // it, Node would look beside the link, and find another copy or none.
      const find = createRequire(join(realpathSync(web), "package.json"));
      const load = async <A>(name: string) =>
        (await import(pathToFileURL(find.resolve(name)).href)) as A;
      const { launch } =
        await load<Pick<ProjectE2E, "launch">>("@e2e-dev/core");
      const engine = await load<Pick<ProjectE2E, "web">>("@e2e-dev/web/engine");
      const { chromium } = find("playwright-core") as {
        chromium: { executablePath(): string };
      };
      return {
        launch,
        web: engine.web,
        executable: chromium.executablePath(),
      };
    },
    catch: failed("The project's e2e did not load."),
  });

// What e2e starts its own Chromium with that a person or a page would
// notice, and a port, which e2e strips: the project's browser automation
// joins the browser there.
const argumentsOf = (profile: string, headed: boolean) => [
  "--remote-debugging-port=0",
  `--user-data-dir=${profile}`,
  "--enable-blink-features=WebMCP",
  "--allow-pre-commit-input",
  "--disable-background-timer-throttling",
  "--disable-backgrounding-occluded-windows",
  "--disable-extensions",
  "--disable-hang-monitor",
  "--disable-ipc-flooding-protection",
  "--disable-popup-blocking",
  "--disable-prompt-on-repost",
  "--disable-renderer-backgrounding",
  "--disable-search-engine-choice-screen",
  "--force-color-profile=srgb",
  "--no-first-run",
  "--no-default-browser-check",
  "--password-store=basic",
  "--use-mock-keychain",
  ...(headed ? [] : ["--headless=new", "--hide-scrollbars", "--mute-audio"]),
  "about:blank",
];

const exited = (chromium: ChildProcess) =>
  Effect.callback<void>((resume) => {
    if (chromium.exitCode !== null || chromium.signalCode !== null)
      return resume(Effect.void);
    chromium.once("exit", () => resume(Effect.void));
  });

/** A Chromium ayme starts itself, since e2e keeps the one it starts to
 * itself, and its address. */
const opened = (executable: string, headed: boolean) =>
  Effect.gen(function* () {
    if (!existsSync(executable))
      return yield* Effect.fail(
        new SessionStartError(
          `The Chromium of the project's e2e is not installed. Run "npx e2e-web install chromium".`
        )
      );
    const profile = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () => mkdtemp(join(tmpdir(), "ayme-session-")),
        catch: failed("The browser's profile folder could not be made."),
      }),
      (folder) =>
        Effect.promise(() =>
          rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(
            () => {}
          )
        )
    );
    const chromium = yield* Effect.acquireRelease(
      Effect.sync(() =>
        spawn(executable, argumentsOf(profile, headed), { stdio: "ignore" })
      ),
      (running) =>
        Effect.suspend(() => {
          running.kill();
          return exited(running);
        })
    );
    return yield* devToolsAddress(profile, exited(chromium));
  });

/** The socket of the browser at `address`, which e2e connects to. */
const socketOf = async (address: string) => {
  if (/^wss?:/.test(address)) return address;
  const answer = await fetch(new URL("json/version", `${address}/`));
  const { webSocketDebuggerUrl } = (await answer.json()) as {
    webSocketDebuggerUrl: string;
  };
  return webSocketDebuggerUrl;
};

/** e2e's engine on the browser at `address`, and ayme's own connection
 * beside it. Both let go of the browser as the scope closes. */
const connected = ({ web, launch }: ProjectE2E, address: string) =>
  Effect.gen(function* () {
    const socket = yield* Effect.tryPromise({
      try: () => socketOf(address),
      catch: failed(`ayme could not reach the browser at ${address}.`),
    });
    const endpoint = () => Promise.resolve(socket);
    const held = heldEngine(
      web({
        // Never opened: ayme takes the tabs there are, as they stand.
        app: { url: "http://localhost" },
        viewport: null,
        // The one way e2e works in a browser's own profile instead of a
        // context of its own, where no other automation would see the page.
        connect: { cdpEndpoint: endpoint, reconnectEndpoint: endpoint },
      })
    );
    const context = yield* release(
      () => launch(held.engine),
      (launched) => launched[Symbol.asyncDispose](),
      "The project's e2e could not connect to the browser."
    );
    // A dialog is the project's browser automation's to answer, so e2e must
    // neither answer it nor fail the next call for it.
    yield* Effect.promise(() => context.onDialog(() => new Promise(() => {})));
    const devtools = yield* release(
      () => connectDevTools(socket),
      (connection) => Promise.resolve(connection.close()),
      "ayme could not connect to the browser."
    );
    const tabs = followTabs(devtools, context, held.tabs());
    yield* Effect.tryPromise({
      try: () => tabs.ready,
      catch: failed("ayme could not list the browser's tabs."),
    });
    return { tabs, devtools };
  });

const release = <A>(
  get: () => Promise<A>,
  end: (got: A) => PromiseLike<void>,
  what: string
): Effect.Effect<A, SessionStartError, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.tryPromise({ try: get, catch: failed(what) }),
    (got) => Effect.promise(async () => end(got)).pipe(Effect.ignoreCause)
  );

/** The browser of a Session on the e2e of the project, whose `@e2e-dev/web`
 * is the folder `web`: its Page Objects act through e2e's engine, and ayme
 * reads the page over a DevTools connection of its own. */
export const e2eBrowser = (web: string): Layer.Layer<SessionBrowser> =>
  Layer.succeed(SessionBrowser, {
    get: (request) =>
      Effect.gen(function* () {
        const e2e = yield* loadE2E(web);
        const address =
          "open" in request
            ? yield* opened(e2e.executable, request.open.headed)
            : request.join.cdp;
        const { tabs, devtools } = yield* connected(e2e, address);
        const url = "open" in request ? request.open.url : undefined;
        if (url !== undefined)
          yield* Effect.tryPromise({
            try: () => tabs.pages()[0]!.goto(url),
            catch: failed(`Chromium opened, but ${url} did not load.`),
          });
        const browser = tabs.browser as Browser;
        watchDialogs(browser);
        return {
          address,
          // Nothing of e2e.config.ts reaches the browser yet.
          unapplied: [],
          gone: Effect.promise(() => devtools.closed),
          host: (pageObjects, { window }) =>
            hostTabs(
              browser,
              address,
              // The runtime registers its `ayme-ref` selectors here, which
              // only ayme's own page reads.
              { register: () => Promise.resolve() },
              pageObjects as NodePageObjects,
              window,
              (page: Page) => tabs.screenOf(page as unknown as TabPage)
            ),
        };
      }),
  });
