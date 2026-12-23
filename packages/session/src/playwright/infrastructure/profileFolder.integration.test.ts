import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, expect, it, vi } from "vitest";

// The real file system, but for a disk that fills up, which no test can
// otherwise reach.
const disk = vi.hoisted(() => ({ full: false }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  const writeFile: typeof real.writeFile = async (...args) => {
    if (disk.full) throw new Error("ENOSPC: no space left on device, write");
    return real.writeFile(...args);
  };
  return { ...real, writeFile };
});

import { profileFolder } from "./profileFolder";

afterEach(() => {
  disk.full = false;
  vi.unstubAllEnvs();
});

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

it("a profile whose preferences cannot be written fails the start, saying why, and leaves no folder behind", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "ayme-profile-folder-"));
  vi.stubEnv("TMPDIR", temporary);
  disk.full = true;

  const failure = await Effect.runPromise(
    Effect.flip(Effect.scoped(profileFolder))
  );
  const left = await readdir(temporary);
  await rm(temporary, { recursive: true });

  expect(failure.message).toBe(
    "The browser's profile folder could not be made. ENOSPC: no space left on device, write"
  );
  expect(left).toEqual([]);
});
