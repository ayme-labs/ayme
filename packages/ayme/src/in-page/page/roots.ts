// Stryker disable all
// Page Object Roots in the document: what one probe of a root's Locator finds,
// measured in one task. Runs in the document, with nothing outside this file
// and what it imports.
import type { RootState } from "../../shared";
import type { MeasuredReach } from "./reach";
import { isVisible } from "./visibility";

/** `RootState` with what is in the way still to be named by the host. */
export type ProbedRoot = Omit<RootState, "inTheWay"> & {
  inTheWay?: string[];
};

/** Probes the root the Locator's `elements` are, never scrolling or sending input. */
export function probeRoot(
  elements: readonly Element[],
  deps: {
    measure(element: Element): MeasuredReach;
    nameOf(element: Element): string;
  }
): ProbedRoot {
  const [element] = elements;
  if (elements.length !== 1 || !element)
    return { count: elements.length, present: false, available: false };
  const ref = deps.nameOf(element);
  // `locator.isVisible()`'s visibility, then reach as the layout stands.
  const measured = isVisible(element) ? deps.measure(element) : undefined;
  if (!measured?.present)
    return { count: 1, present: false, available: false, ref };
  return { count: 1, ...measured, ref };
}
