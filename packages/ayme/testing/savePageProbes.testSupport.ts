/**
 * Test support: a page with a Save button, a started Node Host over it whose
 * one Page Object asks a `present` predicate at each probe, and the ref of the
 * Save button an Inspector highlight names. The predicate's calls count the
 * probes, which no Node front door counts itself.
 */
import type { Page } from "@playwright/test";
import { expect, vi } from "vitest";

import { inPage, inspectorPortOf, observePageObjects } from "../src/internal";
import { ayme } from "../src/page-objects/domain";
import {
  compiled,
  hostOn,
  lookAtPage,
  pageShowing,
} from "./nodeHost.testSupport";

export async function savePageProbes() {
  const page = await pageShowing(
    '<main id="host"><button>Save</button></main>'
  );
  const present = vi.fn(() => true);
  class SavePage {
    constructor(readonly page: Page) {}
    get button() {
      return this.page.getByRole("button", { name: "Save" });
    }
  }
  ayme({ present })(SavePage);
  compiled(SavePage, {
    className: "SavePage",
    members: [
      {
        memberName: "button",
        kind: "locator",
        access: "getter",
        collection: false,
      },
    ],
    tools: [],
    components: [],
  });
  const host = await hostOn(page, [SavePage]);
  await observePageObjects(host);
  const ref = /\b(e\d+) button "Save"/.exec((await lookAtPage(host)).text)?.[1];
  expect(ref).toBeDefined();
  /**
   * The probes run so far, once the page's activity watcher has no probe
   * due: it counts the changes the page has not told it yet, and runs the
   * probe they make due before it answers.
   */
  const probesWhenQuiet = async () => {
    await inPage(page).probed();
    return present.mock.calls.length;
  };
  /** Highlights the Save button as the Inspector's hover does, or clears it. */
  const highlight = (on: boolean) =>
    inspectorPortOf(host).request("highlight", {
      layer: "hover",
      refs: on ? [ref!] : [],
    });
  return { page, probesWhenQuiet, highlight };
}
