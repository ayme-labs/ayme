import { browserRegistry } from "../page-objects/infrastructure";
import { actionsSettled } from "../runs/infrastructure";
import { lookAtPageStateForDocument } from "../page-state/infrastructure";
import type {
  InspectorLook,
  InspectorPageObject,
  PomDefinition,
} from "../shared";
import {
  lookAtInspectorStateOf,
  registeredPageObjects as pageObjectsIn,
  registeredPomDefinitions as pomDefinitionsIn,
} from "./pageInspectorLook";

/**
 * One look at the document, as plain data for the Inspector contract. It
 * reads the page once the runtime's running page actions have settled, as
 * they need the main thread it holds.
 */
export function lookAtInspectorState(): Promise<
  Omit<InspectorLook, "interactionRefs">
> {
  return lookAtInspectorStateOf({
    look: () =>
      lookAtPageStateForDocument(document, () => actionsSettled(document)),
    registry: browserRegistry(),
  });
}

/** The document's registered Page Objects as plain data. */
export function registeredPageObjects(): InspectorPageObject[] {
  return pageObjectsIn(browserRegistry());
}

/** The document's Page Object Model definitions; none when they cannot be read. */
export function registeredPomDefinitions(): PomDefinition[] {
  return pomDefinitionsIn(browserRegistry());
}
