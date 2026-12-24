import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  browser,
  navigatedToInvalidUrl,
  projectPlaywright,
  type ProjectPlaywright,
} from "@ayme-dev/browser";
import { Effect, Layer } from "effect";
import type { Browser, BrowserContext } from "playwright-core";

import { SessionBrowser } from "../../../session/application";
import { refusedUrlNote, SessionStartError } from "../../../session/domain";
import type { NodePageObjects } from "../../../page-objects/infrastructure";
import { devToolsAddress } from "../devToolsAddress";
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

/** Why the start's own page did not load, with the note a failed Run gets
 * when the browser refused a relative URL. */
const urlNotLoaded =
  (url: string, unapplied: readonly string[]) => (cause: unknown) => {
    const { message } = startFailed(
      `Chromium opened, but ${url} did not load.`
    )(cause);
    const note = navigatedToInvalidUrl(message)
      ? refusedUrlNote(unapplied, true)
      : undefined;
    return new SessionStartError(
      note === undefined ? message : `${message.trimEnd()}\n${note}`
    );
  };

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
  { baseURL, locateOnlyVisible, disagreed = [] }: SessionPlaywrightSettings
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
        catch: urlNotLoaded(url, disagreed),
      });
    return {
      playwrightBrowser,
      address: yield* devToolsAddress(profile, goneFrom(playwrightBrowser)),
      unapplied: disagreed,
    };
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
        const { playwrightBrowser, address, unapplied } =
          "open" in request
            ? yield* opened(found, request.open, settings)
            : yield* joined(found, request.join.cdp, settings);
        watchDialogs(playwrightBrowser);
        limitWaits(playwrightBrowser, settings);
        return {
          address,
          unapplied,
          disagreed: settings.disagreed ?? [],
          refusedUrlIn: navigatedToInvalidUrl,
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
