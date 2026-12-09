import {
  type ChosenOption,
  type GoalInput,
  type GoalLoopStepRecord,
  type Handover,
  type HandoverHistoryEntry,
  type JsonSchema,
  type JsonValue,
  type ToolDescriptor,
} from "../../shared";
import type { ActionResult } from "../../page-state/domain";
import type { RunContext, StartChildRun } from "../../runs/application";
import {
  getPomDefinitions,
  probeRegisteredPomMembers,
} from "../../page-objects/infrastructure";
import { renderPomDefinitions } from "../../page-objects/domain";
import type { GoalLoopOperation } from "../domain/goalLoopOperations";
import { buildToolOptions } from "./toolOptions";
import { MAX_GOAL_VALUES } from "../domain/goalLoopQuestions";
import {
  decideStep,
  type GoalLoopDecisionFunction,
  type StepScores,
} from "./stepDecision";

export type { GoalLoopDecisionFunction } from "./stepDecision";

/**
 * The `goal` tool; `execute` runs the loop for a Run, whose Caller the
 * Handover hands control back to.
 */
export type GoalTool = ToolDescriptor & {
  inputSchema: JsonSchema;
  execute(input: unknown, context: RunContext): Promise<JsonValue>;
};

// --- Internal run result (per-step scores; not part of the Handover) ---

/**
 * One step of the run result. A step that executed an action carries its step
 * record, the fields of its Handover history entry; one that ended before
 * acting carries only the scores.
 */
export type GoalLoopStepScore = StepScores | (StepScores & GoalLoopStepRecord);

export type GoalLoopRunResult = {
  handover: Handover;
  stepScores: GoalLoopStepScore[];
};

export type GoalLoopRunResultStore = { last?: GoalLoopRunResult };

// --- Action execution (delegates to the shared action sequence) ---

/** What one executed step came to: its history fields. */
type StepOutcome = Pick<
  GoalLoopStepRecord,
  "result" | "page_changed" | "returned"
> & {
  /** The URL the full page load the step started was for. */
  loading?: string;
};

/** Marks a step's returned value that was cut to `MAX_STEP_RETURNED`. */
export const CHANGES_CUT_MARKER = "\n… (cut)";

/**
 * At most this many characters of a step's returned value, as JSON, go into
 * its history entry; a longer one is sent as a cut string.
 */
export const MAX_STEP_RETURNED = 200;

/**
 * The value an action returned, bounded for the history entry: a copy of the
 * value when its JSON fits, else its JSON cut to `MAX_STEP_RETURNED`. A copy,
 * so that a tool returning live application state cannot rewrite an earlier
 * entry, or grow it past the bound, by mutating it later.
 */
function boundedReturned(returned: JsonValue): JsonValue {
  const json = JSON.stringify(returned);
  if (json.length <= MAX_STEP_RETURNED) return JSON.parse(json) as JsonValue;
  return `${json.slice(0, MAX_STEP_RETURNED - CHANGES_CUT_MARKER.length)}${CHANGES_CUT_MARKER}`;
}

/** Record an executed step; `did` is derived: the operation, then each chosen option's description. */
function stepRecord(
  operation: string,
  chosen: Record<string, ChosenOption>,
  outcome: StepOutcome
): GoalLoopStepRecord {
  const descriptions = Object.values(chosen).map(
    (option) => option.description
  );
  return {
    operation,
    chosen,
    result: outcome.result,
    ...(outcome.page_changed === undefined
      ? {}
      : { page_changed: outcome.page_changed }),
    ...(outcome.returned !== undefined
      ? { returned: boundedReturned(outcome.returned) }
      : {}),
    did: `${operation}(${descriptions.join(", ")})`,
  };
}

/**
 * Execute a tool as a step, a child Run of the goal Run through `run`, and
 * read the `ActionResult` it returns.
 * Every registered tool (POM tools, Browser Tools, Custom Tools) runs, as the Goal Loop's model, through
 * `runAction` internally, so we just forward and interpret the result.
 */
async function executeToolAction(
  tool: GoalLoopOperation,
  args: Record<string, unknown>,
  run: StartChildRun
): Promise<StepOutcome> {
  const raw = await tool.execute(args, run);
  const action = raw as ActionResult | undefined;
  return {
    result: "ok",
    // A null return says nothing; an actual value is the step's only trace
    // when its effect is not on the page.
    ...(action?.result != null ? { returned: action.result } : {}),
    ...(action?.loading ? { loading: action.loading } : {}),
  };
}

// --- The loop ---

/**
 * Create the `goal` tool bound to the given decision function. Each run acts
 * on its Run's Document, and `recordResult` keeps its result.
 */
