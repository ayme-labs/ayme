// The Recorder as a Session's process runs it. Loaded only once a recording
// is asked for (session.ts), so a Session that records nothing loads none of
// the Recorder.
import { randomBytes } from "node:crypto";
import { startRecorder } from "@ayme-dev/recorder";
import type { SessionRecorder } from "@ayme-dev/session";

import type { CaptureFiles } from "./capture";

/** Starts a Recorder that joins the Session's browser at `address` on a
 * connection of its own, with its window served from `files`. */
export async function startSessionRecorder(
  address: string,
  files: CaptureFiles
): Promise<SessionRecorder> {
  const token = randomBytes(24).toString("base64url");
  const recorder = await startRecorder({
    projectDir: process.cwd(),
    browser: { attach: { cdpEndpoint: address } },
    window: { folder: files.window, token },
    toolbar: { script: files.toolbar },
  });
  const windowUrl = recorder.windowUrl!;
  const channel = new URL("channel", windowUrl);
  channel.protocol = "ws:";
  channel.searchParams.set("token", token);
  return {
    windowUrl,
    socket: channel.href,
    end: () => recorder.end(),
    done: recorder.done,
  };
}
