import { describe, expect, it, vi } from "vitest";
import type { PageObjectId, PageObjectTreeRead } from "../page-objects/domain";
import { treeRead } from "../../testing/pageObjectTree.testSupport";
import { InPageVersionError } from "../in-page";
import { markFailedAfterFullLoad } from "../runs/application";
import type { ToolInfo } from "../shared";
import {
  pageObjectToolSource,
  type PageObjectToolSession,
} from "./pageObjectToolSource";

// The answer an agent gets from a Page Object Tool, through WebMCP and
// through `ayme mcp` alike, from a stand-in session.

const tool = (name: string, group: ToolInfo["group"]): ToolInfo => ({
  name,
  inputSchema: { type: "object" },
  group,
  available: true,
});

const TOOLS = [
  tool("page_objects", "agent"),
  tool("goal", "agent"),
  tool("Item.archive", "pageObject"),
  tool("ListPage.add", "pageObject"),
];

/** A ListPage of items named `names`, each item's name an element of its own. */
const list = (...names: string[]): PageObjectTreeRead =>
  treeRead(
    names.map((name, at) => `- generic [ref=e${at + 1}]: ${name}`).join("\n"),
    (elements) => [
      {
        className: "ListPage",
        children: [
          {
            kind: "objects",
            name: "items",
            objects: names.map((_, at) => ({
              className: "Item",
              id: `po${at + 1}` as PageObjectId,
              children: [elements("name", `e${at + 1}`)],
            })),
          },
        ],
      },
    ]
  );

/**
 * A session whose page shows `trees` one after the other, a read at a
 * time, at `urls` one after the other, and whose runs answer `answer`.
 */
function session({
  trees = [list("Milk")],
  urls = ["http://app/list"],
  answer,
  toolsBeforeRead = TOOLS,
}: {
  trees?: PageObjectTreeRead[];
  urls?: string[];
  answer: () => Promise<unknown>;
  /** The tools the session lists until a read of the tree probed the
   * page. */
  toolsBeforeRead?: readonly ToolInfo[];
}) {
  let read = 0;
  let at = 0;
  const run = vi.fn<PageObjectToolSession["run"]>(() => answer());
  const readPageObjectTree = vi.fn(
    async () => trees[Math.min(read++, trees.length - 1)]!
  );
  const stub: PageObjectToolSession = {
    list: () => (read === 0 ? toolsBeforeRead : TOOLS),
    run,
    inTurn: (turn) =>
      turn({
        run,
        readPageObjectTree,
        url: () => urls[Math.min(at++, urls.length - 1)]!,
      }),
  };
  return { stub, run, readPageObjectTree };
}

/**
 * A page whose `ListPage` shows a count, its runs one turn at a time as the
 * session's queue takes them: `ListPage.add` adds one to the count a moment
 * after it starts and returns the new count.
 */
function countingPage() {
  let count = 0;
  let last: Promise<unknown> = Promise.resolve();
  const takeTurn = <T>(turn: () => Promise<T>): Promise<T> => {
    const ran = last.then(turn);
    last = ran.catch(() => {});
    return ran;
  };
  const tree = () =>
    treeRead(`- generic [ref=e1]: ${count}`, (elements) => [
      { className: "ListPage", children: [elements("count", "e1")] },
    ]);
  const add = async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    count += 1;
    return { settled: true, result: count };
  };
  const stub: PageObjectToolSession = {
    list: () => TOOLS,
    run: () => takeTurn(add),
    inTurn: (turn) =>
      takeTurn(() =>
        turn({
          run: add,
          readPageObjectTree: async () => tree(),
          url: () => "http://app/list",
        })
      ),
  };
  return stub;
}

const FULL_RECORD = { settled: true };

