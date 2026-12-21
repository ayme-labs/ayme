import type { Page } from "@playwright/test";
import type { Caller, JsonValue } from "../../shared";
import { errorText } from "../../shared";
import type { Interaction } from "../domain/interactions";

/**
 * A Run in the document's Run log, as it stood when listed: a top-level Run,
 * which names its Caller, or a child Run, which a tool started through the
 * `run` in its context and which names its parent instead.
 */
export type Run = Readonly<
  RunFields &
    (
      | {
          /** A top-level Run's Caller. */
          by: Caller;
          parent?: undefined;
        }
      | {
          /** A child Run's parent: the id of the Run that started it. */
          parent: string;
          by?: undefined;
        }
    )
>;

type RunFields = {
  /** Unique within the document. */
  id: string;
  /** The tool's unprefixed name. */
  tool: string;
  /** The input it was started with, as JSON; absent for `undefined`. */
  input?: JsonValue;
  status: "running" | "succeeded" | "failed";
  /**
   * What it returned, as JSON captured when it returned, so a later change
   * to the returned value doesn't change it. Absent for `undefined`.
   */
  result?: JsonValue;
  /** Why it failed: the error's message, prefixed with its name unless that is plain "Error". */
  error?: string;
  /**
   * Failed Runs only: how the Page Object Tree changed while it ran, as the
   * error its Caller received carries it. Absent when it did not change.
   */
  changes?: string;
  /**
   * Failed Runs only: the error the Run itself failed with, when its Host
   * told its Caller another one, such as that the page started loading.
   */
  cause?: string;
  /**
   * Failed Runs only: why it failed beyond what its error says, which a
   * Session adds as it passes the Run on to its Inspector window. The log
   * itself never records one.
   */
  note?: string;
  /** When it started, in epoch milliseconds. */
  startedAt: number;
  /** How long it took; absent while it runs. */
  durationMs?: number;
  /**
   * The Interactions it performed itself on the runtime's Page, in order:
   * its child Runs' are theirs, not its own.
   */
  interactions: readonly Interaction[];
};

/** Package-internal: who starts a Run, its Caller or its parent Run. */
export type RunOrigin = { by: Caller } | { parent: string };

/**
 * The document's Run log: its Runs, oldest first, each child Run after the
 * Run that started it.
 */
export type AymeRuns = {
  /** The same array comes back until a Run starts, gains an Interaction, or ends. */
  list(): readonly Run[];
  /**
   * Calls `listener` with the new list after a Run starts, gains an
   * Interaction, or ends.
   */
  subscribe(listener: (runs: readonly Run[]) => void): () => void;
};

/**
 * How many top-level Runs a document's log keeps, the newest, each with its
 * child Runs.
 */
const KEPT_RUNS = 200;

const NO_RUNS: readonly Run[] = Object.freeze([]);

/** The Page Object Tree change a failed Run's error carries, when it carries one. */
function changesOf(error: unknown): Pick<RunFields, "changes"> {
  const changes =
    typeof error === "object" && error !== null
      ? (error as { changes?: unknown }).changes
      : undefined;
  return typeof changes === "string" && changes !== "" ? { changes } : {};
}
const NO_INTERACTIONS: readonly Interaction[] = Object.freeze([]);

export type RunLog = ReturnType<typeof createRunLog>;

const runLogs = new WeakMap<Page, RunLog>();

/**
 * Package-internal: the Run log of `page` (ADR-0049), the browser's own
 * Playwright Lite page or a Node host's Page, so two pages share none. A
 * browser document starts an empty one with its page.
 */
export function runLogOf(page: Page): RunLog {
  let found = runLogs.get(page);
  if (!found) runLogs.set(page, (found = createRunLog()));
  return found;
}

