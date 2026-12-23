import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";

import { SessionStartError } from "../../session/domain";

/** What a fresh profile starts with, in Chromium's own preferences file.
 * Chromium checks each password a page takes against known leaks, and after
 * a sign-in with a leaked one, as test accounts often have, its "Change your
 * password" dialog takes every later click on the page. Headless, nothing
 * shows it. No command-line switch turns that off. */
const PREFERENCES = { profile: { password_manager_leak_detection: false } };

async function make(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "ayme-session-"));
  await mkdir(join(folder, "Default"));
  await writeFile(
    join(folder, "Default", "Preferences"),
    JSON.stringify(PREFERENCES)
  );
  return folder;
}

/** A folder of its own for the browser's profile, removed with it. */
export const profileFolder = Effect.acquireRelease(
  Effect.tryPromise({
    try: make,
    catch: (cause) =>
      new SessionStartError(
        `The browser's profile folder could not be made. ${cause instanceof Error ? cause.message : String(cause)}`
      ),
  }),
  (folder) =>
    Effect.promise(() =>
      rm(folder, { recursive: true, force: true }).catch(() => {})
    )
);