export function createPursueGoalTool(
  decisionFn: GoalLoopDecisionFunction,
  recordResult: (result: GoalLoopRunResult) => void
): GoalTool {
  /** Runs the loop for the Run's Caller, which the Handover hands control back to. */
  const execute = async (
    input: unknown,
    context: RunContext
  ): Promise<JsonValue> => {
    const result = await pursueGoal(
      input as GoalInput,
      decisionFn,
      recordResult,
      context
    );
    return result.handover as unknown as JsonValue;
  };
  return {
    name: "goal",
    description:
      "Drive the page toward a goal in steps. In each step a fast model chooses at most one operation to run. Pass in values anything the goal needs typed in, such as a name or a URL, each under a label of your own; the loop picks among them and never makes up a value. Returns a Handover: why the loop stopped, what it did, and what to do next.",
    inputSchema: {
      type: "object",
      properties: {
        goal: { type: "string" },
        maxSteps: {
          type: "integer",
          minimum: 1,
          description:
            "The most steps the loop may take before it hands back with step_budget. Each step runs at most one operation on the page and may ask the model more than once to choose it.",
        },
        values: {
          type: "object",
          description:
            "Passed to the Goal Loop with the goal. Where the page has nothing to pick, such as text to type or a URL to open, the loop picks one of these by its label. It never makes up a value.",
          additionalProperties: {
            anyOf: [{ type: "string" }, { type: "number" }],
          },
          minProperties: 1,
          maxProperties: MAX_GOAL_VALUES,
        },
      },
      required: ["goal", "maxSteps"],
      additionalProperties: false,
    } as const,
    execute,
  };
}

/** The `goal` tool's input: what callers pass and what the loop reads. */
/**
 * Run the Goal Loop: each step reads the page, has the Step Decision say what
 * the step does, runs that operation and records it, until a Handover
 * condition is reached.
 *
 * Returns a `GoalLoopRunResult` containing both the public Handover and the
 * internal per-step scores, and hands it to `recordResult`. The `goal` tool
 * exposes only the Handover.
 */
export async function pursueGoal(
  { goal, maxSteps, values }: GoalInput,
  decisionFn: GoalLoopDecisionFunction,
  recordResult: (result: GoalLoopRunResult) => void,
  { run, pageStateSession }: RunContext
): Promise<GoalLoopRunResult> {
  const history: HandoverHistoryEntry[] = [];
  const stepScores: GoalLoopStepScore[] = [];
  let consecutiveFailures = 0;

  /** End the run. */
  const done = async (handover: Handover): Promise<GoalLoopRunResult> => {
    const result = { handover, stepScores };
    recordResult(result);
    return result;
  };

  for (let step = 0; step < maxSteps; step++) {
    // Refresh POM observations so newly revealed/hidden roots are reflected.
    await probeRegisteredPomMembers();

    // Capture the page state this step decides on.
    const capture = await pageStateSession.look();
    const verdict = await decideStep({
      goal,
      values,
      history,
      capture,
      toolOptions: await buildToolOptions(),
      pomDefinitions: renderPomDefinitions(getPomDefinitions().definitions),
      decide: decisionFn,
    });
    // Per-step scores are recorded internally (not part of the Handover).
    if (verdict.scores) stepScores.push(verdict.scores);
    if (verdict.kind === "stop") {
      return done({
        reason: verdict.reason,
        next: verdict.next,
        history,
        ...(verdict.needs ? { needs: verdict.needs } : {}),
      });
    }
    const { operation, scores } = verdict;

    // Execute the operation through the same action sequence as direct tool calls.
    let actionResult: StepOutcome;
    try {
      actionResult = await executeToolAction(operation, verdict.args, run);
      consecutiveFailures = 0;
    } catch (error) {
      actionResult = {
        result: error instanceof Error ? error.message : String(error),
      };
      consecutiveFailures++;
    }

    // One record for the Handover, the run result and the model's state.
    const record = stepRecord(operation.name, verdict.chosen, actionResult);
    history.push(record);
    Object.assign(scores, record);

    // A step that started a full page load is the last: the loop ends with
    // the document it runs in.
    if (actionResult.loading) {
      return done({
        reason: "page_loading",
        next: `${record.did} started loading ${actionResult.loading}. Call page_objects next to read the new page.`,
        history,
        loading: actionResult.loading,
      });
    }

    // action_failed: two failed actions in a row
    if (consecutiveFailures >= 2) {
      return done({
        reason: "action_failed",
        next: "Two operations failed in a row. The page may be in an unexpected state. Inspect the page and try a different approach.",
        history,
      });
    }
  }

  // step_budget
  return done({
    reason: "step_budget",
    next: "The step budget was exhausted before the goal was achieved. Increase the budget or break the goal into smaller steps.",
    history,
  });
}
