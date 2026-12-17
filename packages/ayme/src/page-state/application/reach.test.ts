import type { Page } from "@playwright/test";
import { describe, expect, it } from "vitest";
import { alwaysReaches } from "../../../testing/reach.testSupport";
import { assertReachable, type Reach } from "./reach";

const page = {} as Page;

describe("assertReachable", () => {
  it("measures the element the ref it is handed names, on the page it is handed", async () => {
    const measured: [Page, string][] = [];
    const reach = alwaysReaches({
      measureReachAtCall: async (on, ref) => {
        measured.push([on, ref]);
        return { present: true, available: true };
      },
    });

    await assertReachable(reach, page, "Row.open", "e7");

    expect(measured).toEqual([[page, "e7"]]);
  });

  it("refuses a click that would not reach the element, naming what is in the way", async () => {
    const reach: Reach = {
      measureReachAtCall: async () => ({
        present: true,
        available: false,
        inTheWay: 'dialog "Busy"',
      }),
    };

    await expect(
      assertReachable(reach, page, 'Row "row-1"', "e7")
    ).rejects.toThrow(
      'Row "row-1" is unavailable: a click would not reach it; dialog "Busy" is in the way.'
    );
  });

  it("refuses without measuring when the locator matched no element", async () => {
    let measured = false;
    const reach = alwaysReaches({
      measureReachAtCall: async () => {
        measured = true;
        return { present: true, available: true };
      },
    });

    await expect(
      assertReachable(reach, page, 'Row "row-1"', undefined)
    ).rejects.toThrow(
      'Row "row-1" is unavailable: its locator matches no element.'
    );
    expect(measured).toBe(false);
  });
});