describe("a Page Object Tool's answer to an agent", () => {
  it("is whether the page settled and what the action returned", async () => {
    const { stub, run } = session({
      answer: async () => ({ ...FULL_RECORD, result: { count: 2 } }),
    });

    const answer = await pageObjectToolSource(stub).run("ListPage.add", {
      args: { name: "Eggs" },
    });

    expect(answer).toEqual({ settled: true, result: { count: 2 } });
    expect(run).toHaveBeenCalledExactlyOnceWith("ListPage.add", {
      args: { name: "Eggs" },
    });
  });

  it("carries the URL only when the action changed it", async () => {
    const { stub } = session({
      urls: ["http://app/list", "http://app/item/1"],
      answer: async () => FULL_RECORD,
    });

    expect(await pageObjectToolSource(stub).run("ListPage.add", {})).toEqual({
      settled: true,
      url: "http://app/item/1",
    });
  });

  it("answers that the page has not settled while a new document loads, with the URL it loads, and reads no tree of the old document", async () => {
    const { stub, readPageObjectTree } = session({
      answer: async () => ({ settled: false, loading: "http://app/item/1" }),
    });

    const answer = await pageObjectToolSource(stub).run("ListPage.add", {});

    expect(answer).toEqual({
      settled: false,
      url: "http://app/item/1",
    });
    expect(readPageObjectTree).toHaveBeenCalledOnce();
  });

  it("answers that the page has not settled while it reloads the URL it shows, with no URL", async () => {
    const { stub } = session({
      answer: async () => ({ settled: false, loading: "http://app/list" }),
    });

    expect(await pageObjectToolSource(stub).run("ListPage.add", {})).toEqual({
      settled: false,
    });
  });

  it("still runs the action when the read before it fails, and answers without the changes", async () => {
    const { stub, run, readPageObjectTree } = session({
      trees: [list("Milk"), list("Milk", "Eggs")],
      answer: async () => ({ settled: true, result: 2 }),
    });
    readPageObjectTree.mockRejectedValueOnce(new Error("Target closed"));

    expect(await pageObjectToolSource(stub).run("ListPage.add", {})).toEqual({
      settled: true,
      result: 2,
    });
    expect(run).toHaveBeenCalledOnce();
  });

  it("fails with the error alone when the action threw after the full load it started, and reads no tree for it", async () => {
    const refused = new Error("The next page refused the sign-in.");
    markFailedAfterFullLoad(refused);
    const { stub, readPageObjectTree } = session({
      trees: [list("Milk"), list("Milk", "Eggs")],
      answer: () => Promise.reject(refused),
    });

    const failure: unknown = await pageObjectToolSource(stub)
      .run("ListPage.add", {})
      .catch((error: unknown) => error);

    expect(failure).toBe(refused);
    expect(failure).not.toHaveProperty("changes");
    expect(readPageObjectTree).toHaveBeenCalledOnce();
  });

  it("carries the change in the Page Object Tree, a Page Object that appeared in full with its children and id", async () => {
    const { stub } = session({
      trees: [list("Milk"), list("Milk", "Eggs")],
      answer: async () => FULL_RECORD,
    });

    expect(await pageObjectToolSource(stub).run("ListPage.add", {})).toEqual({
      settled: true,
      changes: [
        "ListPage",
        "  items:",
        "    + Item po2",
        "        name: text: Eggs",
      ].join("\n"),
    });
  });

  it("refuses with the reason alone", async () => {
    const refusal = new Error("Item.archive is unavailable: it is archived.");
    const { stub } = session({
      answer: () => Promise.reject(refusal),
    });

    const error = await pageObjectToolSource(stub)
      .run("Item.archive", { id: "po1" })
      .catch((caught: unknown) => caught);

    expect(error).toBe(refusal);
    expect({ ...(error as object) }).toEqual({});
  });

  it("fails with what failed and how the Page Object Tree changed while it ran", async () => {
    const failure = new Error("Timeout 5000ms exceeded.");
    const { stub } = session({
      trees: [list("Milk"), list("Milk", "Eggs")],
      answer: () => Promise.reject(failure),
    });

    const error = await pageObjectToolSource(stub)
      .run("ListPage.add", {})
      .catch((caught: unknown) => caught);

    expect(error).toBe(failure);
    expect({ ...(error as object) }).toEqual({
      changes: [
        "ListPage",
        "  items:",
        "    + Item po2",
        "        name: text: Eggs",
      ].join("\n"),
    });
  });

  it("fails with what failed alone when the Page Object Tree did not change", async () => {
    const failure = new Error("Timeout 5000ms exceeded.");
    const { stub } = session({ answer: () => Promise.reject(failure) });

    const error = await pageObjectToolSource(stub)
      .run("ListPage.add", {})
      .catch((caught: unknown) => caught);

    expect(error).toBe(failure);
    expect((error as Error).message).toBe("Timeout 5000ms exceeded.");
    expect({ ...(error as object) }).toEqual({});
  });

  it("fails without the changes an earlier call left on its error, when this call changed nothing", async () => {
    const reused = Object.assign(new Error("Timeout 5000ms exceeded."), {
      changes: "ListPage\n  - Item po9",
    });
    const { stub } = session({ answer: () => Promise.reject(reused) });

    const error = await pageObjectToolSource(stub)
      .run("ListPage.add", {})
      .catch((caught: unknown) => caught);

    expect(error).toBe(reused);
    expect(error).not.toHaveProperty("changes");
  });

  it("fails without the changes an earlier call left on its error, after the full load it started", async () => {
    const reused = Object.assign(new Error("The next page refused."), {
      changes: "ListPage\n  - Item po9",
    });
    markFailedAfterFullLoad(reused);
    const { stub } = session({ answer: () => Promise.reject(reused) });

    const error = await pageObjectToolSource(stub)
      .run("ListPage.add", {})
      .catch((caught: unknown) => caught);

    expect(error).toBe(reused);
    expect(error).not.toHaveProperty("changes");
  });

  it.each([undefined, null])(
    "fails with what the action rejected with when it is %s",
    async (rejected) => {
      const { stub } = session({ answer: () => Promise.reject(rejected) });

      const error = await pageObjectToolSource(stub)
        .run("ListPage.add", {})
        .then(
          () => "resolved",
          (caught: unknown) => caught
        );

      expect(error).toBe(rejected);
    }
  );

  it("leaves every other tool's answer as the session gives it", async () => {
    const failure = Object.assign(new Error("No element."), {
      changes: "- dialog",
    });
    const { stub } = session({ answer: async () => FULL_RECORD });
    const source = pageObjectToolSource(stub);

    expect(await source.run("goal", {})).toBe(FULL_RECORD);
    stub.run = () => Promise.reject(failure);
    await expect(source.run("goal", {})).rejects.toMatchObject({
      changes: "- dialog",
    });
  });

  it("answers page_objects with the session's text", async () => {
    const { stub } = session({ answer: async () => "ListPage" });
    expect(await pageObjectToolSource(stub).run("page_objects", {})).toBe(
      "ListPage"
    );
  });

  it("carries the change its own action made when two calls run at once", async () => {
    const source = pageObjectToolSource(countingPage());

    const answers = await Promise.all([
      source.run("ListPage.add", {}),
      source.run("ListPage.add", {}),
    ]);

    expect(answers).toEqual([
      {
        settled: true,
        result: 1,
        changes: ["ListPage", "  count: text: 0 → 1"].join("\n"),
      },
      {
        settled: true,
        result: 2,
        changes: ["ListPage", "  count: text: 1 → 2"].join("\n"),
      },
    ]);
  });
});

