import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Exit, Fiber } from "effect";
import { afterEach, beforeEach, expect, it } from "vitest";

import { SessionStartError } from "../../session/domain";
import { devToolsAddress } from "./devToolsAddress";

let profile: string;
beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "ayme-session-devtools-"));
});
afterEach(() => rm(profile, { recursive: true }));

/** Writes `content` as Chromium does: a temporary file, then a rename. */
async function write(content: string) {
  await writeFile(join(profile, "DevToolsActivePort.tmp"), content);
  await rename(
    join(profile, "DevToolsActivePort.tmp"),
    join(profile, "DevToolsActivePort")
  );
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it("answers with the address once Chromium writes it after the first read", async () => {
  const address = Effect.runPromise(devToolsAddress(profile, Effect.never));
  await pause(100);
  await write("40123\n/devtools/browser/0b7d");

  await expect(address).resolves.toBe("http://127.0.0.1:40123");
});

it.each([
  ["empty", "\n40999\n"],
  ["half-written", "401"],
])("reads on while the first line is %s", async (_, firstWrite) => {
  await write(firstWrite);
  const address = Effect.runPromise(devToolsAddress(profile, Effect.never));
  await pause(100);
  await write("40123\n/devtools/browser/0b7d");

  await expect(address).resolves.toBe("http://127.0.0.1:40123");
});

it("fails with what happened when Chromium never writes it", async () => {
  await expect(
    Effect.runPromise(devToolsAddress(profile, Effect.never, 0.2))
  ).rejects.toEqual(
    new SessionStartError(
      "Chromium opened, but did not write the address of its DevTools protocol into its profile within 0.2 seconds. Run ayme open again."
    )
  );
});

it("fails with the read's own error when the file cannot be read", async () => {
  await mkdir(join(profile, "DevToolsActivePort"));

  await expect(
    Effect.runPromise(devToolsAddress(profile, Effect.never, 0.2))
  ).rejects.toThrow(
    /^Chromium opened, but ayme could not read the address of its DevTools protocol from its profile within 0\.2 seconds\. EISDIR: /
  );
});

it("fails once, at once, when Chromium closes during the wait", async () => {
  const gone = Effect.sleep("100 millis");

  await expect(
    Effect.runPromise(devToolsAddress(profile, gone))
  ).rejects.toEqual(
    new SessionStartError(
      "Chromium closed before ayme could read its address. Run ayme open again."
    )
  );
});

it("lets an interruption end the wait, and the start's scope close", async () => {
  let released = false;
  const exit = await Effect.runPromise(
    Effect.gen(function* () {
      const start = yield* Effect.forkChild(
        Effect.scoped(
          Effect.gen(function* () {
            yield* Effect.acquireRelease(Effect.void, () =>
              Effect.sync(() => {
                released = true;
              })
            );
            return yield* devToolsAddress(profile, Effect.never);
          })
        )
      );
      yield* Effect.sleep("100 millis");
      yield* Fiber.interrupt(start);
      return yield* Fiber.await(start);
    })
  );

  expect(Exit.hasInterrupts(exit)).toBe(true);
  expect(released).toBe(true);
});
