import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { SnapshotId, TracePosition } from "../../timeline/domain";

// The stock trace tool, `playwright trace`, run through the project's own
// Playwright. It is how the engine learns the numbers a reader opens the
// recording's snapshots by: the tool's own numbering, which no archive
// reader can guess.

export type ToolRun = {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
};

/** Runs `playwright trace <args>` with Playwright's own command line, in a
 * folder of its own: the tool keeps what it has opened per folder. Aborting
 * `signal` ends the run, so a recorder that is done is not held open by it. */
export function runTraceTool(
  cli: string,
  args: readonly string[],
  cwd: string,
  signal?: AbortSignal
): Promise<ToolRun> {
  return new Promise((resolve) => {
    // A process group of its own, which the terminal's Ctrl+C to `ayme
    // capture` does not reach: the save waits for the numbering instead,
    // within its own time limit (#1756).
    const tool = spawn(process.execPath, [cli, "trace", ...args], {
      cwd,
      detached: true,
    });
    let stdout = "";
    let stderr = "";
    tool.stdout.setEncoding("utf8").on("data", (part) => (stdout += part));
    tool.stderr.setEncoding("utf8").on("data", (part) => (stderr += part));
    // The whole group, as a Ctrl+C to it would end it.
    const end = () => {
      try {
        process.kill(-tool.pid!, "SIGTERM");
      } catch {
        // Already gone.
      }
    };
    // Opening a large trace takes a while. A tool that hangs is let go.
    const hung = setTimeout(end, 120_000);
    signal?.addEventListener("abort", end);
    if (signal?.aborted) end();
    const ended = (code: number) => {
      clearTimeout(hung);
      signal?.removeEventListener("abort", end);
      resolve({ code, stdout, stderr });
    };
    tool.on("error", () => ended(1));
    tool.on("close", (code) => ended(code ?? 1));
  });
}

/**
 * Where each snapshot marker is, in the trace's own numbering. A marker is a
 * group named for a snapshot's id, with one call inside it, and a reader
 * opens the snapshot by the call's number: the group has no page of its own.
 * Looks for the markers of `snapshots`, and lists one only when the call is
 * there.
 */
export function positionsOfSnapshots(
  actions: string,
  snapshots: ReadonlySet<SnapshotId>
): Readonly<Record<SnapshotId, TracePosition>> {
  // "   4. 0:00.252    Evaluate   3ms": the number, the time, then the
  // action, indented one step further for each group it is inside.
  const row = /^\s*(\d+)\.\s+\S+(\s+)(\S.*?)\s{2,}\S+\s*$/;
  const rows = actions.split("\n").map((line) => row.exec(line));
  const positions: Record<SnapshotId, TracePosition> = {};
  rows.forEach((marker, index) => {
    // A marker is named for the snapshot's id, as the adapter named it.
    const id = marker?.[3] as SnapshotId | undefined;
    const call = rows[index + 1];
    if (id && snapshots.has(id) && call && call[2]!.length > marker![2]!.length)
      positions[id] = call[1]! as TracePosition;
  });
  return positions;
}

/**
 * The trace's snapshot markers and where each is: the tool opens the trace
 * and lists its actions. A tool that cannot be run, or a trace it cannot
 * read, gives none: the trace is still there to be read with the tool, only
 * the package cannot say where to look. So does a run `signal` ended.
 */
export async function snapshotPositions(
  cli: string,
  traceFile: string,
  snapshots: ReadonlySet<SnapshotId>,
  signal?: AbortSignal
): Promise<Readonly<Record<SnapshotId, TracePosition>>> {
  const cwd = await mkdtemp(join(tmpdir(), "ayme-recorder-trace-"));
  try {
    const opened = await runTraceTool(cli, ["open", traceFile], cwd, signal);
    if (opened.code !== 0) return {};
    const actions = await runTraceTool(cli, ["actions"], cwd, signal);
    return actions.code === 0
      ? positionsOfSnapshots(actions.stdout, snapshots)
      : {};
  } finally {
    // No `trace close`: in Playwright 1.62 to 1.66 it only removes the
    // `.playwright-cli/trace` folder inside `cwd`, which goes with `cwd`.
    await rm(cwd, {
      recursive: true,
      // Stryker disable next-line BooleanLiteral: equivalent, the folder is always there: mkdtemp made it above, and nothing else removes it
      force: true,
    });
  }
}
