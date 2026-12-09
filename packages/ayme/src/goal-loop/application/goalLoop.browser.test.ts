import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DecisionRequest, DecisionResponse } from "../domain/decisionWire";
import type { PomManifest, ToolManifest } from "../../shared";
import { ayme } from "../../page-objects/domain";
import { createPage } from "../../page-objects/infrastructure";
import { registerCompiledPom } from "../../page-objects/application";
import { errorText } from "../../shared";
import { rootOf, rooted } from "../../../testing/pomRoot.testSupport";
import { agentTools } from "../../../testing/publication.testSupport";
import { createAyme, type Ayme } from "../../runtime";
import { getLastGoalLoopRunResult } from "../../../testing";
import type { GoalLoopDecisionFunction } from "./goalLoop";
import { configureGoalLoop } from "../infrastructure/goalLoopStore";
import {
  NONE_OF_THESE_KEY,
  NO_VALUE_NEEDED_KEY,
  listValueQuestionId,
  chunkQuestionId,
} from "../domain/goalLoopQuestions";

/** The parameters of the click Browser Tool, whose chunk ids the script reads. */
const CLICK_PARAMETERS = ["target"];

// --- Fixtures ---

const action = (methodName: string, toolName = methodName): ToolManifest => ({
  methodName: methodName.split(".").at(-1)!,
  toolName,
  description: methodName,
  parameters: [],
});

const actionWithParam = (
  methodName: string,
  toolName = methodName
): ToolManifest => ({
  methodName: methodName.split(".").at(-1)!,
  toolName,
  description: methodName,
  parameters: [{ name: "value", optional: false, schema: { type: "string" } }],
});

const actionWithParameters = (
  methodName: string,
  toolName: string,
  parameters: ToolManifest["parameters"]
): ToolManifest => ({
  methodName: methodName.split(".").at(-1)!,
  toolName,
  description: methodName,
  parameters,
});

const root = () =>
  ({ memberName: "root", kind: "locator", access: "field" }) as const;

const collection = (memberName: string, componentClassName: string) =>
  ({
    memberName,
    kind: "component",
    access: "field",
    componentClassName,
    collection: true,
  }) as const;

const manifest = (
  className: string,
  members: PomManifest["members"],
  tools: ToolManifest[] = [],
  components: PomManifest["components"] = []
): PomManifest => ({
  className,
  members,
  tools,
  components,
});

// --- Scripted fake decision function ---

/**
 * Stage two: which option to choose — by key or description, by position in
 * the offered options, or `raw` to answer with something not offered.
 */
type ScriptedChoice = string | { nth: number } | { raw: string };

/**
 * A list scripts the chunks of one parameter over the option cap: each chunk
 * answers with the first entry it offers, or "none of these".
 */
type ScriptedArgument = ScriptedChoice | ScriptedChoice[];

/** The score a list question about one Goal Value answers with. */
type ScriptedNoul = { noul: number };

type ScriptedAnswer = {
  operation: string;
  goal_met: number;
  /**
   * Per parameter of the chosen operation, or per question id (a run-off, or
   * a list question about one Goal Value).
   */
  arguments?: Record<string, ScriptedArgument | ScriptedNoul>;
};

const asList = (
  wanted: ScriptedArgument | undefined
): ScriptedChoice[] | undefined =>
  wanted === undefined || Array.isArray(wanted) ? wanted : [wanted];

/**
 * The script for a question: by its id, which is the parameter's name or a
 * run-off's id, else by the parameter whose chunk it is. Only click is asked in
 * chunks here, so chunk ids are those of click's parameters.
 */
function scriptFor(
  wanted: Record<string, ScriptedArgument | ScriptedNoul>,
  questionId: string,
  questionCount: number
): ScriptedArgument | ScriptedNoul | undefined {
  if (wanted[questionId] !== undefined) return wanted[questionId];
  const parameter = Object.keys(wanted).find((candidate) =>
    Array.from({ length: questionCount }, (_, index) =>
      chunkQuestionId(candidate, index + 1, CLICK_PARAMETERS)
    ).includes(questionId)
  );
  return parameter === undefined
    ? undefined
    : asList(wanted[parameter] as ScriptedArgument);
}

const isNoul = (
  wanted: ScriptedArgument | ScriptedNoul
): wanted is ScriptedNoul => typeof wanted === "object" && "noul" in wanted;

type Criteria = Record<string, string>;

/**
 * A required collection item question's options without the "none of these"
 * it always ends with.
 */
function offeredElements(criteria: Criteria): Criteria {
  const keys = Object.keys(criteria);
  expect(keys.at(-1)).toBe(NONE_OF_THESE_KEY);
  return Object.fromEntries(
    Object.entries(criteria).filter(([key]) => key !== NONE_OF_THESE_KEY)
  );
}

function criteriaOf(request: DecisionRequest): Record<string, Criteria> {
  const questions = request.questions as Record<
    string,
    { criteria?: Criteria }
  >;
  return Object.fromEntries(
    Object.entries(questions).map(([id, question]) => [
      id,
      question.criteria ?? {},
    ])
  );
}

/** The type of every question of a request, by id. */
function questionTypesOf(request: DecisionRequest): Record<string, string> {
  return Object.fromEntries(
    Object.entries(request.questions as Record<string, { type: string }>).map(
      ([id, question]) => [id, question.type]
    )
  );
}

function choiceAnswer(criteria: Criteria, chosenKey: string) {
  const probabilities: Record<string, number> = {};
  for (const key of Object.keys(criteria))
    probabilities[key] = key === chosenKey ? 1 : 0;
  return { type: "choice", choice: chosenKey, confidence: 1, probabilities };
}

/**
 * The key of the option the script names: by key, by description, or by the
 * start of a description (an instance label). A list names the first of its
 * entries this question offers, else "none of these".
 */
function keyFor(criteria: Criteria, wanted: ScriptedArgument): string {
  if (Array.isArray(wanted)) {
    for (const choice of wanted) {
      const key = offeredKey(criteria, choice);
      if (key !== undefined) return key;
    }
    return NONE_OF_THESE_KEY;
  }
  const key = offeredKey(criteria, wanted);
  if (key === undefined)
    throw new Error(
      `No option ${JSON.stringify(wanted)} among ${JSON.stringify(criteria)}`
    );
  return key;
}

function offeredKey(
  criteria: Criteria,
  wanted: ScriptedChoice
): string | undefined {
  if (typeof wanted === "object")
    return "raw" in wanted ? wanted.raw : nthKey(criteria, wanted.nth);
  return (
    Object.keys(criteria).find(
      (candidate) => candidate === wanted || criteria[candidate] === wanted
    ) ??
    Object.keys(criteria).find((candidate) =>
      criteria[candidate]?.startsWith(wanted)
    )
  );
}

