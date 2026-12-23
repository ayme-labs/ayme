import { describe, expect, it } from "vitest";
import { PageStateSession, type ActionPage } from "./pageStateSession";

/**
 * A session over a page that settles at once after each action, or on which
 * every action starts a full load of `loads`.
 */
function sessionOn({ loads }: { loads?: string } = {}) {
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
  return new PageStateSession(actionPage);
}

describe("runAction", () => {
  it("answers with what the action returned and whether the page settled", async () => {
    await expect(sessionOn().runAction(() => "done")).resolves.toEqual({
      result: "done",
      settled: true,
    });
  });

  it("leaves out a value that is not JSON", async () => {
    await expect(sessionOn().runAction(() => () => {})).resolves.toEqual({
      settled: true,
    });
  });

  it("throws what the action threw, once the page settled", async () => {
    const thrown = { reason: "Save failed." };

    await expect(
      sessionOn().runAction(() => {
        throw thrown;
      })
    ).rejects.toBe(thrown);
  });

  it("answers at once when the action starts a full load", async () => {
    await expect(
      sessionOn({ loads: "https://app.test/next" }).runAction(() => {})
    ).resolves.toEqual({ settled: false, loading: "https://app.test/next" });
  });
});
