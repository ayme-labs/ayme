import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";

import { startFailed } from "./startErrors";

/** What a fresh profile starts with, in Chromium's own preferences file.
 * Chromium checks each password a page takes against known leaks, and after
 * a sign-in with a leaked one, as test accounts often have, its "Change your
 * password" dialog takes every later click on the page. Headless, nothing
 * shows it. The switches that stop it, such as `--incognito`, change more
 * than this check. */
const PREFERENCES = { profile: { password_manager_leak_detection: false } };

async function writePreferences(folder: string): Promise<void> {
  await mkdir(join(folder, "Default"));
  await writeFile(
    join(folder, "Default", "Preferences"),
    JSON.stringify(PREFERENCES)
  );
}

const notMade = startFailed("The browser's profile folder could not be made.");

/** A folder of its own for the browser's profile, removed with it. */
export const profileFolder = Effect.acquireRelease(
  Effect.tryPromise({
    try: () => mkdtemp(join(tmpdir(), "ayme-session-")),
    catch: notMade,
  }),
  (folder) =>
    Effect.promise(() => rm(folder, { recursive: true }).catch(() => {}))
).pipe(
  // After the acquire, so that a write that fails still removes the folder.
  Effect.tap((folder) =>
    Effect.tryPromise({ try: () => writePreferences(folder), catch: notMade })
  )
);