function nthKey(criteria: Criteria, nth: number): string {
  const key = Object.keys(criteria)[nth];
  if (key === undefined)
    throw new Error(`No option ${nth} among ${JSON.stringify(criteria)}`);
  return key;
}

function scriptedDecisionFn(
  answers: ScriptedAnswer[]
): GoalLoopDecisionFunction {
  let step = 0;
  return async (request: DecisionRequest): Promise<DecisionResponse> => {
    const criteria = criteriaOf(request);

    // Stage two: one choice question per parameter of the chosen operation,
    // or per chunk of a parameter over the option cap, and one noul per Goal
    // Value of a list parameter.
    if (!criteria.operation) {
      const current = answers[step - 1];
      const wanted = current?.arguments ?? {};
      const stageTwo: Record<string, unknown> = {};
      for (const [id, options] of Object.entries(criteria)) {
        // A chunk answers from its parameter's script with what it offers.
        const want = scriptFor(wanted, id, Object.keys(criteria).length);
        if (want === undefined)
          throw new Error(`No scripted argument for "${id}"`);
        stageTwo[id] = isNoul(want)
          ? { type: "noul", noul: want.noul }
          : choiceAnswer(options, keyFor(options, want));
      }
      return { model: "typesafe/jev-1.13", answers: stageTwo };
    }

    const current = answers[step];
    if (!current) throw new Error(`No scripted answer for step ${step}`);
    step++;

    return {
      model: "typesafe/jev-1.13",
      answers: {
        operation: choiceAnswer(criteria.operation, current.operation),
        goal_met: { type: "noul", noul: current.goal_met },
        ...speculativeAnswers(criteria, current.arguments ?? {}),
      },
    };
  };
}

/**
 * Stage one's speculative Goal Value questions, each answered from the script
 * of the parameter it asks about (its id is `value:` and the parameter's name,
 * or the operation's qualified name and the parameter's), else with "no value
 * needed".
 */
function speculativeAnswers(
  criteria: Record<string, Criteria>,
  wanted: Record<string, ScriptedArgument | ScriptedNoul>
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(criteria)
      .filter(([id]) => id.startsWith("value:"))
      .map(([id, options]) => {
        const parameter = Object.keys(wanted).find(
          (name) => id === `value:${name}` || id.endsWith(`.${name}`)
        );
        const want = parameter === undefined ? undefined : wanted[parameter];
        const key =
          want === undefined || isNoul(want) || Array.isArray(want)
            ? undefined
            : offeredKey(options, want);
        return [id, choiceAnswer(options, key ?? NO_VALUE_NEEDED_KEY)];
      })
  );
}

/** Wrap a decision function so a test can read the requests it was sent. */
function recording(decide: GoalLoopDecisionFunction) {
  const requests: DecisionRequest[] = [];
  return {
    requests,
    decide: (async (request) => {
      // A snapshot: the loop keeps appending to the history the state holds.
      requests.push(structuredClone(request));
      return decide(request);
    }) satisfies GoalLoopDecisionFunction,
  };
}

/**
 * A Handover without its run's Change Record. The tests here share one
 * document, so that record starts at whatever an earlier test left as the
 * agent's page; handoverChanges.browser.test.ts covers it.
 */
function withoutChanges(handover: unknown): unknown {
  const rest = { ...(handover as Record<string, unknown>) };
  delete rest.changes;
  return rest;
}

// --- Test setup ---

