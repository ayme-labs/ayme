import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  browser,
  projectPlaywright,
  type ProjectPlaywright,
} from "@ayme-dev/browser";
import { Effect, Layer } from "effect";
import type { Browser, BrowserContext } from "playwright-core";

import { SessionBrowser } from "../../../session/application";
import { SessionStartError } from "../../../session/domain";
import type { NodePageObjects } from "../../../page-objects/infrastructure";
import {
  projectSettings,
  type SessionPlaywrightSettings,
  unappliedOnJoin,
} from "../projectSettings";
import { sessionStartError } from "../startErrors";
import { hostTabs, watchDialogs } from "./tabHost";

const startFailed = (what: string) => (cause: unknown) =>
  new SessionStartError(
    `${what} ${cause instanceof Error ? cause.message : String(cause)}`
  );

/** A folder of its own for the browser's profile, removed with it. */
const profileFolder = Effect.acquireRelease(
  Effect.tryPromise({
    try: () => mkdtemp(join(tmpdir(), "ayme-session-")),
    catch: startFailed("The browser's profile folder could not be made."),
  }),
  (folder) =>
    Effect.promise(() =>
      rm(folder, { recursive: true, force: true }).catch(() => {})
    )
);

/** The address of the browser's DevTools protocol, on the port Chromium
 * picked and wrote into its profile. */
const addressOf = (profile: string) =>
  Effect.tryPromise({
    try: () => readFile(join(profile, "DevToolsActivePort"), "utf8"),
    catch: startFailed("Chromium opened, but its address could not be read."),
  }).pipe(Effect.map((file) => `http://127.0.0.1:${file.split("\n")[0]}`));

const goneFrom = (playwrightBrowser: Browser) =>
  Effect.callback<void>((resume) => {
    playwrightBrowser.once("disconnected", () => resume(Effect.void));
    if (!playwrightBrowser.isConnected()) resume(Effect.void);
  });

/** A browser ayme opens, at `url` when given, whose pages get the
 * project's `baseURL` and `locateOnlyVisible` on ayme's own connection. */
const opened = (
  found: ProjectPlaywright,
  { url, headed }: { readonly url?: string; readonly headed: boolean },
  {
    baseURL,
    locateOnlyVisible,
  }: Pick<SessionPlaywrightSettings, "baseURL" | "locateOnlyVisible">
) =>
  Effect.gen(function* () {
    const profile = yield* profileFolder;
    // Port 0: Chromium picks a free one, so no other process can take it
    // in between.
    // Every dialog is the developer's browser automation's to answer.
    const { playwrightBrowser } = yield* browser(found, {
      open: {
        headed,
        debugPort: 0,
        profile,
        leaveDialogsOpen: true,
        baseURL,
        locateOnlyVisible,
        // So the Inspector can list and run the WebMCP tools a page
        // registers itself.
        webMcp: true,
      },
    }).pipe(Effect.mapError(sessionStartError));
    // The Tab the browser opened on.
    const page = playwrightBrowser.contexts()[0]!.pages()[0]!;
    // Once the navigation commits: a dialog the page opens while it loads
    // is the browser automation's to answer, which it can only do once the
    // start is answered with the address. Playwright's own navigation
    // timeout bounds a server that never answers.
    if (url !== undefined)
      yield* Effect.tryPromise({
        try: () => page.goto(url, { waitUntil: "commit" }),
        catch: startFailed(`Chromium opened, but ${url} did not load.`),
      });
    return {
      playwrightBrowser,
      address: yield* addressOf(profile),
      headless: !headed,
      unapplied: [],
    };
  });

/** Whether a joined browser says it is headless: Chromium puts
 * "HeadlessChrome" in the user agent it reports for itself, as the headless
 * shell and as the full build run headless, unless it was started with a
 * user agent of its own. One that does not answer is taken to show a
 * window. */
const saysHeadless = (playwrightBrowser: Browser) =>
  Effect.promise(async () => {
    try {
      const devTools = await playwrightBrowser.newBrowserCDPSession();
      const { userAgent } = await devTools.send("Browser.getVersion");
      await devTools.detach();
      return userAgent.includes("HeadlessChrome");
    } catch {
      return false;
    }
  });

/** A running browser ayme joins at `cdp`, without Playwright's defaults,
 * which does not get the options of `settings` that `unappliedOnJoin`
 * names. */
const joined = (
  found: ProjectPlaywright,
  cdp: string,
  settings: SessionPlaywrightSettings
) =>
  Effect.gen(function* () {
    const { playwrightBrowser } = yield* browser(found, {
      join: { cdp, leaveDialogsOpen: true },
    }).pipe(Effect.mapError(sessionStartError));
    return {
      playwrightBrowser,
      address: cdp,
      headless: yield* saysHeadless(playwrightBrowser),
      unapplied: unappliedOnJoin(settings),
    };
  });

/** Limits each wait of Playwright on the pages of `browser` that names no
 * timeout itself, in contexts made later too. The limits belong to ayme's
 * own connection: a joined browser's other connections keep theirs. */
function limitWaits(
  browser: Browser,
  { actionTimeout, navigationTimeout }: SessionPlaywrightSettings
): void {
  const limit = (context: BrowserContext) => {
    context.setDefaultTimeout(actionTimeout);
    context.setDefaultNavigationTimeout(navigationTimeout);
  };
  browser.contexts().forEach(limit);
  browser.on("context", limit);
}

/** The browser of a Session, on the Playwright of the project in
 * `projectDir`. */
export const stockBrowser = (projectDir: string): Layer.Layer<SessionBrowser> =>
  Layer.succeed(SessionBrowser, {
    get: (request) =>
      Effect.gen(function* () {
        const found = yield* projectPlaywright(projectDir).pipe(
          Effect.mapError(sessionStartError)
        );
        // Before the browser starts: a config that cannot be used fails the
        // start with no browser to close.
        const settings = yield* projectSettings(projectDir, "join" in request);
        if (settings.testIdAttribute !== undefined)
          found.playwright.selectors.setTestIdAttribute(
            settings.testIdAttribute
          );
        const { playwrightBrowser, address, headless, unapplied } =
          "open" in request
            ? yield* opened(found, request.open, settings)
            : yield* joined(found, request.join.cdp, settings);
        watchDialogs(playwrightBrowser);
        limitWaits(playwrightBrowser, settings);
        return {
          address,
          headless,
          unapplied,
          gone: goneFrom(playwrightBrowser),
          // The Session hands its Tabs the Page Objects the project's build
          // gave.
          host: (pageObjects, { window }) =>
            hostTabs(
              playwrightBrowser,
              address,
              found.playwright.selectors,
              pageObjects as NodePageObjects,
              window
            ),
        };
      }),
  });
