import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { expect, it } from "vitest";

import { profileFolder } from "./profileFolder";

it("starts a profile with Chromium's leaked-password check off, and removes it with the browser", async () => {
  const { folder, preferences } = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const folder = yield* profileFolder;
        const preferences = yield* Effect.promise(() =>
          readFile(join(folder, "Default", "Preferences"), "utf8")
        );
        return { folder, preferences };
      })
    )
  );

  expect(JSON.parse(preferences)).toEqual({
    profile: { password_manager_leak_detection: false },
  });
  expect(existsSync(folder)).toBe(false);
});
