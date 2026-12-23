import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect, Schedule } from "effect";

import { SessionStartError } from "../../session/domain";

/** The address of the DevTools protocol of the Chromium whose profile is
 * `profile`, on the port it picked. Chromium writes the port just after
 * the line Playwright's launch waits for, so the launch can resolve before
 * the file exists: this reads it until its first line is a port, for at
 * most `seconds`, and stops when `gone` completes. */
export const devToolsAddress = (
  profile: string,
  gone: Effect.Effect<void>,
  seconds = 10
): Effect.Effect<string, SessionStartError> =>
  Effect.suspend(() => {
    // The last read that failed other than on a file not written yet, whose
    // error explains the bound running out better than a late Chromium.
    let unreadable: Error | undefined;
    const writtenPort = Effect.tryPromise(async () => {
      const file = await readFile(
        join(profile, "DevToolsActivePort"),
        "utf8"
      ).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") unreadable = error;
        throw error;
      });
      const port = /^(\d+)\n/.exec(file)?.[1];
      if (port === undefined) throw new Error("No port yet.");
      return port;
    });
    return Effect.raceFirst(
      writtenPort.pipe(
        Effect.retry(Schedule.spaced("10 millis")),
        Effect.timeoutOrElse({
          duration: `${seconds} seconds`,
          orElse: () =>
            Effect.fail(
              new SessionStartError(
                unreadable === undefined
                  ? `Chromium opened, but did not write the address of its DevTools protocol into its profile within ${seconds} seconds. Run ayme open again.`
                  : `Chromium opened, but ayme could not read the address of its DevTools protocol from its profile within ${seconds} seconds. ${unreadable.message}`
              )
            ),
        }),
        Effect.map((port) => `http://127.0.0.1:${port}`)
      ),
      gone.pipe(
        Effect.andThen(
          Effect.fail(
            new SessionStartError(
              "Chromium closed before ayme could read its address. Run ayme open again."
            )
          )
        )
      )
    );
  });
