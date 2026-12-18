import { describe, expect, it, vi } from "vitest";
import type { PageObjectId, PageObjectTreeRead } from "../page-objects/domain";
import { treeRead } from "../../testing/pageObjectTree.testSupport";
import { InPageVersionError } from "../in-page";
import type { ActionResult } from "../page-state/domain";
import { markFailedAfterFullLoad, markRefused } from "../runs/application";
import { answerPageObjectTool } from "./pageObjectToolAnswer";

// The answer every Caller gets from a Page Object Tool's Run, and the Run
// log records, from a stand-in page.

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
 * A page that shows `trees` one after the other, a read at a time, at
 * `urls` one after the other, and whose action answers `answer`.
 */
function session({
  trees = [list("Milk")],
  urls = ["http://app/list"],
  answer,
}: {
  trees?: PageObjectTreeRead[];
  urls?: string[];
  answer: () => Promise<unknown>;
}) {
  let read = 0;
  let at = 0;
  const run = vi.fn(() => answer() as Promise<ActionResult>);
  const readPageObjectTree = vi.fn(
    async () => trees[Math.min(read++, trees.length - 1)]!
  );
  const page = {
    readPageObjectTree,
    url: () => urls[Math.min(at++, urls.length - 1)]!,
  };
  return { stub: { page, run }, run, readPageObjectTree };
}

const answerOf = ({ page, run }: ReturnType<typeof session>["stub"]) =>
  answerPageObjectTool(page, run);

const FULL_RECORD = { settled: true };

