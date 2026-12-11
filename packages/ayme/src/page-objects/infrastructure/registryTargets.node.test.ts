import type { Page } from "@playwright/test";
import { describe, expect, it } from "vitest";

import { inspectorPortOf } from "../../internal";
import type { InspectorLook } from "../../shared";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

// What every consumer of the registry's targets reads of declared Locator
// children, as a Node Host's Inspector looks at a real page: each element of
// a Locator collection at its index, as a Page Object collection's items
// are; a single Locator child, or one whose manifest leaves its cardinality
// out, at its own path.

useChromium();

const targetsOf = async (host: NodeHost) =>
  ((await inspectorPortOf(host).request("look", undefined)) as InspectorLook)
    .targets;

describe("registered Locator children's targets in Chromium", () => {
  it("indexes each element of a Locator collection, names it by its nth locator, and leaves single Locator children at their paths", async () => {
    const page = await pageShowing(`
      <main>
        <h1>Runs</h1>
        <table><tr><td>first</td></tr><tr><td>second</td></tr></table>
        <p class="hint">Pick a run.</p>
      </main>
    `);
    class RunsTable {
      constructor(readonly page: Page) {}
      get heading() {
        return this.page.locator("h1");
      }
      get rows() {
        return this.page.locator("tr");
      }
      get hint() {
        return this.page.locator(".hint");
      }
    }
    compiled(RunsTable, {
      className: "RunsTable",
      tools: [],
      members: [
        {
          memberName: "heading",
          kind: "locator",
          access: "field",
          collection: false,
        },
        {
          memberName: "rows",
          kind: "locator",
          access: "field",
          collection: true,
          description: "One row per run.",
        },
        { memberName: "hint", kind: "locator", access: "field" },
      ],
      components: [],
    });
    const host = await hostOn(page, [RunsTable]);

    const targets = await targetsOf(host);

    expect(
      await Promise.all(
        targets.map(async ({ path, ref, locator }) => ({
          path,
          text: ref
            ? await page.locator(`ayme-ref=${ref}`).textContent()
            : undefined,
          locator,
        }))
      )
    ).toEqual([
      { path: "RunsTable.heading", text: "Runs", locator: "locator('h1')" },
      {
        path: "RunsTable.rows[0]",
        text: "first",
        locator: "locator('tr').first()",
      },
      {
        path: "RunsTable.rows[1]",
        text: "second",
        locator: "locator('tr').nth(1)",
      },
      {
        path: "RunsTable.hint",
        text: "Pick a run.",
        locator: "locator('.hint')",
      },
    ]);
  });

  it("names each element of a Locator collection by its nth locator, at its index", async () => {
    const page = await pageShowing(`
      <table><tr><td>only</td></tr></table>
      <ul><li>first</li><li>second</li></ul>
    `);
    class RunsTable {
      constructor(readonly page: Page) {}
      get rows() {
        return this.page.locator("tr");
      }
      get items() {
        return this.page.locator("li");
      }
    }
    compiled(RunsTable, {
      className: "RunsTable",
      tools: [],
      members: ["rows", "items"].map((memberName) => ({
        memberName,
        kind: "locator",
        access: "field",
        collection: true,
      })),
      components: [],
    });
    const host = await hostOn(page, [RunsTable]);

    const targets = await targetsOf(host);

    expect(
      targets.map(({ path, locator }) => ({ path, locator }))
    ).toStrictEqual([
      { path: "RunsTable.rows[0]", locator: "locator('tr').first()" },
      { path: "RunsTable.items[0]", locator: "locator('li').first()" },
      { path: "RunsTable.items[1]", locator: "locator('li').nth(1)" },
    ]);
  });
});