function createRunLog() {
  let runs = NO_RUNS;
  let nextId = 1;
  /**
   * The ids of the Runs running now, outermost first. Top-level Runs take
   * turns and a child Run runs inside its parent's turn, so the last one is
   * the Run whose code is running: the innermost.
   */
  const running: string[] = [];
  const listeners = new Set<(runs: readonly Run[]) => void>();

  function publish(next: Run[]) {
    // A Run that ended after retention dropped it changes nothing.
    if (next.every((run, index) => run === runs[index])) return;
    runs = Object.freeze(next);
    for (const listener of listeners)
      try {
        listener(runs);
      } catch (error) {
        // A listener's failure is its own: reported apart, it changes no Run.
        console.error("A Run log listener threw.", error);
      }
  }

  /**
   * `next` without the oldest top-level Runs past `KEPT_RUNS`, each dropped
   * with its child Runs. A child Run whose parent is gone is dropped too.
   */
  function retained(next: Run[]): Run[] {
    const kept = new Set(
      next
        .filter((run) => run.parent === undefined)
        .slice(-KEPT_RUNS)
        .map((run) => run.id)
    );
    // A child Run comes after its parent, so its parent is decided first.
    return next.filter((run) => {
      if (run.parent === undefined) return kept.has(run.id);
      if (!kept.has(run.parent)) return false;
      kept.add(run.id);
      return true;
    });
  }

  const log: AymeRuns & {
    /**
     * Records `execute` as a Run of `tool`, started by `origin`, and returns
     * its answer. `execute` is handed the Run's id. When `stopped` fails, the
     * Run is recorded failed with what its Host told its Caller: at once
     * while it runs, so what it answers later is never recorded, and in
     * place of how it ended once a top-level Run has ended. With
     * `inPage`, its code runs in the page, not through this Host's
     * Playwright: it gains no Interaction, and those of a Run it overlaps
     * stay that Run's.
     */
    record<T>(
      tool: string,
      input: unknown,
      origin: RunOrigin,
      execute: (id: string) => Promise<T>,
      options?: { stopped?: Promise<never>; inPage?: boolean }
    ): Promise<T>;
    /**
     * Records `interaction` as the innermost running Run's. Outside every
     * Run it is no one's, and is not recorded.
     */
    interact(interaction: Interaction): void;
  } = {
    list: () => runs,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async record(tool, input, origin, execute, { stopped, inPage } = {}) {
      const id = String(nextId++);
      const started = performance.now();
      publish(
        retained([
          ...runs,
          withJson(
            {
              id,
              tool,
              ...origin,
              status: "running",
              startedAt: Date.now(),
              interactions: NO_INTERACTIONS,
            },
            "input",
            input
          ) as Run,
        ])
      );
      if (!inPage) running.push(id);
      let over = false;
      const end = (ended: Partial<RunFields>) => {
        if (over) return;
        over = true;
        if (!inPage) running.splice(running.lastIndexOf(id), 1);
        publish(
          runs.map((run) =>
            run.id === id
              ? Object.freeze({
                  ...run,
                  ...ended,
                  durationMs: performance.now() - started,
                })
              : run
          )
        );
      };
      // What the Host told the Caller instead ends a running Run, and
      // corrects an ended top-level one, keeping the error it failed with
      // beside it. An ended child Run answered its parent, not the Caller.
      stopped?.catch((why: unknown) => {
        const told = {
          status: "failed",
          error: errorText(why),
          ...changesOf(why),
        } as const;
        if (!over) return end(told);
        if ("parent" in origin) return;
        publish(
          runs.map((run) => {
            if (run.id !== id || run.error === told.error) return run;
            const amended: Partial<RunFields> = {
              ...run,
              ...told,
              ...(run.error === undefined ? {} : { cause: run.error }),
            };
            // Its Caller never received what it returned.
            delete amended.result;
            return Object.freeze(amended) as Run;
          })
        );
      });
      let answer;
      try {
        answer = await execute(id);
      } catch (error) {
        end({ status: "failed", error: errorText(error), ...changesOf(error) });
        throw error;
      }
      end(withJson({ status: "succeeded" }, "result", answer));
      return answer;
    },
    interact(interaction) {
      const id = running.at(-1);
      if (id === undefined) return;
      const recorded = Object.freeze({ ...interaction });
      publish(
        runs.map((run) =>
          run.id === id
            ? Object.freeze({
                ...run,
                interactions: Object.freeze([...run.interactions, recorded]),
              })
            : run
        )
      );
    },
  };
  return log;
}

/**
 * `fields` with `key` set to `value` captured as JSON, unless it has none
 * (`undefined`) or cannot be written as JSON.
 */
function withJson<F extends object>(fields: F, key: string, value: unknown) {
  let json: string | undefined;
  try {
    json = JSON.stringify(value);
  } catch {
    json = undefined;
  }
  return Object.freeze(
    json === undefined ? fields : { ...fields, [key]: JSON.parse(json) }
  ) as F & Partial<RunFields>;
}