describe("a Page Object Tool's answer", () => {
  it("is whether the page settled and what the action returned", async () => {
    const { stub, run } = session({
      answer: async () => ({ ...FULL_RECORD, result: { count: 2 } }),
    });

    const answer = await answerOf(stub);

    expect(answer).toEqual({ settled: true, result: { count: 2 } });
    expect(run).toHaveBeenCalledOnce();
  });

  it("carries the URL only when the action changed it", async () => {
    const { stub } = session({
      urls: ["http://app/list", "http://app/item/1"],
      answer: async () => FULL_RECORD,
    });

    expect(await answerOf(stub)).toEqual({
      settled: true,
      url: "http://app/item/1",
    });
  });

  it("answers that the page has not settled while a new document loads, with the URL it loads, and reads no tree of the old document", async () => {
    const { stub, readPageObjectTree } = session({
      answer: async () => ({ settled: false, loading: "http://app/item/1" }),
    });

    const answer = await answerOf(stub);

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

    expect(await answerOf(stub)).toEqual({
      settled: false,
    });
  });

  it("still runs the action when the read before it fails, and answers without the changes", async () => {
    const { stub, run, readPageObjectTree } = session({
      trees: [list("Milk"), list("Milk", "Eggs")],
      answer: async () => ({ settled: true, result: 2 }),
    });
    readPageObjectTree.mockRejectedValueOnce(new Error("Target closed"));

    expect(await answerOf(stub)).toEqual({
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

    const failure: unknown = await answerOf(stub).catch(
      (error: unknown) => error
    );

    expect(failure).toBe(refused);
    expect(failure).not.toHaveProperty("changes");
    expect(readPageObjectTree).toHaveBeenCalledOnce();
  });

  it("fails with the text alone when the action threw a value that is not an Error after the full load it started, and reads no tree for it", async () => {
    const { stub, readPageObjectTree } = session({
      trees: [list("Milk"), list("Milk", "Eggs")],
      answer: () =>
        Promise.reject(markFailedAfterFullLoad("The next page refused.")),
    });

    const failure: unknown = await answerOf(stub).catch(
      (error: unknown) => error
    );

    expect(String(failure)).toContain("The next page refused.");
    expect(failure).not.toHaveProperty("changes");
    expect(readPageObjectTree).toHaveBeenCalledOnce();
  });

  it("carries the change in the Page Object Tree, a Page Object that appeared in full with its children and id", async () => {
    const { stub } = session({
      trees: [list("Milk"), list("Milk", "Eggs")],
      answer: async () => FULL_RECORD,
    });

    expect(await answerOf(stub)).toEqual({
      settled: true,
      changes: [
        "ListPage",
        "  items:",
        "    + Item po2",
        "        name: text: Eggs",
      ].join("\n"),
    });
  });

  it("says why a child that started throwing while the action ran threw, since an answer carries no block", async () => {
    const throwing = treeRead("- generic [ref=e1]: Milk", () => [
      {
        className: "ListPage",
        children: [{ kind: "threw", name: "items", error: "store is null" }],
      },
    ]);
    const { stub } = session({
      trees: [list("Milk"), throwing],
      answer: async () => FULL_RECORD,
    });

    expect(await answerOf(stub)).toEqual({
      settled: true,
      changes: [
        "ListPage",
        "  items (removed)",
        "  + items: (threw store is null)",
      ].join("\n"),
    });
  });

  it("refuses with the reason alone", async () => {
    const refusal = new Error("Item.archive is unavailable: it is archived.");
    const { stub } = session({
      answer: () => Promise.reject(refusal),
    });

    const error = await answerOf(stub).catch((caught: unknown) => caught);

    expect(error).toBe(refusal);
    expect({ ...(error as object) }).toEqual({});
  });

  it("fails with what failed and how the Page Object Tree changed while it ran", async () => {
    const failure = new Error("Timeout 5000ms exceeded.");
    const { stub } = session({
      trees: [list("Milk"), list("Milk", "Eggs")],
      answer: () => Promise.reject(failure),
    });

    const error = await answerOf(stub).catch((caught: unknown) => caught);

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

    const error = await answerOf(stub).catch((caught: unknown) => caught);

    expect(error).toBe(failure);
    expect((error as Error).message).toBe("Timeout 5000ms exceeded.");
    expect({ ...(error as object) }).toEqual({});
  });

  it("fails without the changes an earlier call left on its error, when this call changed nothing", async () => {
    const reused = Object.assign(new Error("Timeout 5000ms exceeded."), {
      changes: "ListPage\n  - Item po9",
    });
    const { stub } = session({ answer: () => Promise.reject(reused) });

    const error = await answerOf(stub).catch((caught: unknown) => caught);

    expect(error).toBe(reused);
    expect(error).not.toHaveProperty("changes");
  });

  it("fails without the changes an earlier call left on its error, after the full load it started", async () => {
    const reused = Object.assign(new Error("The next page refused."), {
      changes: "ListPage\n  - Item po9",
    });
    markFailedAfterFullLoad(reused);
    const { stub } = session({ answer: () => Promise.reject(reused) });

    const error = await answerOf(stub).catch((caught: unknown) => caught);

    expect(error).toBe(reused);
    expect(error).not.toHaveProperty("changes");
  });

  it("fails with a thrown value that is no Error as its text, with how the Page Object Tree changed, keeping the value as the cause", async () => {
    const { stub } = session({
      trees: [list("Milk"), list("Milk", "Eggs")],
      answer: () => Promise.reject("Weekly summaries are managed by your team"),
    });

    const error = await answerOf(stub).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({
      message: "Weekly summaries are managed by your team",
      cause: "Weekly summaries are managed by your team",
      changes: expect.stringContaining("+ Item po2"),
    });
  });

  it("fails with a frozen error as itself to every reader, carrying how the Page Object Tree changed", async () => {
    class Locked extends Error {
      override name = "Locked";
    }
    const failure = Object.freeze(new Locked("Settings are locked."));
    const { stub } = session({
      trees: [list("Milk"), list("Milk", "Eggs")],
      answer: () => Promise.reject(failure),
    });

    const error = await answerOf(stub).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Locked);
    expect(error).toMatchObject({
      name: "Locked",
      message: "Settings are locked.",
      changes: expect.stringContaining("+ Item po2"),
    });
  });

  it("fails with a frozen error that carried changes before without them, when this call changed nothing", async () => {
    const failure = Object.freeze(
      Object.assign(new Error("Settings are locked."), {
        changes: "ListPage\n  - Item po9",
      })
    );
    const { stub } = session({ answer: () => Promise.reject(failure) });

    const error = await answerOf(stub).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ message: "Settings are locked." });
    expect((error as { changes?: string }).changes).toBeUndefined();
  });

  it("tells the classes of the Page Objects that appeared, when it read the tree before and after", async () => {
    const { stub } = session({
      trees: [list(), list("Milk")],
      answer: async () => FULL_RECORD,
    });
    const newClasses = vi.fn();

    await answerPageObjectTool(stub.page, stub.run, newClasses);

    expect(newClasses).toHaveBeenCalledExactlyOnceWith(["Item"]);
  });

  it("tells no classes when a read of the Page Object Tree failed before the action or after it", async () => {
    for (const failingRead of [0, 1]) {
      const { stub, readPageObjectTree } = session({
        trees: [list(), list("Milk")],
        answer: async () => FULL_RECORD,
      });
      const read = readPageObjectTree.getMockImplementation()!;
      let reads = 0;
      readPageObjectTree.mockImplementation(async () => {
        if (reads++ === failingRead) throw new Error("Target closed");
        return read();
      });
      const newClasses = vi.fn();

      await answerPageObjectTool(stub.page, stub.run, newClasses);

      expect(newClasses).not.toHaveBeenCalled();
    }
  });

  it("fails with what failed alone when a read of the Page Object Tree failed before the action or after it", async () => {
    for (const failingRead of [0, 1]) {
      const failure = new Error("Timeout 5000ms exceeded.");
      const { stub, readPageObjectTree } = session({
        trees: [list("Milk"), list("Milk", "Eggs")],
        answer: () => Promise.reject(failure),
      });
      const read = readPageObjectTree.getMockImplementation()!;
      let reads = 0;
      readPageObjectTree.mockImplementation(async () => {
        if (reads++ === failingRead) throw new Error("Target closed");
        return read();
      });

      const error = await answerOf(stub).catch((caught: unknown) => caught);

      expect(error).toBe(failure);
      expect({ ...(error as object) }).toEqual({});
    }
  });

  describe("the Page Object Code that threw on the page the call was judged against", () => {
    const THREW = [
      {
        where: "PresentThrows",
        what: "present",
        error: "ReferenceError: URLPattern is not defined",
      },
    ] as const;
    const withThrew = (read: PageObjectTreeRead): PageObjectTreeRead => ({
      ...read,
      threw: THREW,
    });

    it("rides on a refusal, as it was before the action", async () => {
      const refusal = markRefused(new Error("PresentThrows.a is unavailable."));
      const { stub } = session({
        trees: [withThrew(list("Milk")), list("Milk")],
        answer: () => Promise.reject(refusal),
      });

      const error = await answerOf(stub).catch((caught: unknown) => caught);

      expect(error).toBe(refusal);
      expect({ ...(error as object) }).toEqual({
        pageObjectCodeFailures: THREW,
      });
    });

    it("carries the Page Object Code that threw alone, though ayme's own diagnostics are listed beside it, and nothing when there are only diagnostics", async () => {
      const diagnostic = { diagnostic: "Drawer: its root matches 2 elements." };
      const refuse = () =>
        markRefused(new Error("PresentThrows.a is unavailable."));
      const { stub } = session({
        trees: [
          { ...list("Milk"), threw: [diagnostic, ...THREW] },
          list("Milk"),
        ],
        answer: () => Promise.reject(refuse()),
      });
      const error = await answerOf(stub).catch((caught: unknown) => caught);
      expect(error).toHaveProperty("pageObjectCodeFailures", THREW);

      const { stub: onlyDiagnostics } = session({
        trees: [{ ...list("Milk"), threw: [diagnostic] }, list("Milk")],
        answer: () => Promise.reject(refuse()),
      });
      const other = await answerOf(onlyDiagnostics).catch(
        (caught: unknown) => caught
      );
      expect(other).not.toHaveProperty("pageObjectCodeFailures");
    });

    it("rides on a refusal the action's lookup threw before it returned a promise", async () => {
      const refusal = markRefused(new Error("PresentThrows.a is unavailable."));
      const { stub } = session({
        trees: [withThrew(list("Milk"))],
        answer: () => {
          throw refusal;
        },
      });

      const error = await answerOf(stub).catch((caught: unknown) => caught);

      expect(error).toBe(refusal);
      expect(error).toHaveProperty("pageObjectCodeFailures", THREW);
    });

    it("rides on no refusal of a page whose tree could not be read", async () => {
      const refusal = markRefused(new Error("PresentThrows.a is unavailable."));
      const { stub, readPageObjectTree } = session({
        trees: [],
        answer: () => Promise.reject(refusal),
      });
      readPageObjectTree.mockRejectedValue(new Error("Target closed"));

      const error = await answerOf(stub).catch((caught: unknown) => caught);

      expect(error).toBe(refusal);
      expect(error).not.toHaveProperty("pageObjectCodeFailures");
    });

    it("rides on no error the action threw, whatever threw on the page", async () => {
      const failure = new Error("Timeout 5000ms exceeded.");
      const { stub } = session({
        trees: [withThrew(list("Milk")), withThrew(list("Milk"))],
        answer: () => Promise.reject(failure),
      });

      const error = await answerOf(stub).catch((caught: unknown) => caught);

      expect(error).toBe(failure);
      expect(error).not.toHaveProperty("pageObjectCodeFailures");
    });

    it("rides on a frozen refusal, with how the Page Object Tree changed", async () => {
      const frozen = markRefused(
        Object.freeze(new Error("Settings are locked."))
      );
      const { stub } = session({
        trees: [withThrew(list("Milk")), withThrew(list("Milk", "Eggs"))],
        answer: () => Promise.reject(frozen),
      });

      const error = await answerOf(stub).catch((caught: unknown) => caught);

      expect(error).toMatchObject({
        message: "Settings are locked.",
        pageObjectCodeFailures: THREW,
        changes: expect.stringContaining("+ Item po2"),
      });
    });

    it("is left off an error an earlier call left it on, when none threw now or after the full load it started", async () => {
      const reused = () =>
        markRefused(
          Object.assign(new Error("x"), { pageObjectCodeFailures: THREW })
        );
      const quiet = session({ answer: () => Promise.reject(reused()) });
      const loaded = reused();
      markFailedAfterFullLoad(loaded);
      const full = session({
        trees: [withThrew(list("Milk"))],
        answer: () => Promise.reject(loaded),
      });
      const frozen = session({
        answer: () =>
          Promise.reject(
            Object.freeze(
              Object.assign(new Error("x"), { pageObjectCodeFailures: THREW })
            )
          ),
      });

      for (const { stub } of [quiet, full, frozen]) {
        const error = await answerOf(stub).catch((caught: unknown) => caught);
        expect(
          (error as { pageObjectCodeFailures?: unknown }).pageObjectCodeFailures
        ).toBeUndefined();
      }
    });
  });

  it.each([undefined, null])(
    "fails with what the action rejected with when it is %s",
    async (rejected) => {
      const { stub } = session({ answer: () => Promise.reject(rejected) });

      const error = await answerOf(stub).then(
        () => "resolved",
        (caught: unknown) => caught
      );

      expect(error).toBe(rejected);
    }
  );

  it("fails with the error naming both versions when the page runs ayme's in-page module of another version, and runs nothing", async () => {
    const versions = new InPageVersionError(
      "This document runs ayme's in-page module 1.0.0; this host is 1.1.0."
    );
    const { stub, run, readPageObjectTree } = session({
      answer: async () => FULL_RECORD,
    });
    readPageObjectTree.mockRejectedValueOnce(versions);

    await expect(answerOf(stub)).rejects.toBe(versions);
    expect(run).not.toHaveBeenCalled();
  });
});
