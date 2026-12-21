import type { SessionAnswer } from "./requests";

/** What `ayme mcp` asks of the recording on a Session's browser. The
 * developer's own commands, Finish among them, go over its window's channel,
 * never here. */
export type RecordingRequest =
  /** Starts one, unless one runs. */
  | { readonly start: Readonly<Record<never, never>> }
  /** The one that runs, with the address of its window's channel, whose
   * token admits a window of a chat: only the commands' socket carries it. */
  | { readonly status: Readonly<Record<never, never>> };

/** How a recording ended, as the Recorder tells it: what the Session reads
 * of the Recorder's own outcome. */
export type RecordingOutcome =
  | { readonly kind: "saved"; readonly folder: string }
  | { readonly kind: "empty" }
  | { readonly kind: "failed"; readonly reason: string };

/** A recording that runs. */
export type RunningRecording = {
  /** Its name in the tool's result and in the page. No secret. */
  readonly id: string;
  /** Its window's own address, to open in a browser. */
  readonly windowUrl: string;
  /** Its window's channel, with the token that admits a window of a chat. */
  readonly socket: string;
};

/** How the recording `id` ended, in the words `ayme capture` prints. */
export function recordingEnded(id: string, outcome: RecordingOutcome): string {
  switch (outcome.kind) {
    case "saved":
      return `Recording ${id} ended. Recording package: ${outcome.folder}/package.yaml`;
    case "empty":
      return `Recording ${id} ended empty; no recording package was created.`;
    case "failed":
      return `Recording ${id} failed: ${outcome.reason}`;
  }
}

/** What is left to say of the recording `id` when its Session's process
 * was stopped before it could save it, as a kill does. */
export const recordingLost = (id: string): string =>
  `Recording ${id} was lost: its Session's process was stopped before it could save it.`;

/** Why a Session that an ayme from before recordings started cannot record,
 * with the command that `ends` it: its process runs that ayme until it
 * ends. */
export const recordingUnknown = (ends: string): SessionAnswer => ({
  ok: false,
  text: `This Session was started by an older ayme, which cannot record. ${ends} ends it; the next one records.`,
});

/** The answer to the start of the recording `id`. The window's script knows
 * its own recording by this text's first sentence (`windowFor` in the
 * recorder window's agentAppMount.tsx): change both together. An Agent App
 * that shows no MCP Apps does not say so when it connects, as Claude Code
 * does not, so the text names the window's own address for that case. */
export const recordingStarted = ({
  id,
  windowUrl,
}: RunningRecording): SessionAnswer => ({
  ok: true,
  text: `Recording ${id} started. Its Recorder shows in this chat when the Agent App shows MCP Apps; if the developer sees none, they can open ${windowUrl} in a browser. It records what the developer does in the Session's browser. When the developer presses Finish, the Recorder's window sends a message here with the Recording Package's path; nothing to wait for until then. If the developer says they finished and no message came, ayme_capture_status with recording ${id} tells how it ended.`,
});

/** The answer to a start while the recording `id` runs, whoever asked for
 * that one. */
export const recordingRuns = ({
  id,
  windowUrl,
}: RunningRecording): SessionAnswer => ({
  ok: true,
  text: `Recording ${id} already runs, and a Session records one at a time. Its Recorder shows in the chat that started it; if the developer does not see it, they can open ${windowUrl} in a browser.`,
});

const runs = (id: string) =>
  `Recording ${id} runs: the developer has not finished it.`;

/** The answer to a status: the recording that runs, if one does. How the
 * others ended is in the folder's records, which outlive the Session. */
export const recordingStatus = (
  running: RunningRecording | undefined
): SessionAnswer => ({
  ok: true,
  text: running ? runs(running.id) : "No recording runs.",
  ...(running ? { data: { running } } : {}),
});

/** What a folder's recordings come to. */
export type Recordings = {
  /** The one that runs on the Session's browser, if one does. */
  readonly running?: RunningRecording;
  /** What to say of the last ones that do not, the last one last: how each
   * ended, or that it was lost. */
  readonly ended: readonly (readonly [id: string, how: string])[];
};

/** What `ayme_capture_status` tells of a folder's recordings: of the one
 * `asked` for by its id, since another chat of the folder may have started
 * another since, or else of the one that runs or ended last. */
export function recordingsTold(
  { running, ended }: Recordings,
  asked: string | undefined
): string {
  if (running && (asked ?? running.id) === running.id) return runs(running.id);
  if (asked === undefined)
    return (
      ended.at(-1)?.[1] ??
      "No recording ran on this folder's Session. ayme_capture starts one."
    );
  return (
    ended.find(([id]) => id === asked)?.[1] ??
    `Nothing is kept of a recording ${asked} on this folder's Session.`
  );
}