describe("a Page Object Tool's answer to a Caller that runs Page Object Tools alone", () => {
  const only = { pageObjectToolsOnly: true } as const;

  it("runs a Page Object Tool the session lists only once the call's turn has read the page", async () => {
    const { stub } = session({
      toolsBeforeRead: [],
      answer: async () => ({ ...FULL_RECORD, result: 2 }),
    });

    expect(
      await pageObjectToolSource(stub, only).run("ListPage.add", {})
    ).toEqual({ settled: true, result: 2 });
  });

  it.each(["page_objects", "goal"])(
    "refuses %s, which is not a Page Object Tool, as a tool there is not, and runs nothing",
    async (name) => {
      const { stub, run } = session({ answer: async () => FULL_RECORD });

      await expect(
        pageObjectToolSource(stub, only).run(name, {})
      ).rejects.toThrow(`There is no tool "${name}".`);
      expect(run).not.toHaveBeenCalled();
    }
  );

  it("refuses with the error naming both versions when the page runs ayme's in-page module of another version, before the tool is looked up", async () => {
    const versions = new InPageVersionError(
      "This document runs ayme's in-page module 1.0.0; this host is 1.1.0."
    );
    const run = vi.fn<PageObjectToolSession["run"]>(async () => {
      throw new Error('The tool "ListPage.add" is unavailable.');
    });
    const stub: PageObjectToolSession = {
      list: () => [],
      run,
      inTurn: (turn) =>
        turn({
          run,
          readPageObjectTree: () => Promise.reject(versions),
          url: () => "http://app/list",
        }),
    };

    await expect(
      pageObjectToolSource(stub, only).run("ListPage.add", {})
    ).rejects.toBe(versions);
    expect(run).not.toHaveBeenCalled();
  });
});
