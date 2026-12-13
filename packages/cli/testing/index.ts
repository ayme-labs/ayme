// Test support (ADR-0057): the built `ayme` command, as a consumer gets it,
// for end-to-end tests that run it as a child process.
import { execFile, execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The file of the built `ayme` command. */
export const aymeCommand = fileURLToPath(
  new URL("../dist/cli.mjs", import.meta.url)
);

/** What one run of the command printed, and its exit code. */
export type AymeRun = {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
};

/** Runs the built `ayme` with `args` in `cwd`, and resolves once it
 * exited. `signal` stops it as Ctrl+C in its terminal would. */
export function runAyme(
  args: readonly string[],
  {
    cwd,
    env,
    signal,
  }: {
    readonly cwd: string;
    readonly env?: NodeJS.ProcessEnv;
    readonly signal?: AbortSignal;
  }
): Promise<AymeRun> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [aymeCommand, ...args],
      {
        cwd,
        env: env ?? process.env,
        ...(signal ? { signal, killSignal: "SIGINT" as const } : {}),
      },
      (error, stdout, stderr) =>
        resolve({
          code: error ? (typeof error.code === "number" ? error.code : 1) : 0,
          stdout,
          stderr,
        })
    );
  });
}

/** The processes whose command line names `text`, such as the temporary
 * folder of a test's Session, which its process and its Chromium name. On
 * Linux they are read from /proc, which leaves out a zombie: CI's container
 * has no init process to reap an orphan, such as a Session's process. */
export function processesNaming(text: string): number[] {
  if (process.platform === "linux")
    return readdirSync("/proc").flatMap((name) => {
      try {
        return /^\d+$/.test(name) &&
          readFileSync(`/proc/${name}/cmdline`, "utf8").includes(text)
          ? [Number(name)]
          : [];
      } catch {
        return [];
      }
    });
  return execFileSync("ps", ["-ax", "-o", "pid=,command="], {
    encoding: "utf8",
  })
    .split("\n")
    .filter((line) => line.includes(text))
    .map((line) => Number.parseInt(line, 10));
}
