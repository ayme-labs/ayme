import { basename } from "node:path";
import {
  findPlaywrightConfig,
  playwrightConfigSettings,
} from "@ayme-dev/browser";
import { Effect } from "effect";

import { SessionStartError } from "../../session/domain";

// Playwright MCP's and Playwright CLI's defaults, so that an action waits as
// long as the browser automation beside ayme does. Playwright's own 30
// seconds held an agent that long on each tool whose element cannot be
// acted on.
const ACTION_LIMIT = 5_000;
const NAVIGATION_LIMIT = 60_000;

/** What a Session sets on the project's Playwright: the project's test id
 * attribute, base URL and locateOnlyVisible, when its config names them,
 * and how long a call that names no timeout waits. */
export type SessionPlaywrightSettings = {
  readonly testIdAttribute?: string;
  readonly baseURL?: string;
  readonly locateOnlyVisible?: boolean;
  readonly actionTimeout: number;
  readonly navigationTimeout: number;
};

/** The settings of the Playwright Test config in `projectDir`, read once,
 * at the Session's start; ayme's limits where it sets none, or where there
 * is no config. A config that cannot be used fails the start. */
export const projectSettings = (
  projectDir: string
): Effect.Effect<SessionPlaywrightSettings, SessionStartError> =>
  Effect.suspend(() => {
    const config = findPlaywrightConfig(projectDir);
    if (config === undefined)
      return Effect.succeed({
        actionTimeout: ACTION_LIMIT,
        navigationTimeout: NAVIGATION_LIMIT,
      });
    return Effect.tryPromise({
      try: () => playwrightConfigSettings(config, projectDir),
      catch: (cause) =>
        new SessionStartError(
          `${cause instanceof Error ? cause.message : String(cause)}\nA Session reads testIdAttribute, actionTimeout, navigationTimeout, baseURL and locateOnlyVisible from the project's ${basename(config)}: it must load, and its Playwright projects must agree on each of them.`
        ),
    }).pipe(
      Effect.map(
        ({
          testIdAttribute,
          actionTimeout,
          navigationTimeout,
          baseURL,
          locateOnlyVisible,
        }) => ({
          ...(testIdAttribute === undefined ? {} : { testIdAttribute }),
          ...(baseURL === undefined ? {} : { baseURL }),
          ...(locateOnlyVisible === undefined ? {} : { locateOnlyVisible }),
          actionTimeout: actionTimeout ?? ACTION_LIMIT,
          navigationTimeout: navigationTimeout ?? NAVIGATION_LIMIT,
        })
      )
    );
  });

/** The options in `settings` that a browser ayme joins does not get: its
 * contexts exist already, and Playwright's public API cannot set them. */
export const unappliedOnJoin = (
  settings: SessionPlaywrightSettings
): string[] =>
  (["baseURL", "locateOnlyVisible"] as const).filter(
    (option) => settings[option] !== undefined
  );
