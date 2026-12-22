// SPIKE (one window), do not merge: the Recorder a Session's Inspector window
// starts. It is `ayme capture --cdp` on the Session's own browser, run as a
// child of the Session's process, so the Recorder stays the program it is
// (ADR-0077) and the window opens its channel itself.
import { spawn, type ChildProcess } from "node:child_process";

/** The Recorder of one Session, started when a window asks. */
export interface RecorderHost {
  /** The channel of the Recorder that runs, such as
   * `ws://127.0.0.1:53124/channel`; null while none does. */
  readonly channel: () => string | null;
  /** Starts a Recorder on the Session's browser, or gives the one that
   * runs. Rejects with what the Recorder printed when it did not start. */
  readonly start: () => Promise<string>;
  /** Ends the Recorder as Ctrl+C does: it saves what it has. */
  readonly close: () => void;
}

const WINDOW_LINE = /Recorder UI: (\S+)/;

export function recorderHost({
  command,
  projectDir,
  name,
  address,
  origin,
  refusal,
}: {
  /** The `ayme` command as this process runs it: Node, then its file. */
  readonly command: readonly [string, ...string[]];
  readonly projectDir: string;
  /** The Session's name, which the Recorder reads its Page Objects from. */
  readonly name: string;
  /** The address of the Session's browser, once it started. */
  readonly address: () => Promise<string>;
  /** The origin of the Session's Inspector window. */
  readonly origin: () => string;
  /** Why no Recorder may start now, when there is a reason. */
  readonly refusal: () => Promise<string | undefined>;
}): RecorderHost {
  type Running = {
    child?: ChildProcess;
    channel?: string;
    started: Promise<string>;
  };
  let running: Running | undefined;

  const start = (): Promise<string> => {
    if (running) return running.started;
    const mine: Running = { started: Promise.resolve("") };
    mine.started = address().then(
      (cdp) =>
        new Promise<string>((resolve, reject) => {
          const [node, ...rest] = command;
          const child = spawn(node, [...rest, "capture", `--cdp=${cdp}`], {
            cwd: projectDir,
            env: {
              ...process.env,
              AYME_SESSION: name,
              AYME_SPIKE_WINDOW_ORIGIN: origin(),
            },
            stdio: ["ignore", "pipe", "pipe"],
          });
          mine.child = child;
          let printed = "";
          const read = (chunk: Buffer) => {
            if (mine.channel !== undefined) return;
            printed += chunk.toString();
            const found = WINDOW_LINE.exec(printed);
            if (!found) return;
            mine.channel = `${found[1]!.replace(/^http/, "ws")}channel`;
            resolve(mine.channel);
          };
          child.stdout.on("data", read);
          child.stderr.on("data", read);
          child.once("error", (cause) => reject(cause));
          child.once("exit", () => {
            // The next Record starts a new Recorder: this one's recording
            // is saved, or it never started.
            if (running === mine) running = undefined;
            reject(
              new Error(printed.trim() || "The Recorder ended as it started.")
            );
          });
        })
    );
    running = mine;
    // A start that failed is asked for again by the next Record.
    mine.started.catch(() => {
      if (running === mine) running = undefined;
    });
    return mine.started;
  };

  return {
    channel: () => running?.channel ?? null,
    // Asked on every Record, also while a Recorder runs: a tab opened since
    // would be recorded just the same.
    start: async () => {
      const refused = await refusal();
      if (refused !== undefined) throw new Error(refused);
      return start();
    },
    close: () => void running?.child?.kill("SIGTERM"),
  };
}
