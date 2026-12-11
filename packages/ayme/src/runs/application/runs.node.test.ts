import { selectors, type Page } from "@playwright/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createNodeHost, observePageObjects } from "../../internal";
import { callers, RuntimeStateError } from "../../shared";
import type { Run } from "./runLog";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

useChromium();

const SAVE = { note: "draft" };

/** A Page Object whose actions press the page's buttons, or read it. */
class Form {
  constructor(readonly page: Page) {}
  async save() {
    await this.page.getByRole("button", { name: "Save" }).click();
  }
  async remove() {
    await this.page
      .getByRole("button", { name: "Delete" })
      .click({ timeout: 500 });
  }
  read() {
    return { heading: "Form" };
  }
}
compiled(Form, {
  className: "Form",
  members: [],
  tools: [
    {
      methodName: "save",
      toolName: "Form.save",
      parameters: [
        { name: "note", optional: true, schema: { type: "string" } },
      ],
    },
    { methodName: "remove", toolName: "Form.remove", parameters: [] },
    { methodName: "read", toolName: "Form.read", parameters: [] },
  ],
  components: [],
});

describe("The Run log, ayme.runs, of a Node Host", () => {
  let ayme: NodeHost;
  let page: Page;

  beforeEach(async () => {
    page = await pageShowing("<main><button>Save</button></main>");
    ayme = await hostOn(page, [Form]);
    // Form has no root: its tools are available once a read has seen it.
    await observePageObjects(ayme);
  });

  /** The Runs this test started, past the ones earlier tests left. */
  function runsSince(before: readonly Run[]): readonly Run[] {
    const earlier = new Set(before.map((run) => run.id));
    return ayme.runs.list().filter((run) => !earlier.has(run.id));
  }

  it("records a Run for the app by default and for a named Caller", async () => {
    const before = ayme.runs.list();
    const startedAt = Date.now();

    const byDefault = await ayme.tools.run("Form.save", SAVE);
    const named = await ayme.tools.run("Form.save", SAVE, {
      by: "support-assistant",
    });

    const runs = runsSince(before);
    expect(runs).toEqual([
      expect.objectContaining({
        tool: "Form.save",
        input: SAVE,
        by: callers.app,
        status: "succeeded",
        result: byDefault,
      }),
      expect.objectContaining({
        tool: "Form.save",
        input: SAVE,
        by: "support-assistant",
        status: "succeeded",
        result: named,
      }),
    ]);
    expect(runs[0]!.id).not.toBe(runs[1]!.id);
    for (const run of runs) {
      expect(run.startedAt).toBeGreaterThanOrEqual(startedAt);
      expect(run.durationMs).toBeGreaterThanOrEqual(0);
    }
  });

  it("lists a Run as running when its turn starts, and tells subscribers when it starts, gains an Interaction and ends", async () => {
    const before = ayme.runs.list();
    const heard: (readonly Run[])[] = [];
    const unsubscribe = ayme.runs.subscribe(() =>
      heard.push(runsSince(before))
    );

    await ayme.tools.run("Form.save", SAVE, { by: callers.inspector });
    unsubscribe();
    await ayme.tools.run("Form.save", SAVE);

    expect(heard).toHaveLength(3);
    const [started, clicked, ended] = heard;
    expect(started).toEqual([
      expect.objectContaining({
        tool: "Form.save",
        by: callers.inspector,
        status: "running",
      }),
    ]);
    expect(started![0]).not.toHaveProperty("durationMs");
    expect(clicked).toEqual([
      expect.objectContaining({
        id: started![0]!.id,
        status: "running",
        interactions: [expect.objectContaining({ operation: "click" })],
      }),
    ]);
    expect(ended).toEqual([
      expect.objectContaining({
        id: started![0]!.id,
        status: "succeeded",
        durationMs: expect.any(Number),
      }),
    ]);
  });

  it("reports a subscriber that throws apart, and runs and records the Run as usual", async () => {
    const reported = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new Error("listener broke");
    const unsubscribe = ayme.runs.subscribe(() => {
      throw failure;
    });
    const before = ayme.runs.list();

    let reports: unknown[][];
    try {
      await expect(ayme.tools.run("Form.save", SAVE)).resolves.toMatchObject({
        settled: expect.any(Boolean),
      });
    } finally {
      unsubscribe();
      reports = reported.mock.calls;
      reported.mockRestore();
    }

    expect(runsSince(before)).toEqual([
      expect.objectContaining({ tool: "Form.save", status: "succeeded" }),
    ]);
    expect(reports).toContainEqual([expect.any(String), failure]);
  });

  it("records a failed Run with its error text, and still throws the ayme error", async () => {
    const before = ayme.runs.list();
    const missing = {};

    const error = await ayme.tools
      .run("Form.remove", missing, { by: "support-assistant" })
      .catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(Error);
    const { name, message } = error as Error;
    expect(runsSince(before)).toEqual([
      expect.objectContaining({
        tool: "Form.remove",
        input: missing,
        by: "support-assistant",
        status: "failed",
        error: `${name}: ${message}`,
        durationMs: expect.any(Number),
      }),
    ]);
    expect(runsSince(before)[0]).not.toHaveProperty("result");
  });

  it("records a Run of a tool that does not exist as failed, and still throws", async () => {
    const before = ayme.runs.list();

    const error = await ayme.tools
      .run("Nowhere.save", {}, { by: "support-assistant" })
      .catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(RuntimeStateError);
    expect(runsSince(before)).toEqual([
      expect.objectContaining({
        tool: "Nowhere.save",
        input: {},
        by: "support-assistant",
        status: "failed",
        error: 'RuntimeStateError: There is no tool "Nowhere.save".',
        durationMs: expect.any(Number),
      }),
    ]);
  });

  it("records a Run started while the session is stopped as failed, and still throws", async () => {
    // A host of its own page, started and stopped.
    ayme = createNodeHost(
      {
        page: await pageShowing("<main><button>Save</button></main>"),
        pageObjects: [Form],
      },
      selectors
    );
    (await ayme.start())();
    const before = ayme.runs.list();

    const error = await ayme.tools
      .run("Form.save", SAVE)
      .catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(RuntimeStateError);
    expect(runsSince(before)).toEqual([
      expect.objectContaining({
        tool: "Form.save",
        input: SAVE,
        by: callers.app,
        status: "failed",
        error:
          'RuntimeStateError: Cannot run the tool "Form.save": the ayme runtime session is not started.',
      }),
    ]);
  });

  it("keeps the result as it returned, whatever happens to the returned value later", async () => {
    const before = ayme.runs.list();

    const answer = (await ayme.tools.run("Form.read", {})) as {
      result: unknown;
    };
    const { result } = answer;
    answer.result = "changed later";

    expect(runsSince(before)[0]!.result).toMatchObject({ result });
  });

  it("keeps the newest 200 Runs", async () => {
    const first = await ayme.tools
      .run("page_objects", {}, { by: "first" })
      .then(() => ayme.runs.list().at(-1)!);
    for (let index = 0; index < 200; index++)
      await ayme.tools.run("page_objects", {});

    const runs = ayme.runs.list();
    expect(runs).toHaveLength(200);
    expect(runs.map((run) => run.id)).not.toContain(first.id);
    expect(runs.every((run) => run.by === callers.app)).toBe(true);
  });
});
