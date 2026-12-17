import { describe, expect, it } from "vitest";
import type { Capture, DocumentToken } from "../../shared";
import { PageStateSession, type ActionPage } from "./pageStateSession";

function capture(yaml: string, document = "document_1"): Capture {
  return {
    document: document as DocumentToken,
    url: "https://app.test/",
    distilledText: yaml,
    fullText: yaml,
    excludedRefs: [],
    roots: [],
  };
}

/**
 * A session over a page that captures `page` and settles at once after each
 * action, or on which every action starts a full load of `loads`.
 */
function sessionOn(page: Capture, { loads }: { loads?: string } = {}) {
  // As the in-page module answers an action: once the page settled, or the
  // load it started.
  const actionPage: ActionPage = {
    async begin() {
      return {
        async perform<T>(perform: () => T | Promise<T>) {
          let done:
            { kind: "settled"; result: T } | { kind: "threw"; error: unknown };
          try {
            done = { kind: "settled", result: await perform() };
          } catch (error) {
            done = { kind: "threw", error };
          }
          if (loads) return { kind: "loading" as const, url: loads };
          return { ...done, stable: true };
        },
      };
    },
  };
  return new PageStateSession(async () => page, actionPage);
}

const savePage = capture('- generic [ref=e1]:\n  - button "Save" [ref=e2]');

describe("a look", () => {
  it("shows the page as the capture has it", async () => {
    const look = await sessionOn(savePage).look();

    expect(look.text).toContain('e2 button "Save"');
    expect(look.tree.getAllRefs()).toEqual(["e1", "e2"]);
  });

  it("shows a capture in which two nodes share a ref", async () => {
    const look = await sessionOn(
      capture('- generic [ref=e1]:\n  - button "Save" [ref=e1]')
    ).look();

    expect(look.text).toContain('e1 button "Save"');
  });
});

describe("runAction", () => {
  it("answers with what the action returned and whether the page settled", async () => {
    await expect(sessionOn(savePage).runAction(() => "done")).resolves.toEqual({
      result: "done",
      settled: true,
    });
  });

  it("leaves out a value that is not JSON", async () => {
    await expect(
      sessionOn(savePage).runAction(() => () => {})
    ).resolves.toEqual({ settled: true });
  });

  it("throws what the action threw, once the page settled", async () => {
    const thrown = { reason: "Save failed." };

    await expect(
      sessionOn(savePage).runAction(() => {
        throw thrown;
      })
    ).rejects.toBe(thrown);
  });

  it("answers at once when the action starts a full load", async () => {
    await expect(
      sessionOn(savePage, { loads: "https://app.test/next" }).runAction(
        () => {}
      )
    ).resolves.toEqual({ settled: false, loading: "https://app.test/next" });
  });
});