describe("Goal Loop goal in Chromium", () => {
  let page: ReturnType<typeof createPage>;
  let stop: (() => void) | undefined;
  let session: Ayme;

  beforeEach(() => {
    document.body.innerHTML = "";
    page = createPage();
  });

  afterEach(() => {
    stop?.();
    stop = undefined;
    configureGoalLoop(undefined);
    document.body.innerHTML = "";
  });

  function startRuntime(goalLoop: GoalLoopDecisionFunction) {
    session = createAyme({ pageFactory: () => page, goalLoop });
    stop = session.start();
  }

  /** Start a runtime session; its `goal` tool as the agent calls it. */
  async function getPublishedPursueGoal(goalLoop: GoalLoopDecisionFunction) {
    startRuntime(goalLoop);
    return {
      execute: (input: unknown) => agentTools().call("goal", input),
    };
  }

  function setupDom() {
    document.body.innerHTML = `
      <main>
        <button id="save">Save changes</button>
        <input id="name" aria-label="Name">
      </main>
    `;
  }

  async function registerPom(goalLoop: GoalLoopDecisionFunction) {
    setupDom();
    class App {
      get root() {
        return page.locator("main");
      }
      save() {
        (document.querySelector("#save") as HTMLButtonElement).click();
      }
    }
    ayme()(App);
    registerCompiledPom(
      App,
      manifest("App", [root()], [action("save", "App.save")])
    );
    const tool = await getPublishedPursueGoal(goalLoop);
    session.pom.register(App);
    return tool;
  }

  async function registerPomWithParam(goalLoop: GoalLoopDecisionFunction) {
    setupDom();
    class App {
      get root() {
        return page.locator("main");
      }
      fill(value: string) {
        (document.querySelector("#name") as HTMLInputElement).value = value;
      }
    }
    ayme()(App);
    registerCompiledPom(
      App,
      manifest("App", [root()], [actionWithParam("fill", "App.fill")])
    );
    const tool = await getPublishedPursueGoal(goalLoop);
    session.pom.register(App);
    return tool;
  }

  async function registerFailingPom(
    goalLoop: GoalLoopDecisionFunction,
    thrown: unknown = new Error("action exploded")
  ) {
    setupDom();
    class App {
      get root() {
        return page.locator("main");
      }
      fail() {
        throw thrown;
      }
    }
    ayme()(App);
    registerCompiledPom(
      App,
      manifest("App", [root()], [action("fail", "App.fail")])
    );
    const tool = await getPublishedPursueGoal(goalLoop);
    session.pom.register(App);
    return tool;
  }

  // --- Handover reason: done ---

  // --- Handover reason: no_fitting_option ---

  it("returns no_fitting_option when the model chooses none", async () => {
    const decide = scriptedDecisionFn([{ operation: "none", goal_met: 0.1 }]);
    const tool = await registerPom(decide);
    const result = await tool.execute({ goal: "impossible", maxSteps: 5 });
    expect(withoutChanges(result)).toEqual({
      reason: "no_fitting_option",
      next: expect.stringContaining("No available operation"),
      history: [],
    });
  });

  // --- Handover reason: needs_value ---

  it("returns needs_value when chosen tool has required parameters", async () => {
    const decide = scriptedDecisionFn([
      { operation: "App.fill", goal_met: 0.1 },
    ]);
    const tool = await registerPomWithParam(decide);
    const result = await tool.execute({
      goal: "fill the name field",
      maxSteps: 5,
    });
    expect(withoutChanges(result)).toEqual({
      reason: "needs_value",
      next: expect.stringContaining("App.fill"),
      history: [],
      needs: { tool: "App.fill", parameters: ["value"] },
    });
  });

  // --- Goal Values ---

  describe("with Goal Values", () => {
    async function registerSurveyPom(decide: GoalLoopDecisionFunction) {
      setupDom();
      const calls: unknown[][] = [];
      class App {
        get root() {
          return page.locator("main");
        }
        create(name: string, description?: string) {
          calls.push([name, description]);
        }
      }
      ayme()(App);
      registerCompiledPom(
        App,
        manifest(
          "App",
          [root()],
          [
            actionWithParameters("create", "App.create", [
              { name: "name", optional: false, schema: { type: "string" } },
              {
                name: "description",
                optional: true,
                schema: { type: "string" },
              },
            ]),
          ]
        )
      );
      const tool = await getPublishedPursueGoal(decide);
      session.pom.register(App);
      return { tool, calls };
    }

    it.each([
      ["fills", "survey description", "Weekly check-in"],
      ["leaves unset", "leave_unset", undefined],
    ])(
      "%s an optional string parameter from the Goal Values",
      async (_, description, expected) => {
        const { requests, decide } = recording(
          scriptedDecisionFn([
            {
              operation: "App.create",
              goal_met: 0.1,
              arguments: { name: "survey name", description },
            },
            { operation: "none", goal_met: 0.9 },
          ])
        );
        const { tool, calls } = await registerSurveyPom(decide);

        await tool.execute({
          goal: "Create a survey called Q4 Feedback",
          maxSteps: 5,
          values: {
            "survey name": "Q4 Feedback",
            "survey description": "Weekly check-in",
          },
        });

        expect(Object.keys(criteriaOf(requests[1]!).description!)).toEqual([
          "survey name",
          "survey description",
          "leave_unset",
        ]);
        expect(calls).toEqual([["Q4 Feedback", expected]]);
      }
    );

    it("offers a number parameter any number and an integer parameter whole numbers only", async () => {
      setupDom();
      const calls: unknown[][] = [];
      class App {
        get root() {
          return page.locator("main");
        }
        order(quantity: number, price: number) {
          calls.push([quantity, price]);
        }
      }
      ayme()(App);
      registerCompiledPom(
        App,
        manifest(
          "App",
          [root()],
          [
            actionWithParameters("order", "App.order", [
              {
                name: "quantity",
                optional: false,
                schema: { type: "integer" },
              },
              { name: "price", optional: false, schema: { type: "number" } },
            ]),
          ]
        )
      );
      const { requests, decide } = recording(
        scriptedDecisionFn([
          {
            operation: "App.order",
            goal_met: 0.1,
            arguments: { quantity: "count", price: "price" },
          },
          { operation: "none", goal_met: 0.9 },
        ])
      );
      const tool = await getPublishedPursueGoal(decide);
      session.pom.register(App);

      await tool.execute({
        goal: "Order three at 2.5 each",
        maxSteps: 5,
        values: { product: "Milk", count: 3, price: 2.5 },
      });

      const stageOne = criteriaOf(requests[0]!);
      expect(Object.keys(stageOne["value:App.order.quantity"]!)).toEqual([
        "count",
        NO_VALUE_NEEDED_KEY,
        NONE_OF_THESE_KEY,
      ]);
      expect(Object.keys(stageOne["value:App.order.price"]!)).toEqual([
        "count",
        "price",
        NO_VALUE_NEEDED_KEY,
        NONE_OF_THESE_KEY,
      ]);
      expect(calls).toEqual([[3, 2.5]]);
    });

    it("leaves an optional list unset when the model includes no Goal Value", async () => {
      setupDom();
      const calls: unknown[] = [];
      class App {
        get root() {
          return page.locator("main");
        }
        tag(labels?: string[]) {
          calls.push(labels);
        }
      }
      ayme()(App);
      registerCompiledPom(
        App,
        manifest(
          "App",
          [root()],
          [
            actionWithParameters("tag", "App.tag", [
              {
                name: "labels",
                optional: true,
                schema: { type: "array", items: { type: "string" } },
              },
            ]),
          ]
        )
      );
      const { requests, decide } = recording(
        scriptedDecisionFn([
          {
            operation: "App.tag",
            goal_met: 0.1,
            arguments: {
              [listValueQuestionId("labels", 1, ["labels"])]: { noul: 0.3 },
            },
          },
          { operation: "none", goal_met: 0.9 },
        ])
      );
      const tool = await getPublishedPursueGoal(decide);
      session.pom.register(App);

      const result = await tool.execute({
        goal: "Tag it",
        maxSteps: 5,
        values: { label: "urgent" },
      });

      expect(questionTypesOf(requests[1]!)).toEqual({
        [listValueQuestionId("labels", 1, ["labels"])]: "noul",
      });
      expect(calls).toEqual([undefined]);
      expect(result).toMatchObject({
        reason: "done",
        history: [{ operation: "App.tag", chosen: {}, did: "App.tag()" }],
      });
    });

    it("hands over without asking for Goal Values when no allowed value belongs in a required enum list", async () => {
      setupDom();
      const calls: unknown[] = [];
      class App {
        get root() {
          return page.locator("main");
        }
        tag(labels: ("urgent" | "later")[]) {
          calls.push(labels);
        }
      }
      ayme()(App);
      registerCompiledPom(
        App,
        manifest(
          "App",
          [root()],
          [
            actionWithParameters("tag", "App.tag", [
              {
                name: "labels",
                optional: false,
                schema: {
                  type: "array",
                  items: { type: "string", enum: ["urgent", "later"] },
                },
              },
            ]),
          ]
        )
      );
      const decide = scriptedDecisionFn([
        {
          operation: "App.tag",
          goal_met: 0.1,
          arguments: {
            [listValueQuestionId("labels", 1, ["labels"])]: { noul: 0.1 },
            [listValueQuestionId("labels", 2, ["labels"])]: { noul: 0.1 },
          },
        },
      ]);
      const tool = await getPublishedPursueGoal(decide);
      session.pom.register(App);

      const result = await tool.execute({
        goal: "Tag it",
        maxSteps: 5,
        values: { label: "blocked" },
      });

      expect(withoutChanges(result)).toEqual({
        reason: "needs_value",
        next: 'The operation "App.tag" needs a value for "labels", and the model judged that none of its allowed values belongs in it.',
        history: [],
        needs: { tool: "App.tag", parameters: ["labels"] },
      });
      expect(calls).toEqual([]);
    });

    it.each([
      ["an empty map", {}],
      [
        "more than 254 values",
        Object.fromEntries(
          Array.from({ length: 255 }, (_, index) => [`v${index}`, index])
        ),
      ],
      ["a boolean value", { confirm: true }],
      ["an object value", { item: { name: "Milk" } }],
      ["a list of values", ["Milk"]],
    ])(
      "refuses %s as invalid input before the loop starts",
      async (_, values) => {
        const { requests, decide } = recording(scriptedDecisionFn([]));
        const tool = await registerPom(decide);

        expect(
          await tool
            .execute({ goal: "Add Milk", maxSteps: 5, values })
            .catch(errorText)
        ).toMatch(/^ToolInputError: .*values/);
        expect(requests).toEqual([]);
      }
    );
  });

  // --- Handover reason: action_failed ---

  it("returns invalid goal input as a ToolInputError result", async () => {
    const decide = scriptedDecisionFn([]);
    const tool = await registerPom(decide);

    expect(
      await tool.execute({ goal: "do the thing" }).catch(errorText)
    ).toMatch(/^ToolInputError: .*maxSteps/);
  });

  it.each([0, -1])(
    "refuses maxSteps %s as invalid input before the loop starts",
    async (maxSteps) => {
      const { requests, decide } = recording(scriptedDecisionFn([]));
      const tool = await registerPom(decide);

      expect(
        await tool.execute({ goal: "do the thing", maxSteps }).catch(errorText)
      ).toBe("ToolInputError: Input property maxSteps must be at least 1.");
      expect(requests).toEqual([]);
    }
  );

  // --- Handover reason: step_budget ---

  // --- Handover reason: no_progress ---

  it("does not count a failed step as a repeat", async () => {
    const decide = scriptedDecisionFn([
      { operation: "App.fail", goal_met: 0.1 },
      { operation: "App.fail", goal_met: 0.1 },
    ]);
    const tool = await registerFailingPom(decide);
    const result = await tool.execute({ goal: "do the thing", maxSteps: 5 });
    expect((result as Record<string, unknown>).reason).toBe("action_failed");
  });

  // --- Handover reason: decide_failed ---

  // --- Order of checks ---

  it("checks done before no_fitting_option (goal_met at the done bar wins over none)", async () => {
    const decide = scriptedDecisionFn([{ operation: "none", goal_met: 0.7 }]);
    const tool = await registerPom(decide);
    const result = await tool.execute({ goal: "already done", maxSteps: 5 });
    expect((result as Record<string, unknown>).reason).toBe("done");
  });

  it("checks no_fitting_option before needs_value", async () => {
    const decide = scriptedDecisionFn([{ operation: "none", goal_met: 0.1 }]);
    const tool = await registerPomWithParam(decide);
    const result = await tool.execute({ goal: "something", maxSteps: 5 });
    expect((result as Record<string, unknown>).reason).toBe(
      "no_fitting_option"
    );
  });

  /** POM with save (no params), fail (throws), and fill (with param). */
  async function registerCombinedPom(goalLoop: GoalLoopDecisionFunction) {
    setupDom();
    class App {
      get root() {
        return page.locator("main");
      }
      save() {
        (document.querySelector("#save") as HTMLButtonElement).click();
      }
      fail() {
        throw new Error("action exploded");
      }
      fill(value: string) {
        (document.querySelector("#name") as HTMLInputElement).value = value;
      }
    }
    ayme()(App);
    registerCompiledPom(
      App,
      manifest(
        "App",
        [root()],
        [
          action("save", "App.save"),
          action("fail", "App.fail"),
          actionWithParam("fill", "App.fill"),
        ]
      )
    );
    const tool = await getPublishedPursueGoal(goalLoop);
    session.pom.register(App);
    return tool;
  }

  it("checks needs_value before action_failed", async () => {
    const decide = scriptedDecisionFn([
      { operation: "App.fail", goal_met: 0.1 },
      { operation: "App.fill", goal_met: 0.1 },
    ]);
    const tool = await registerCombinedPom(decide);
    const result = await tool.execute({ goal: "do something", maxSteps: 5 });
    expect((result as Record<string, unknown>).reason).toBe("needs_value");
    expect((result as Record<string, unknown>).needs).toEqual({
      tool: "App.fill",
      parameters: ["value"],
    });
  });

  it("resets consecutive failure count after a successful action", async () => {
    const decide = scriptedDecisionFn([
      { operation: "App.fail", goal_met: 0.1 },
      { operation: "App.save", goal_met: 0.1 },
      { operation: "App.fail", goal_met: 0.1 },
    ]);
    const tool = await registerCombinedPom(decide);
    const result = await tool.execute({ goal: "try hard", maxSteps: 3 });
    expect((result as Record<string, unknown>).reason).toBe("step_budget");
  });

  // --- History contents ---

  // --- State fields sent to the model ---

  it("sends goal, page (typed tree), page_objects, and history as state fields", async () => {
    let capturedRequest: DecisionRequest | undefined;
    const decide: GoalLoopDecisionFunction = async (request) => {
      capturedRequest = request;
      const criteria =
        (
          request.questions as Record<
            string,
            { criteria?: Record<string, string> }
          >
        ).operation?.criteria ?? {};
      const probabilities: Record<string, number> = {};
      for (const key of Object.keys(criteria)) {
        probabilities[key] = key === "none" ? 1 : 0;
      }
      return {
        model: "typesafe/jev-1.13",
        answers: {
          operation: {
            type: "choice",
            choice: "none",
            confidence: 1,
            probabilities,
          },
          goal_met: { type: "noul", noul: 0.9 },
        },
      };
    };
    const tool = await registerPom(decide);
    await tool.execute({ goal: "test state fields", maxSteps: 5 });

    expect(capturedRequest).toBeDefined();
    const state = capturedRequest!.state as Record<string, unknown>;
    expect(state.goal).toBe("test state fields");
    // page is the typed structural tree (JSON array), not rendered text
    expect(Array.isArray(state.page)).toBe(true);
    expect((state.page as unknown[]).length).toBeGreaterThan(0);
    expect(typeof state.page_objects).toBe("string");
    expect(state.history).toEqual([]);

    const questions = capturedRequest!.questions as Record<string, unknown>;
    expect(questions.operation).toMatchObject({ type: "choice" });
    expect(questions.goal_met).toMatchObject({ type: "noul" });
  });

  // --- Internal run result ---

  it("retains per-step scores in the internal run result", async () => {
    const decide = scriptedDecisionFn([
      { operation: "App.save", goal_met: 0.1 },
      { operation: "none", goal_met: 0.9 },
    ]);
    const tool = await registerPom(decide);
    await tool.execute({ goal: "save and done", maxSteps: 5 });

    const runResult = getLastGoalLoopRunResult();
    expect(runResult).toBeDefined();
    expect(runResult!.stepScores).toHaveLength(2);
    expect(runResult!.stepScores[0]!.goalMetScore).toBe(0.1);
    expect(runResult!.stepScores[1]!.goalMetScore).toBe(0.9);
    expect(runResult!.stepScores[0]!.operationProbabilities).toBeDefined();
    expect(runResult!.handover.reason).toBe("done");
  });

  // --- Stage two: the model fills closed-set arguments ---

  // --- The page the model reads is pruned; the options are not ---

  it("keeps an offered instance's ref-only root in the page it sends, with its Page Object Root Mark, and prunes the other wrappers", async () => {
    document.body.innerHTML = `
      <main>
        <form aria-label="Add a list item">
          <div id="bar">
            <div><input aria-label="New item" /></div>
            <button type="button">Add item</button>
          </div>
        </form>
      </main>
    `;
    class ListPage {
      readonly bars = [rooted(page.locator("#bar"), { addItem() {} })];
    }
    registerCompiledPom(
      ListPage,
      manifest(
        "ListPage",
        [collection("bars", "AddItemBar")],
        [],
        [
          {
            className: "AddItemBar",
            members: [root()],
            tools: [action("addItem", "AddItemBar.addItem")],
          },
        ]
      )
    );
    const { requests, decide } = recording(
      scriptedDecisionFn([
        {
          operation: "AddItemBar.addItem",
          goal_met: 0.1,
          arguments: { id: { nth: 0 } },
        },
        { operation: "none", goal_met: 0.9 },
      ])
    );
    const tool = await getPublishedPursueGoal(decide);
    session.pom.register(ListPage);

    await tool.execute({ goal: "add an item", maxSteps: 5 });

    const [rootRef] = Object.keys(
      offeredElements(criteriaOf(requests[1]!).id!)
    );
    expect(rootRef).toBeDefined();
    const generics: { ref?: string; pom?: unknown }[] = [];
    const walk = (node: unknown) => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== "object") return;
      const record = node as {
        ref?: string;
        role?: string;
        pom?: unknown;
        children?: unknown[];
      };
      if (record.role === "generic")
        generics.push({ ref: record.ref, pom: record.pom });
      walk(record.children);
    };
    walk((requests[0]!.state as { page: unknown }).page);
    // The root is the only wrapper the page keeps, marked with its class: the
    // one around the input is still pruned.
    expect(generics).toEqual([{ ref: rootRef, pom: "AddItemBar" }]);
    // A node that is no Page Object Root carries no mark.
    const sent = JSON.stringify(requests[0]!.state);
    expect(sent).toContain('"role":"form","name":"Add a list item","children"');
  });

  it("marks a root of several Page Objects with each class, in order", async () => {
    document.body.innerHTML = `
      <main>
        <div id="bar"><button type="button">Add item</button></div>
      </main>
    `;
    class ListPage {
      readonly toolbars = [rooted(page.locator("#bar"), {})];
      readonly bars = [rooted(page.locator("#bar"), { addItem() {} })];
    }
    registerCompiledPom(
      ListPage,
      manifest(
        "ListPage",
        [collection("toolbars", "Toolbar"), collection("bars", "AddItemBar")],
        [],
        [
          { className: "Toolbar", members: [root()], tools: [] },
          {
            className: "AddItemBar",
            members: [root()],
            tools: [action("addItem", "AddItemBar.addItem")],
          },
        ]
      )
    );
    const { requests, decide } = recording(
      scriptedDecisionFn([{ operation: "none", goal_met: 0.9 }])
    );
    const tool = await getPublishedPursueGoal(decide);
    session.pom.register(ListPage);

    await tool.execute({ goal: "add an item", maxSteps: 5 });

    expect(JSON.stringify(requests[0]!.state)).toContain(
      '"pom":["AddItemBar","Toolbar"]'
    );
  });

  // --- Stage two: a ref question over the option cap ---

  it("offers an optional closed-set parameter a leave-unset choice", async () => {
    setupDom();
    const calls: unknown[][] = [];
    class App {
      get root() {
        return page.locator("main");
      }
      sort(order?: string) {
        calls.push([order]);
      }
    }
    ayme()(App);
    registerCompiledPom(
      App,
      manifest(
        "App",
        [root()],
        [
          actionWithParameters("sort", "App.sort", [
            {
              name: "order",
              optional: true,
              schema: { type: "string", enum: ["asc", "desc"] },
            },
          ]),
        ]
      )
    );
    const { requests, decide } = recording(
      scriptedDecisionFn([
        {
          operation: "App.sort",
          goal_met: 0.1,
          arguments: { order: "leave_unset" },
        },
        { operation: "none", goal_met: 0.9 },
      ])
    );
    const tool = await getPublishedPursueGoal(decide);
    session.pom.register(App);

    const result = (await tool.execute({
      goal: "sort the list",
      maxSteps: 5,
    })) as Record<string, unknown>;

    // The enum's own values, plus one more choice that leaves it unset.
    const offered = criteriaOf(requests[1]!).order!;
    expect(Object.keys(offered)).toEqual(["asc", "desc", "leave_unset"]);
    expect(calls).toEqual([[undefined]]);
    // The history says the parameter was left unset on purpose.
    expect(result.history).toMatchObject([
      {
        operation: "App.sort",
        chosen: {
          order: { key: "leave_unset", description: offered.leave_unset },
        },
      },
    ]);
  });

  // --- Stage two: which instance of a collection ---

  /** A list of `count` items, each the root of one collection instance. */
  function setupCollectionDom(count: number) {
    document.body.innerHTML = `
      <main>
        <ul>
          ${Array.from(
            { length: count },
            (_, index) =>
              `<li id="item-${index}" aria-label="Item ${index}">Item ${index}</li>`
          ).join("")}
        </ul>
      </main>
    `;
  }

  /**
   * A POM whose `items` collection carries one action. `itemTools` are the
   * action manifests, `itemMembers` the methods each instance answers with.
   */
  async function registerItemsPom(
    goalLoop: GoalLoopDecisionFunction,
    count: number,
    itemTools: ToolManifest[],
    itemMembers: (index: number) => Record<string, unknown>
  ) {
    setupCollectionDom(count);
    class ItemsPage {
      readonly items = Array.from({ length: count }, (_, index) =>
        rooted(page.locator(`#item-${index}`), {
          ...itemMembers(index),
        })
      );
    }
    registerCompiledPom(
      ItemsPage,
      manifest(
        "ItemsPage",
        [collection("items", "Item")],
        [],
        [{ className: "Item", members: [root()], tools: itemTools }]
      )
    );
    const tool = await getPublishedPursueGoal(goalLoop);
    session.pom.register(ItemsPage);
    return tool;
  }

  it("hands over, naming the collection instance, when the instances exceed the option limit", async () => {
    const { requests, decide } = recording(
      scriptedDecisionFn([{ operation: "Item.archive", goal_met: 0.1 }])
    );
    const tool = await registerItemsPom(
      decide,
      256,
      [action("archive", "Item.archive")],
      () => ({ archive: () => undefined })
    );

    const result = (await tool.execute({
      goal: "archive an item",
      maxSteps: 5,
    })) as Record<string, unknown>;

    // The cap still ends the run for instances; the wording names what the
    // operation acts on.
    expect(result).toMatchObject({
      reason: "needs_value",
      next: expect.stringContaining(
        "acts on a collection instance, and the current page holds more of them than one decision can offer."
      ),
      needs: { tool: "Item.archive", parameters: ["id"] },
    });
    expect(result.next).not.toContain("one element");
    expect(requests).toHaveLength(1);
    // 256 is one instance over the option limit. The run reads the page three
    // times, and each read checks every root against its siblings, so the
    // time grows with the square of the instance count: about 0.7 s locally,
    // 13 to 17 s on CI (three reads of about 5.6 s each).
  }, 30_000);

  it("asks one instance question for a nested collection", async () => {
    document.body.innerHTML = `
      <main>
        <div id="group-0"><ul><li id="item-0-0">A</li><li id="item-0-1">B</li></ul></div>
        <div id="group-1"><ul><li id="item-1-0">C</li></ul></div>
      </main>
    `;
    const acted: string[] = [];
    class GroupsPage {
      readonly groups = [0, 1].map((group) =>
        rooted(page.locator(`#group-${group}`), {
          items: (group === 0 ? [0, 1] : [0]).map((item) =>
            rooted(page.locator(`#item-${group}-${item}`), {
              open: () => acted.push(`${group}-${item}`),
            })
          ),
        })
      );
    }
    registerCompiledPom(
      GroupsPage,
      manifest(
        "GroupsPage",
        [collection("groups", "Group")],
        [],
        [
          {
            className: "Group",
            members: [root(), collection("items", "Item")],
            tools: [],
          },
          {
            className: "Item",
            members: [root()],
            tools: [action("open", "Item.open")],
          },
        ]
      )
    );
    const { requests, decide } = recording(
      scriptedDecisionFn([
        {
          operation: "Item.open",
          goal_met: 0.1,
          arguments: { id: { nth: 1 } },
        },
        { operation: "none", goal_met: 0.9 },
      ])
    );
    const tool = await getPublishedPursueGoal(decide);
    session.pom.register(GroupsPage);

    await tool.execute({ goal: "open the second item", maxSteps: 5 });

    const stageTwo = criteriaOf(requests[1]!);
    // One question, over the innermost roots only.
    expect(Object.keys(stageTwo)).toEqual(["id"]);
    expect(Object.values(offeredElements(stageTwo.id!))).toEqual([
      expect.stringMatching(/^Item on ref "(?:e|s_)\w+" \(listitem\): A$/),
      expect.stringMatching(/^Item on ref "(?:e|s_)\w+" \(listitem\): B$/),
      expect.stringMatching(/^Item on ref "(?:e|s_)\w+" \(listitem\): C$/),
    ]);
    expect(acted).toEqual(["0-1"]);
  });

  it("offers the instance root for a tool on a singular child of a collection", async () => {
    document.body.innerHTML = `
      <main>
        <div id="item-0" aria-label="Item 0"><button id="child-0">Open 0</button></div>
        <div id="item-1" aria-label="Item 1"><button id="child-1">Open 1</button></div>
      </main>
    `;
    const opened: number[] = [];
    class ItemsPage {
      readonly items = [0, 1].map((index) =>
        rooted(page.locator(`#item-${index}`), {
          child: rooted(page.locator(`#child-${index}`), {
            open: () => opened.push(index),
          }),
        })
      );
    }
    registerCompiledPom(
      ItemsPage,
      manifest(
        "ItemsPage",
        [collection("items", "Item")],
        [],
        [
          {
            className: "Item",
            members: [
              root(),
              {
                memberName: "child",
                kind: "component",
                access: "field",
                componentClassName: "Child",
                collection: false,
              },
            ],
            tools: [],
          },
          {
            className: "Child",
            members: [root()],
            tools: [action("Child.open")],
          },
        ]
      )
    );
    const { requests, decide } = recording(
      scriptedDecisionFn([
        {
          operation: "Child.open",
          goal_met: 0.1,
          arguments: { id: { nth: 1 } },
        },
        { operation: "none", goal_met: 0.9 },
      ])
    );
    const tool = await getPublishedPursueGoal(decide);
    session.pom.register(ItemsPage);

    await tool.execute({ goal: "open the second item", maxSteps: 5 });

    // The instance is addressed through the singular child's own root.
    const descriptions = Object.values(
      offeredElements(criteriaOf(requests[1]!).id!)
    );
    expect(descriptions).toEqual([
      expect.stringContaining("Child on ref"),
      expect.stringContaining("Child on ref"),
    ]);
    expect(opened).toEqual([1]);
  });

  it("does not offer a collection tool while the collection is empty", async () => {
    const { requests, decide } = recording(
      scriptedDecisionFn([{ operation: "none", goal_met: 0.1 }])
    );
    const tool = await registerItemsPom(
      decide,
      0,
      [action("archive", "Item.archive")],
      () => ({ archive: () => undefined })
    );

    const result = (await tool.execute({
      goal: "archive the second item",
      maxSteps: 5,
    })) as Record<string, unknown>;

    expect(Object.keys(criteriaOf(requests[0]!).operation!)).not.toContain(
      "Item.archive"
    );
    // No question without options is ever sent.
    expect(requests).toHaveLength(1);
    expect(result.reason).toBe("no_fitting_option");
  });

  it("hands over, naming why the goal's item was left out, instead of acting on another item", async () => {
    const archived: number[] = [];
    class Item {
      constructor(
        readonly root: ReturnType<typeof page.locator>,
        readonly index: number
      ) {}
      archive() {
        archived.push(this.index);
      }
    }
    ayme({ root: rootOf })(Item);
    ayme.action({
      available: (self: Item) =>
        self.index === last || "it is already archived",
    })(
      Item.prototype,
      "archive",
      Object.getOwnPropertyDescriptor(Item.prototype, "archive")!
    );
    // Every item but the last is unavailable, and the Handover names each.
    const last = 12;
    setupCollectionDom(last + 1);
    class ItemsPage {
      readonly items = Array.from(
        { length: last + 1 },
        (_, index) => index
      ).map((index) => new Item(page.locator(`#item-${index}`), index));
    }
    registerCompiledPom(
      ItemsPage,
      manifest(
        "ItemsPage",
        [collection("items", "Item")],
        [],
        [
          {
            className: "Item",
            members: [root()],
            tools: [action("archive", "Item.archive")],
          },
        ]
      )
    );
    // A model that knows the goal means Item 0: it picks that item, or "none
    // of these" when offered, and otherwise the best of what it is given.
    const stageTwoOptions: Record<string, string>[] = [];
    let step = 0;
    const { requests, decide } = recording(async (request) => {
      const criteria = criteriaOf(request);
      if (criteria.operation) {
        step++;
        return {
          model: "typesafe/jev-1.13",
          answers: {
            operation: choiceAnswer(
              criteria.operation,
              step === 1 ? "Item.archive" : "none"
            ),
            goal_met: { type: "noul", noul: step === 1 ? 0.1 : 0.9 },
          },
        };
      }
      const options = criteria.id!;
      stageTwoOptions.push(options);
      const keys = Object.keys(options);
      const wanted =
        keys.find((key) => options[key]!.includes('"Item 0"')) ??
        keys.find((key) => key === NONE_OF_THESE_KEY) ??
        keys[0]!;
      return {
        model: "typesafe/jev-1.13",
        answers: { id: choiceAnswer(options, wanted) },
      };
    });
    const tool = await getPublishedPursueGoal(decide);
    session.pom.register(ItemsPage);

    const result = (await tool.execute({
      goal: "archive Item 0",
      maxSteps: 5,
    })) as Record<string, unknown>;

    // Stage two offers the last item and "none of these"; the rest are left
    // out.
    expect(stageTwoOptions).toHaveLength(1);
    expect(Object.keys(stageTwoOptions[0]!)).toHaveLength(2);
    expect(Object.values(stageTwoOptions[0]!)[0]).toContain(`Item ${last}`);
    expect(Object.keys(stageTwoOptions[0]!)[1]).toBe(NONE_OF_THESE_KEY);
    // The model answers "none of these": nothing runs, and the Handover says
    // why the item it wanted was not offered.
    expect(archived).toEqual([]);
    expect(requests).toHaveLength(2);
    expect(result).toMatchObject({
      reason: "no_fitting_option",
      history: [],
    });
    expect(result.next).toMatch(
      /^No element on the current page fits the operation "Item\.archive"\. Left out: /
    );
    expect(result.next).toMatch(
      /Item on ref "(?:e|s_)\w+" \(unavailable: it is already archived\)\. Navigate to a different page or try a different approach\.$/
    );
    expect(result.next).toEqual(
      expect.stringMatching(
        /Left out: Item on ref "(?:e|s_)\w+" \(unavailable: it is already archived\), Item on ref/
      )
    );
  });

  it("names the items it could not offer when none has a ref in the page state", async () => {
    // The item is available, but inside a subtree the page state ignores,
    // here an excluded subtree, so the capture holds no ref for it.
    document.body.innerHTML = `
      <main>
        <ul data-ayme-exclude>
          <li id="item-0">Item 0</li>
        </ul>
      </main>
    `;
    class ItemsPage {
      readonly items = [rooted(page.locator("#item-0"), { archive() {} })];
    }
    registerCompiledPom(
      ItemsPage,
      manifest(
        "ItemsPage",
        [collection("items", "Item")],
        [],
        [
          {
            className: "Item",
            members: [root()],
            tools: [action("archive", "Item.archive")],
          },
        ]
      )
    );
    const { requests, decide } = recording(
      scriptedDecisionFn([{ operation: "Item.archive", goal_met: 0.1 }])
    );
    const tool = await getPublishedPursueGoal(decide);
    session.pom.register(ItemsPage);

    const result = (await tool.execute({
      goal: "archive Item 0",
      maxSteps: 5,
    })) as Record<string, unknown>;

    expect(requests).toHaveLength(1);
    expect(result).toMatchObject({
      reason: "needs_value",
      needs: { tool: "Item.archive", parameters: ["id"] },
    });
    expect(result.next).toBe(
      'The operation "Item.archive" acts on a collection instance, and the loop could offer none of its items. Left out: Item (no ref in the page state). Try a different approach.'
    );
  });

  it("asks a collection tool's enum and boolean arguments with the instance", async () => {
    const calls: unknown[][] = [];
    const { requests, decide } = recording(
      scriptedDecisionFn([
        {
          operation: "Item.configure",
          goal_met: 0.1,
          arguments: {
            id: { nth: 1 },
            "args.mode": "full",
            "args.confirm": "true",
          },
        },
        { operation: "none", goal_met: 0.9 },
      ])
    );
    const tool = await registerItemsPom(
      decide,
      2,
      [
        actionWithParameters("configure", "Item.configure", [
          {
            name: "mode",
            optional: false,
            schema: { type: "string", enum: ["compact", "full"] },
          },
          { name: "confirm", optional: false, schema: { type: "boolean" } },
        ]),
      ],
      (index) => ({
        configure: (mode: string, confirm: boolean) =>
          calls.push([index, mode, confirm]),
      })
    );

    await tool.execute({ goal: "configure the second item", maxSteps: 5 });

    // One request carries every question the chosen operation still needs.
    expect(requests).toHaveLength(3);
    expect(Object.keys(criteriaOf(requests[1]!))).toEqual([
      "id",
      "args.mode",
      "args.confirm",
    ]);
    expect(calls).toEqual([[1, "full", true]]);
  });

  it("hands over when a collection tool needs a free value", async () => {
    const { requests, decide } = recording(
      scriptedDecisionFn([{ operation: "Item.rename", goal_met: 0.1 }])
    );
    const tool = await registerItemsPom(
      decide,
      2,
      [actionWithParam("rename", "Item.rename")],
      () => ({ rename: () => undefined })
    );

    const result = await tool.execute({
      goal: "rename the second item",
      maxSteps: 5,
    });

    expect(withoutChanges(result)).toEqual({
      reason: "needs_value",
      next: expect.stringContaining("Item.rename"),
      history: [],
      needs: {
        tool: "Item.rename",
        parameters: ["id", "args.value"],
      },
    });
    expect(requests).toHaveLength(1);
  });

  it("ends the run when the model answers outside the offered instances", async () => {
    const archived: number[] = [];
    const decide = scriptedDecisionFn([
      {
        operation: "Item.archive",
        goal_met: 0.1,
        arguments: { id: { raw: "e999" } },
      },
    ]);
    const tool = await registerItemsPom(
      decide,
      3,
      [action("archive", "Item.archive")],
      (index) => ({ archive: () => archived.push(index) })
    );

    const result = await tool.execute({
      goal: "archive the second item",
      maxSteps: 5,
    });

    expect(withoutChanges(result)).toEqual({
      reason: "decide_failed",
      next: expect.stringContaining("not one of the offered options"),
      history: [],
    });
    expect(archived).toEqual([]);
  });

  // --- Option keys stay distinct within one question ---

  /** Register a POM whose single tool takes one closed-set parameter. */
  async function registerPomWithParameter(
    goalLoop: GoalLoopDecisionFunction,
    parameter: ToolManifest["parameters"][number] | ToolManifest["parameters"],
    calls: unknown[][]
  ) {
    setupDom();
    class App {
      get root() {
        return page.locator("main");
      }
      pick(value?: unknown) {
        calls.push([value]);
      }
    }
    ayme()(App);
    registerCompiledPom(
      App,
      manifest(
        "App",
        [root()],
        [
          actionWithParameters(
            "pick",
            "App.pick",
            Array.isArray(parameter) ? parameter : [parameter]
          ),
        ]
      )
    );
    const tool = await getPublishedPursueGoal(goalLoop);
    session.pom.register(App);
    return tool;
  }

  it("keeps an enum value that reads like the leave-unset choice apart from it", async () => {
    const calls: unknown[][] = [];
    const { requests, decide } = recording(
      scriptedDecisionFn([
        {
          operation: "App.pick",
          goal_met: 0.1,
          arguments: { value: { nth: 0 } },
        },
        {
          operation: "App.pick",
          goal_met: 0.1,
          arguments: { value: { nth: 2 } },
        },
        { operation: "none", goal_met: 0.9 },
      ])
    );
    const tool = await registerPomWithParameter(
      decide,
      {
        name: "value",
        optional: true,
        schema: { type: "string", enum: ["leave_unset", "asc"] },
      },
      calls
    );

    await tool.execute({ goal: "pick a value", maxSteps: 5 });

    // Both enum values and the leave-unset choice are offered.
    expect(Object.keys(criteriaOf(requests[1]!).value!)).toHaveLength(3);
    // The first option passes its value; the extra choice omits the parameter.
    expect(calls).toEqual([["leave_unset"], [undefined]]);
  });

  it("keeps enum values that differ only by type apart", async () => {
    const calls: unknown[][] = [];
    const { requests, decide } = recording(
      scriptedDecisionFn([
        {
          operation: "App.pick",
          goal_met: 0.1,
          arguments: { value: { nth: 0 } },
        },
        {
          operation: "App.pick",
          goal_met: 0.1,
          arguments: { value: { nth: 1 } },
        },
        { operation: "none", goal_met: 0.9 },
      ])
    );
    const tool = await registerPomWithParameter(
      decide,
      { name: "value", optional: false, schema: { enum: [1, "1"] } },
      calls
    );

    await tool.execute({ goal: "pick a value", maxSteps: 5 });

    expect(Object.keys(criteriaOf(requests[1]!).value!)).toHaveLength(2);
    expect(calls).toEqual([[1], ["1"]]);
  });

  it("hands over instead of asking when an enum holds more values than the limit", async () => {
    const calls: unknown[][] = [];
    const { requests, decide } = recording(
      scriptedDecisionFn([{ operation: "App.pick", goal_met: 0.1 }])
    );
    const tool = await registerPomWithParameter(
      decide,
      {
        name: "value",
        optional: false,
        schema: {
          type: "string",
          enum: Array.from({ length: 256 }, (_, index) => `value-${index}`),
        },
      },
      calls
    );

    const result = await tool.execute({ goal: "pick a value", maxSteps: 5 });

    expect(result).toMatchObject({
      reason: "needs_value",
      needs: { tool: "App.pick", parameters: ["value"] },
    });
    // The oversized question is never sent.
    expect(requests).toHaveLength(1);
    expect(calls).toEqual([]);
  });

  const sortTuple = {
    name: "value",
    optional: false,
    schema: {
      type: "array",
      prefixItems: [
        { type: "string", enum: ["asc", "desc"] },
        { type: "string" },
      ],
      minItems: 2,
      maxItems: 2,
    },
  } as const;

  it("fills a tuple slot by slot and runs the action with it", async () => {
    const calls: unknown[][] = [];
    const tool = await registerPomWithParameter(
      scriptedDecisionFn([
        {
          operation: "App.pick",
          goal_met: 0.1,
          arguments: { "value.0": "desc", "value.1": "column" },
        },
        { operation: "none", goal_met: 0.9 },
      ]),
      sortTuple,
      calls
    );

    await tool.execute({
      goal: "sort by price, highest first",
      maxSteps: 5,
      values: { column: "price" },
    });

    expect(calls).toEqual([[["desc", "price"]]]);
  });

  it("names a required tuple as a whole, and no optional parameter, when it hands over", async () => {
    const tool = await registerPomWithParameter(
      scriptedDecisionFn([{ operation: "App.pick", goal_met: 0.1 }]),
      [sortTuple, { name: "note", optional: true, schema: { type: "string" } }],
      []
    );

    const result = await tool.execute({
      goal: "sort by price",
      maxSteps: 5,
      values: { count: 3 },
    });

    expect(result).toMatchObject({
      reason: "needs_value",
      needs: { tool: "App.pick", parameters: ["value"] },
    });
  });

  it("leaves an optional parameter unset when its options exceed the limit", async () => {
    const calls: unknown[][] = [];
    const { requests, decide } = recording(
      scriptedDecisionFn([
        { operation: "App.pick", goal_met: 0.1 },
        { operation: "none", goal_met: 0.9 },
      ])
    );
    // 255 values plus the leave-unset choice would be one option too many.
    const tool = await registerPomWithParameter(
      decide,
      {
        name: "value",
        optional: true,
        schema: {
          type: "string",
          enum: Array.from({ length: 255 }, (_, index) => `value-${index}`),
        },
      },
      calls
    );

    await tool.execute({ goal: "pick a value", maxSteps: 5 });

    // Two steps, each one stage-one request; no stage two was asked.
    expect(requests).toHaveLength(2);
    expect(calls).toEqual([[undefined]]);
  });
});
