// Stands in a page's in-page module where no browser lays the page out, as
// in jsdom: a capture of the current Document runs the module's own ref
// world over the dual capture a test gives, in place of Playwright's, and an
// action waits for a Settled Page with core's wait, as the module does, over
// a page with no activity.
import {
  SETTLED_PAGE_DEADLINE_MS,
  SETTLED_PAGE_QUIET_MS,
  waitForSettled,
} from "@ayme-dev/core/structural-observation";

import {
  createRefWorld,
  type ElementInputs,
} from "../../src/in-page/page/capture";
import type { PageStateHost } from "../../src/page-state/infrastructure";
import {
  browserMonotonicClock,
  type ActionOutcome,
  type DocumentToken,
} from "../../src/shared";

/** Playwright's dual capture of `root`, as a test gives it. */
export type DualCapture = (root: Element) => {
  distilledText: string;
  fullText: string;
  refsByElement: Map<Element, string>;
};

/**
 * The Page Object Roots a test has its captures place and leave out, as the
 * module would hold them from the registry's latest probe run.
 */
export type StandInRoots = () => Promise<{
  roots: readonly { mark: string; element: Element }[];
  absentElements: readonly Element[];
}>;

/**
 * The Page State host of the current Document: each document gets a ref
 * world of its own, and `snapshot`'s refs mark its elements.
 */
export function standInPageStateHost(
  snapshot: DualCapture,
  rootsOf: StandInRoots = async () => ({ roots: [], absentElements: [] })
): PageStateHost {
  const worlds = new WeakMap<Document, ReturnType<typeof createRefWorld>>();
  const worldOf = (currentDocument: Document) => {
    let world = worlds.get(currentDocument);
    if (!world) {
      world = createRefWorld((root, { aymeRefs }) => {
        const captured = snapshot(root);
        for (const [element, ref] of captured.refsByElement)
          aymeRefs.marks.set(element, { role: "", name: "", ref });
        return captured;
      });
      worlds.set(currentDocument, world);
    }
    return world;
  };
  return {
    bind: () => {},
    async capture(inputs: ElementInputs, keep?: readonly string[]) {
      const { roots, absentElements } = await rootsOf();
      return {
        document: "standIn" as DocumentToken,
        url: document.URL,
        ...worldOf(document).capture(
          document.body,
          {
            ...inputs,
            roots: roots.map(({ mark, element }) => ({ label: mark, element })),
            absent: absentElements,
          },
          keep && { keep }
        ),
      };
    },
    match: () => {
      throw new Error(
        "A jsdom test has no in-page module to match a Locator in."
      );
    },
    // A jsdom test hands no Locator's matches, so it has none to drop.
    forget: async () => {},
    begin: async () => ({
      async perform<T>(
        perform: () => T | Promise<T>
      ): Promise<ActionOutcome<T>> {
        let done:
          { kind: "settled"; result: T } | { kind: "threw"; error: unknown };
        try {
          done = { kind: "settled", result: await perform() };
        } catch (error) {
          done = { kind: "threw", error };
        }
        const { stable } = await waitForSettled({
          activity: { subscribe: () => () => {} },
          clock: browserMonotonicClock,
          quietMs: SETTLED_PAGE_QUIET_MS,
          deadlineMs: SETTLED_PAGE_DEADLINE_MS,
        });
        return { ...done, stable };
      },
    }),
  };
}
