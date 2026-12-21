import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect, Schedule } from "effect";

import { SessionStartError } from "../../session/domain";

/** The port on the first line of the `DevToolsActivePort` file in
 * `profile`, which fails until Chromium has written it whole. */
const writtenPort = (profile: string) =>
  Effect.tryPromise(async () => {
    const file = await readFile(join(profile, "DevToolsActivePort"), "utf8");
    const port = /^(\d+)\n/.exec(file)?.[1];
    if (port === undefined) throw new Error("No port yet.");
    return port;
  });

/** The address of the DevTools protocol of the Chromium whose profile is
 * `profile`, on the port it picked. Chromium writes the port just after
 * the line Playwright's launch waits for, so the launch can resolve before
 * the file exists: this reads it until it is there, for at most `seconds`,
 * and stops when `gone` completes. */
export const devToolsAddress = (
  profile: string,
  gone: Effect.Effect<void>,
  seconds = 10
): Effect.Effect<string, SessionStartError> =>
  Effect.raceFirst(
    writtenPort(profile).pipe(
      Effect.retry(Schedule.spaced("10 millis")),
      Effect.timeoutOrElse({
        duration: `${seconds} seconds`,
        orElse: () =>
          Effect.fail(
            new SessionStartError(
              `Chromium opened, but did not write the address of its DevTools protocol into its profile within ${seconds} seconds.`
            )
          ),
      }),
      Effect.map((port) => `http://127.0.0.1:${port}`)
    ),
    gone.pipe(
      Effect.andThen(
        Effect.fail(
          new SessionStartError(
            "Chromium closed before ayme could read its address."
          )
        )
      )
    )
  );
