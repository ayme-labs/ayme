// SPIKE (one window), do not merge: the Inspector window `ayme open --inspect`
// opens beside the app. It is a second Chromium of the project's Playwright,
// because the Recorder records every page of the Session's browser.
import type { ProjectPlaywright } from "@ayme-dev/browser";
import { Effect, type Scope } from "effect";
import type { Browser, BrowserContext, Page } from "playwright-core";

import { SessionStartError } from "../../../session/domain";

const WINDOW = { width: 520, height: 900 };

/** The browser window that shows `page`: where it is on the screen, and a
 * way to move it. */
async function browserWindow(page: Page) {
  const devtools = await page.context().newCDPSession(page);
  const { windowId, bounds } = await devtools.send(
    "Browser.getWindowForTarget"
  );
  return {
    bounds: { left: 0, top: 0, width: 0, height: 0, ...bounds },
    move: (to: { left?: number; width?: number; height?: number }) =>
      devtools.send("Browser.setWindowBounds", { windowId, bounds: to }),
  };
}

/** Moves `window` to the right edge of the screen when it does not fit
 * beside `app`, and narrows `app` to what is left of it: on a laptop's
 * screen Chromium's own first window leaves no room for a second. */
async function fit(
  app: Awaited<ReturnType<typeof browserWindow>>,
  page: Page
): Promise<void> {
  const screen = await page.evaluate(() => {
    const { screen } = globalThis as unknown as {
      screen: Record<"availLeft" | "availWidth", number>;
    };
    return { right: screen.availLeft + screen.availWidth };
  });
  const left = screen.right - WINDOW.width;
  if (app.bounds.left + app.bounds.width <= left) return;
  await app.move({ width: left - app.bounds.left });
  await (await browserWindow(page)).move({ left });
}

async function launch(
  { playwright }: ProjectPlaywright,
  app: Browser,
  address: string
): Promise<BrowserContext> {
  const beside = await browserWindow(app.contexts()[0]!.pages()[0]!);
  const { left, top, width } = beside.bounds;
  // No profile folder is named, so Playwright makes one and removes it when
  // the browser closes and when this process exits.
  const context = await playwright.chromium.launchPersistentContext("", {
    headless: false,
    channel: "chromium",
    args: [
      `--app=${address}`,
      `--window-size=${WINDOW.width},${WINDOW.height}`,
      `--window-position=${left + width},${top}`,
      // No bar about missing Google API keys.
      "--test-type=",
    ],
    // No bar that says a test controls the window: a person does.
    ignoreDefaultArgs: ["--enable-automation"],
    // The window looks as in the person's own browser: Playwright would
    // otherwise emulate a light theme and a fixed size.
    viewport: null,
    colorScheme: null,
    reducedMotion: null,
    forcedColors: null,
    contrast: null,
    // Signals belong to the Session's process, which ends the window.
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  // On macOS a Chromium outlives its last window, so the person who closes
  // the window would keep its icon in the Dock.
  const page = context.pages()[0]!;
  page.once("close", () => void close(context));
  // Where the windows are is a nicety: the window that opened stays.
  await fit(beside, page).catch(() => {});
  return context;
}

const close = (context: BrowserContext) => context.close().catch(() => {});

/** Opens the Inspector window at `address` to the right of the window of
 * `app`, without tabs or an address bar. The scope closes it, unless the
 * person did. */
export const openWindowBeside = (
  found: ProjectPlaywright,
  app: Browser,
  address: string
): Effect.Effect<void, SessionStartError, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.suspend(() => {
      const opening = launch(found, app, address);
      return Effect.tryPromise({
        try: () => opening,
        catch: (cause) =>
          new SessionStartError(
            cause instanceof Error ? cause.message : String(cause)
          ),
      }).pipe(
        // So that ayme close stops a start at once (rule 1).
        Effect.onInterrupt(() =>
          Effect.sync(() => void opening.then(close, () => {}))
        )
      );
    }),
    (context) => Effect.promise(() => close(context)),
    { interruptible: true }
  ).pipe(Effect.asVoid);
